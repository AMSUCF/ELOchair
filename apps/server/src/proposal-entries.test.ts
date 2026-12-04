import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { findLeaks } from "@elochair/policy/testing";
import { type ConferenceConfigInput, entryRevision } from "@elochair/schema";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { and, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Hono } from "hono";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCli } from "./cli";
import type { AppEnv } from "./context";
import { type Db, openDatabase } from "./db/client";
import {
  assignments,
  auditLog,
  conferences,
  contributionEntries,
  contributions,
  invitationSends,
  people,
  submissions,
} from "./db/schema";
import { fixtureCall } from "./fixtures";
import type { MemoryTransport } from "./mail";
import { RateLimiter } from "./ratelimit";
import { createApiToken, grantRole, saveConference } from "./repo";
import { giveEntries, moveOverEntries } from "./services/entries";
import { resetTestData } from "./services/testPeople";
import { call, makeTestApp, personId, signIn, type TestApp } from "./testkit";

/*
 * The people of a proposal and their bios, kept by the submitter (spec 05, §1.4, step 2): what
 * a proposal holds about each of its people, where that starts, who saves it, who reads it by
 * each route, what becomes of it when someone declines or leaves, and what an older version of
 * the app leaves behind. Each rule of the spec has a test here that fails without it.
 *
 * The conference is the made-up call, with one format for each way a committee reviews: the
 * talk is anonymized, the exhibition shows names, and the performance is given a mode of its
 * own here, open.
 */

const NOW = new Date("2027-02-01T12:00:00Z");
const K = "entries-call";
const AGREEMENTS = fixtureCall.agreements?.map((a) => ({ key: a.key, version: a.version })) ?? [];
const words = (n: number, w = "verse") => Array.from({ length: n }, () => w).join(" ");

function theCall(slug: string): ConferenceConfigInput {
  const config = structuredClone(fixtureCall);
  config.slug = slug;
  config.submissionTypes = config.submissionTypes.map((type) =>
    type.key === "performance" ? { ...type, blindMode: "open" as const } : type,
  );
  return config;
}

let t: TestApp;
let conferenceId: string;
type Who = "owner" | "co" | "invitee" | "third" | "stranger" | "chair" | "reviewer";
const WHO: Who[] = ["owner", "co", "invitee", "third", "stranger", "chair", "reviewer"];
const cookies = {} as Record<Who, string>;
const ids = {} as Record<Who, string>;
const address = (who: string) => `pe-${who}@example.org`;

/**
 * What each account holds, in its own profile. None of it is what a proposal shows: every
 * marker here stays out of every answer about a proposal, except where a test says it is the
 * start of the owner's own entry.
 */
const PROFILE = {
  owner: {
    displayName: "PROFILE-Owner-Name",
    affiliation: "PROFILE-Owner-Aff",
    bios: { en: "PROFILE-Owner-Bio-en", es: "PROFILE-Owner-Bio-es", fr: "PROFILE-Owner-Bio-fr" },
  },
  co: {
    displayName: "PROFILE-Co-Name",
    affiliation: "PROFILE-Co-Aff",
    bios: { en: "PROFILE-Co-Bio-en" },
  },
  invitee: {
    displayName: "PROFILE-Invitee-Name",
    affiliation: "PROFILE-Invitee-Aff",
    bios: { en: "PROFILE-Invitee-Bio-en" },
  },
} as const;
/** Every marker of an invited person's account: an invitation shows the owner none of them. */
const INVITED_ACCOUNTS = ["PROFILE-Co-", "PROFILE-Invitee-"];
const ALL_PROFILES = ["PROFILE-"];

type Person = {
  personId: string;
  status: string;
  role: string;
  isOwner: boolean;
  displayName: string | null;
  affiliation: string | null;
  bio: string | null;
  link: string | null;
  savedBy: string | null;
  savedAt: string | null;
  email: string | null;
};
type Sub = { id: string; version: number; view: string; status: string; contributors: Person[] };
type Entry = { name: string; affiliation: string | null; bio: string | null; link: string | null };

const get = (cookie: string | undefined, id: string) =>
  call(t.public, "GET", `/api/submissions/${id}`, { cookie });
const read = async (cookie: string, id: string) => (await get(cookie, id)).json as Sub;
const of = (s: Sub, who: Who) => s.contributors.find((c) => c.personId === ids[who]);

async function draft(cookie: string, typeKey = "talk", language = "en"): Promise<Sub> {
  const res = await call(t.public, "POST", `/api/conferences/${K}/submissions`, {
    cookie,
    body: { typeKey, language, participationMode: "in_person" },
  });
  expect(res.status, JSON.stringify(res.json)).toBe(201);
  return res.json;
}
async function invite(
  cookie: string,
  s: Sub,
  who: string,
  typed: { name?: string; affiliation?: string } = {},
): Promise<Sub> {
  // The same few people are invited again and again here. The day's limits on invitations
  // have their own tests: this file starts each invitation with nothing counted.
  await t.db.delete(invitationSends);
  const res = await call(t.public, "POST", `/api/submissions/${s.id}/contributors`, {
    cookie,
    body: { version: s.version, email: address(who), role: "coauthor", lang: "en", ...typed },
  });
  expect(res.status, JSON.stringify(res.json)).toBe(201);
  return res.json;
}
const confirm = (cookie: string, id: string, displayName?: string) =>
  call(t.public, "POST", `/api/me/invitations/${id}/answer`, {
    cookie,
    body: {
      answer: "confirm",
      acceptedAgreements: AGREEMENTS,
      ...(displayName ? { displayName } : {}),
    },
  });
/** Which saved entry a person's is now (entryRevision): what a save names as its base. */
const baseOf = async (submissionId: string, target: string) =>
  /^[0-9a-f-]{36}$/.test(submissionId)
    ? entryRevision((await rowsOf(submissionId)).find((r) => r.personId === target.toLowerCase()))
    : entryRevision(null);
/**
 * Saves an entry. A save names the version of the proposal and the entry it was typed on
 * (`base`): the entry as it is saved now, unless the test says another.
 */
const save = async (
  opts: { cookie?: string; token?: string; internal?: boolean },
  s: { id: string; version: number },
  target: string,
  entry: Partial<Entry> & Record<string, unknown>,
) =>
  call(
    opts.internal ? t.internal : t.public,
    "PUT",
    `/api/submissions/${s.id}/contributors/${target}/entry`,
    {
      ...opts,
      body: {
        version: s.version,
        base: await baseOf(s.id, target),
        name: "A Name",
        affiliation: null,
        bio: null,
        link: null,
        ...entry,
      },
    },
  );
/** A talk with its abstract, ready to be sent in, and sent in where asked. */
async function filled(cookie: string, s: Sub, typeKey = "talk"): Promise<Sub> {
  const abstract = words(typeKey === "talk" ? 260 : 360);
  const res = await call(t.public, "PATCH", `/api/submissions/${s.id}`, {
    cookie,
    body: {
      version: s.version,
      title: `A ${typeKey} with its people`,
      abstract,
      ...(typeKey === "exhibition"
        ? { fields: { work_url: "https://work.example/piece", tools_disclosure: "None." } }
        : {}),
    },
  });
  expect(res.status, JSON.stringify(res.json)).toBe(200);
  return res.json;
}
async function submit(cookie: string, s: Sub): Promise<Sub> {
  const res = await call(t.public, "POST", `/api/submissions/${s.id}/submit`, {
    cookie,
    body: { version: s.version, acceptedAgreements: AGREEMENTS },
  });
  expect(res.status, JSON.stringify(res.json)).toBe(200);
  return res.json.submission;
}
const rowsOf = (submissionId: string) =>
  t.db.select().from(contributionEntries).where(eq(contributionEntries.submissionId, submissionId));
const rowOf = async (submissionId: string, who: Who) =>
  (await rowsOf(submissionId)).find((r) => r.personId === ids[who]);
const mailbox = () => t.deps.mail as MemoryTransport;
async function mailTo(email: string) {
  await call(t.public, "GET", `/api/_test/outbox/latest?to=${encodeURIComponent(email)}`);
  return mailbox().sent.filter((m) => m.to === email);
}
async function inviteToken(email: string): Promise<string> {
  const text = (await mailTo(email)).at(-1)?.text ?? "";
  const token = /#token=(inv_[A-Za-z0-9_-]+)/.exec(text)?.[1];
  if (!token) throw new Error(`no invitation link for ${email}`);
  return token;
}
const setPhase = (phase: string) =>
  t.db.update(conferences).set({ phase }).where(eq(conferences.id, conferenceId));

/** A real MCP client whose HTTP requests go straight into the in-process app. */
async function connect(app: Hono<AppEnv>, token: string): Promise<Client> {
  const client = new Client({ name: "test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("http://local/api/mcp"), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: async (input, init) => app.request(String(input), init as RequestInit),
  });
  await client.connect(transport);
  return client;
}

beforeAll(async () => {
  t = await makeTestApp();
  t.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
  t.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
  t.setNow(NOW);
  conferenceId = (await saveConference(t.db, theCall(K), "cfp_open")).id;
  for (const who of WHO) {
    cookies[who] = await signIn(t, address(who));
    ids[who] = await personId(t, address(who));
  }
  for (const who of ["owner", "co", "invitee"] as const) {
    const saved = await call(t.public, "PUT", "/api/me/profile", {
      cookie: cookies[who],
      body: {
        ...PROFILE[who],
        country: "CO",
        languages: ["en"],
        pronouns: "PROFILE-pronouns",
        orcid: null,
      },
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  }
  await grantRole(t.db, { conferenceId, personId: ids.chair, role: "chair" });
  await grantRole(t.db, {
    conferenceId,
    personId: ids.reviewer,
    role: "reviewer",
    scope: ["scientific", "artistic"],
  });
}, 120_000);

afterAll(async () => {
  await t.close();
});

describe("where an entry starts", () => {
  it("the owner's from their own profile: the name, the affiliation, and one bio, the one in the proposal's language", async () => {
    const es = await draft(cookies.owner, "talk", "es");
    expect(of(es, "owner")).toMatchObject({
      isOwner: true,
      status: "confirmed",
      displayName: "PROFILE-Owner-Name",
      affiliation: "PROFILE-Owner-Aff",
      bio: "PROFILE-Owner-Bio-es",
      link: null,
      // Nobody has saved it: it is as it was made.
      savedBy: null,
      savedAt: null,
      email: address("owner"),
    });
    // No bio in Portuguese: the one in the conference's main language, which is English here.
    const pt = await draft(cookies.owner, "talk", "pt");
    expect(of(pt, "owner")?.bio).toBe("PROFILE-Owner-Bio-en");
  });

  it("a bio in neither language is the first there is by its language's code; a profile without one gives none", async () => {
    await t.db
      .update(people)
      .set({ bios: { pt: "  \n ", fr: "Bio en français", de: "Bio auf Deutsch\n" } })
      .where(eq(people.id, ids.third));
    await t.db.update(people).set({ displayName: "Tess Third" }).where(eq(people.id, ids.third));
    const s = await draft(cookies.third, "talk", "es");
    expect(of(s, "third" as Who)).toMatchObject({
      displayName: "Tess Third",
      affiliation: null,
      bio: "Bio auf Deutsch",
    });
    // Someone with no name on their profile yet: the proposal has none for them either.
    const none = await draft(cookies.stranger);
    expect(none.contributors[0]).toMatchObject({
      displayName: null,
      affiliation: null,
      bio: null,
      link: null,
    });
  });

  it("an invited person's from what the owner typed, and nothing of that person's account", async () => {
    let s = await draft(cookies.owner);
    s = await invite(cookies.owner, s, "co", { name: "Typed Co", affiliation: "Typed House" });
    s = await invite(cookies.owner, s, "invitee");
    expect(of(s, "co")).toMatchObject({
      status: "invited",
      displayName: "Typed Co",
      affiliation: "Typed House",
      bio: null,
      link: null,
      savedBy: null,
      email: address("co"),
    });
    // By the address alone: no name, no affiliation, although the account has both.
    expect(of(s, "invitee")).toMatchObject({
      displayName: null,
      affiliation: null,
      bio: null,
      link: null,
    });
    expect(findLeaks(s, INVITED_ACCOUNTS)).toEqual([]);
    // And the rows hold what the page shows.
    expect(await rowOf(s.id, "co")).toMatchObject({ name: "Typed Co", affiliation: "Typed House" });
  });

  it("confirming moves nothing of a profile into the proposal: what the owner typed stays, and a name is taken only where there was none", async () => {
    let s = await draft(cookies.owner);
    s = await invite(cookies.owner, s, "co", { name: "Typed Co", affiliation: "Typed House" });
    s = await invite(cookies.owner, s, "invitee");
    s = await invite(cookies.owner, s, "third");
    expect((await confirm(cookies.co, s.id)).json).toEqual({ answer: "confirmed" });
    expect((await confirm(cookies.invitee, s.id)).json).toEqual({ answer: "confirmed" });
    await t.db.update(people).set({ displayName: null }).where(eq(people.id, ids.third));
    expect((await confirm(cookies.third, s.id, "Tess In Her Words")).json).toEqual({
      answer: "confirmed",
    });
    s = await read(cookies.owner, s.id);
    // Typed by the owner: it stands, whatever the account says.
    expect(of(s, "co")).toMatchObject({
      status: "confirmed",
      displayName: "Typed Co",
      affiliation: "Typed House",
      bio: null,
    });
    // No name typed: the one they confirmed under, which is their own. Nothing else of theirs:
    // not the affiliation, not the bio.
    expect(of(s, "invitee")).toMatchObject({
      status: "confirmed",
      displayName: "PROFILE-Invitee-Name",
      affiliation: null,
      bio: null,
      link: null,
      savedBy: null,
    });
    expect(of(s, "third" as Who)).toMatchObject({ displayName: "Tess In Her Words", bio: null });
    expect(findLeaks(s, ["PROFILE-Co-", "PROFILE-Invitee-Aff", "PROFILE-Invitee-Bio"])).toEqual([]);
  });
});

describe("saving an entry", () => {
  let s: Sub;
  beforeAll(async () => {
    s = await draft(cookies.owner);
    s = await invite(cookies.owner, s, "co", { name: "Typed Co" });
    s = await invite(cookies.owner, s, "invitee", { name: "Typed Invitee" });
    s = await invite(cookies.owner, s, "third", { name: "Typed Third" });
    expect((await confirm(cookies.co, s.id)).status).toBe(200);
    await t.db.update(people).set({ displayName: "Tess Third" }).where(eq(people.id, ids.third));
    expect((await confirm(cookies.third, s.id)).status).toBe(200);
    s = await read(cookies.owner, s.id);
  });

  it("the owner saves anyone's on the proposal, their own among them: with the proposal's version, and on record", async () => {
    const entry = {
      name: "Cora As Printed",
      affiliation: "House of Co",
      bio: "MARK-bio of Cora,\nin two lines.",
      link: "https://cora.example/portfolio",
    };
    const res = await save({ cookie: cookies.owner }, s, ids.co, entry);
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect(res.json.version).toBe(s.version + 1);
    expect(of(res.json, "co")).toMatchObject({
      displayName: entry.name,
      affiliation: entry.affiliation,
      bio: entry.bio,
      link: entry.link,
      savedBy: ids.owner,
      savedAt: NOW.toISOString(),
    });
    s = res.json;
    // The owner's own, and someone who is only invited: theirs to keep as well.
    for (const who of ["owner", "invitee"] as const) {
      const own = await save({ cookie: cookies.owner }, s, ids[who], {
        name: `Kept ${who}`,
        bio: `A bio the owner wrote for ${who}.`,
      });
      expect(own.status, who).toBe(200);
      expect(of(own.json, who)).toMatchObject({ displayName: `Kept ${who}`, savedBy: ids.owner });
      s = own.json;
    }
    // On record: whose entry, and which of its values changed. Never a word of them.
    const rows = await t.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "contributor.entry_saved"), eq(auditLog.targetId, s.id)));
    expect(rows.map((r) => r.details)).toEqual([
      { personId: ids.co, changed: ["affiliation", "bio", "link", "name"] },
      { personId: ids.owner, changed: ["affiliation", "bio", "name"] },
      { personId: ids.invitee, changed: ["bio", "name"] },
    ]);
    expect(rows.every((r) => r.actorPersonId === ids.owner && r.actorKind === "human")).toBe(true);
    expect(findLeaks(rows, ["MARK-", "Cora", "cora.example", "House of Co"])).toEqual([]);
  });

  it("someone who confirmed corrects their own, and the last save stands, with who made it and when", async () => {
    t.setNow(new Date("2027-02-02T08:30:00Z"));
    const own = await save({ cookie: cookies.co }, await read(cookies.co, s.id), ids.co, {
      name: "Cora In Her Words",
      affiliation: "House of Co",
      bio: "Cora writes her own bio.",
      link: "https://cora.example/portfolio",
    });
    expect(own.status, JSON.stringify(own.json)).toBe(200);
    expect(own.json.view).toBe("submitter");
    expect(of(own.json, "co")).toMatchObject({
      displayName: "Cora In Her Words",
      bio: "Cora writes her own bio.",
      savedBy: ids.co,
      savedAt: "2027-02-02T08:30:00.000Z",
    });
    // The owner edits it again: the last save, and the page is told whose it is.
    t.setNow(new Date("2027-02-02T09:00:00Z"));
    const again = await save({ cookie: cookies.owner }, own.json, ids.co, {
      name: "Cora In Her Words",
      affiliation: "House of Co",
      bio: "The owner's wording of Cora's bio.",
      link: "https://cora.example/portfolio",
    });
    expect(of(again.json, "co")).toMatchObject({
      bio: "The owner's wording of Cora's bio.",
      savedBy: ids.owner,
      savedAt: "2027-02-02T09:00:00.000Z",
    });
    // And Cora reads the same.
    expect(of(await read(cookies.co, s.id), "co")).toMatchObject({
      bio: "The owner's wording of Cora's bio.",
      savedBy: ids.owner,
    });
    t.setNow(NOW);
    s = again.json;
    const last = (
      await t.db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.action, "contributor.entry_saved"), eq(auditLog.targetId, s.id)))
    ).slice(-2);
    expect(last.map((r) => [r.actorPersonId, r.details])).toEqual([
      [ids.co, { personId: ids.co, changed: ["bio", "name"] }],
      [ids.owner, { personId: ids.co, changed: ["bio"] }],
    ]);
  });

  it("nobody else saves one: not a co-author another person's, not someone who is only invited, not a chair, a reviewer, a stranger, the public or an agent", async () => {
    const before = await rowsOf(s.id);
    const entry = { name: "MARK-written-by-the-wrong-person", bio: "MARK-bio" };
    const refused: [string, Parameters<typeof save>[0], string, number, string][] = [
      ["a co-author, the owner's", { cookie: cookies.co }, ids.owner, 403, "forbidden"],
      ["a co-author, another co-author's", { cookie: cookies.co }, ids.third, 403, "forbidden"],
      ["a co-author, an invited person's", { cookie: cookies.co }, ids.invitee, 403, "forbidden"],
      // Invited and not confirmed: they have agreed to nothing, and save nothing, not their own.
      ["an invited person, their own", { cookie: cookies.invitee }, ids.invitee, 403, "forbidden"],
      ["an invited person, the owner's", { cookie: cookies.invitee }, ids.owner, 403, "forbidden"],
      // Whoever the proposal is not shown to is told what a missing proposal gets.
      ["a stranger", { cookie: cookies.stranger }, ids.co, 404, "not_found"],
      ["a chair, of a draft", { cookie: cookies.chair }, ids.co, 404, "not_found"],
      ["a reviewer of the committee", { cookie: cookies.reviewer }, ids.co, 404, "not_found"],
      ["the public", {}, ids.co, 401, "unauthenticated"],
    ];
    for (const [who, opts, target, status, error] of refused) {
      const res = await save(opts, s, target, entry);
      expect(res.status, who).toBe(status);
      expect(res.json, who).toEqual({ error });
    }
    // An agent never writes, whatever its tier and whoever it acts for: the owner's own too.
    await grantRole(t.db, { conferenceId, personId: ids.owner, role: "chair" });
    for (const who of ["owner", "chair"] as const) {
      for (const tier of ["M", "C"] as const) {
        const { token } = await createApiToken(t.db, {
          personId: ids[who],
          conferenceId,
          tier,
          name: `${tier}-${who}`,
        });
        const res = await save({ token, internal: tier === "C" }, s, ids.owner, entry);
        expect(res.status, `${tier} agent of the ${who}`).toBe(403);
        expect(res.json).toEqual({ error: "agents_read_only" });
      }
    }
    await t.db.execute(
      sql`delete from conference_roles where person_id = ${ids.owner} and conference_id = ${conferenceId}`,
    );
    // Nothing was written by any of them.
    expect(await rowsOf(s.id)).toEqual(before);
    expect((await read(cookies.owner, s.id)).version).toBe(s.version);
    expect(findLeaks(await read(cookies.owner, s.id), ["MARK-written"])).toEqual([]);
  });

  it("there is no entry to save for someone who is not on the proposal, or who declined: the same answer for both", async () => {
    let own = await draft(cookies.owner);
    own = await invite(cookies.owner, own, "stranger", { name: "Typed And Gone" });
    const declined = await call(t.public, "POST", `/api/me/invitations/${own.id}/answer`, {
      cookie: cookies.stranger,
      body: { answer: "decline" },
    });
    expect(declined.json).toEqual({ answer: "declined" });
    own = await read(cookies.owner, own.id);
    for (const target of [ids.stranger, ids.reviewer, "00000000-0000-4000-8000-00000000abcd"]) {
      const res = await save({ cookie: cookies.owner }, own, target, { name: "Back Again" });
      expect(res.status, target).toBe(404);
      expect(res.json).toEqual({ error: "not_found" });
    }
    // What is no id names nobody, and no proposal.
    expect((await save({ cookie: cookies.owner }, own, "not-an-id", {})).status).toBe(404);
    expect(
      (await save({ cookie: cookies.owner }, { id: "not-an-id", version: 1 }, ids.owner, {}))
        .status,
    ).toBe(404);
    // An id in capitals is the same person.
    const upper = await save({ cookie: cookies.owner }, own, ids.owner.toUpperCase(), {
      name: "Olga In Capitals",
    });
    expect(upper.status).toBe(200);
    expect(of(upper.json, "owner")?.displayName).toBe("Olga In Capitals");
    expect(await rowOf(own.id, "stranger")).toBeUndefined();
  });

  it("a save made on an older version of the proposal is refused, and one that changes nothing writes nothing", async () => {
    const stale = await save({ cookie: cookies.co }, { id: s.id, version: s.version - 1 }, ids.co, {
      name: "Too Late",
    });
    expect(stale.status).toBe(409);
    expect(stale.json).toEqual({ error: "stale", version: s.version });
    // The version is asked first of whoever may save here at all: a page that is out of
    // date is told so, whatever else has become of the entry it was about.
    for (const target of [ids.owner, ids.stranger]) {
      const old = await save({ cookie: cookies.co }, { id: s.id, version: s.version - 1 }, target, {
        name: "Too Late",
      });
      expect(old.status, target).toBe(409);
    }
    // And of nobody else: someone the proposal is not shown to learns no version from it.
    const outside = await save(
      { cookie: cookies.stranger },
      { id: s.id, version: s.version - 1 },
      ids.co,
      { name: "Too Late" },
    );
    expect(outside.status).toBe(404);
    expect(outside.json).toEqual({ error: "not_found" });
    const invited = await save(
      { cookie: cookies.invitee },
      { id: s.id, version: s.version - 1 },
      ids.invitee,
      { name: "Too Late" },
    );
    expect(invited.status).toBe(403);
    expect(invited.json).toEqual({ error: "forbidden" });
    // The same values again: the entry stands as it is, with whoever saved it last.
    const now = of(await read(cookies.co, s.id), "co") as Person;
    const audits = async () =>
      (await t.db.select().from(auditLog).where(eq(auditLog.action, "contributor.entry_saved")))
        .length;
    const before = await audits();
    const same = await save({ cookie: cookies.co }, s, ids.co, {
      name: now.displayName as string,
      affiliation: now.affiliation,
      // The spaces around a bio are not part of it.
      bio: `  ${now.bio}\n`,
      link: now.link,
    });
    expect(same.status).toBe(200);
    expect(same.json.version).toBe(s.version);
    expect(of(same.json, "co")).toMatchObject({ savedBy: now.savedBy, savedAt: now.savedAt });
    expect(await audits()).toBe(before);
  });

  it("a save names the entry it was typed on: typed on an older one, it is refused and replaces nothing, however current its page, until it names the entry as it is saved now", async () => {
    // RC-63-002. The owner types a bio for Cora on the entry as it is saved now...
    const typedOn = await baseOf(s.id, ids.co);
    const typed = {
      name: (of(s, "co") as Person).displayName as string,
      affiliation: (of(s, "co") as Person).affiliation,
      bio: "What the owner typed, and did not save in time.",
      link: (of(s, "co") as Person).link,
    };
    // ...and before it is saved, Cora saves a newer one somewhere else.
    const newer = await save({ cookie: cookies.co }, await read(cookies.co, s.id), ids.co, {
      ...typed,
      bio: "Cora's newer bio, saved meanwhile.",
    });
    expect(newer.status, JSON.stringify(newer.json)).toBe(200);
    const stands = await rowOf(s.id, "co");
    const audits = async () =>
      (await t.db.select().from(auditLog).where(eq(auditLog.action, "contributor.entry_saved")))
        .length;
    const logged = await audits();
    // The owner's page loads the proposal again, and again: its version is the newest each
    // time. What was typed still names the entry it was typed on, and is refused each time.
    for (const load of [1, 2, 3]) {
      const page = await read(cookies.owner, s.id);
      expect(page.version).toBe(newer.json.version);
      const res = await save({ cookie: cookies.owner }, page, ids.co, { ...typed, base: typedOn });
      expect(res.status, `load ${load}`).toBe(409);
      expect(res.json, `load ${load}`).toEqual({ error: "entry_stale" });
    }
    // Nothing was replaced, nothing is on record, and the proposal is as it was.
    expect(await rowOf(s.id, "co")).toEqual(stands);
    expect(await audits()).toBe(logged);
    expect((await read(cookies.owner, s.id)).version).toBe(newer.json.version);
    // So is a base that names no entry there ever was, and a save that names none at all.
    const page = await read(cookies.owner, s.id);
    for (const base of [0, 1, Number.MAX_SAFE_INTEGER]) {
      const res = await save({ cookie: cookies.owner }, page, ids.co, { ...typed, base });
      expect(res.status, String(base)).toBe(409);
    }
    for (const base of [undefined, null, -1, 1.5, "1", 2 ** 53]) {
      const res = await save({ cookie: cookies.owner }, page, ids.co, { ...typed, base });
      expect(res.status, String(base)).toBe(400);
      expect((res.json.issues as { path: string }[]).map((i) => i.path)).toContain("base");
    }
    // The base is the entry's and nobody's in particular: Cora's own older text is refused
    // over the owner's newer save in the same way.
    const corasBase = await baseOf(s.id, ids.co);
    const byOwner = await save({ cookie: cookies.owner }, page, ids.co, {
      ...typed,
      bio: "The owner's newer wording.",
    });
    expect(byOwner.status).toBe(200);
    const late = await save({ cookie: cookies.co }, await read(cookies.co, s.id), ids.co, {
      ...typed,
      bio: "Cora's older text, from another tab.",
      base: corasBase,
    });
    expect(late.status).toBe(409);
    expect(late.json).toEqual({ error: "entry_stale" });
    expect((await rowOf(s.id, "co"))?.bio).toBe("The owner's newer wording.");
    // Having seen what is saved now and chosen to keep their text, the save names that
    // entry, and goes through.
    const chosen = await save({ cookie: cookies.co }, await read(cookies.co, s.id), ids.co, {
      ...typed,
      bio: "Cora's older text, from another tab.",
      base: await baseOf(s.id, ids.co),
    });
    expect(chosen.status, JSON.stringify(chosen.json)).toBe(200);
    expect(of(chosen.json, "co")).toMatchObject({
      bio: "Cora's older text, from another tab.",
      savedBy: ids.co,
    });
    // The page works the base out as the server does: from the four values it is shown.
    const shown = of(chosen.json, "co") as Person;
    expect(entryRevision({ ...shown, name: shown.displayName })).toBe(await baseOf(s.id, ids.co));
    s = chosen.json;
  });

  it("a bio longer than the conference allows is refused when it is saved, with both numbers; one that was there already keeps nothing else from being saved", async () => {
    const over = await save({ cookie: cookies.owner }, s, ids.co, { bio: words(301, "palabra") });
    expect(over.status).toBe(422);
    expect(over.json).toEqual({
      error: "invalid",
      issues: [{ path: "bio", code: "too_many_words", params: { count: 301, max: 300 } }],
    });
    const atLimit = await save({ cookie: cookies.owner }, s, ids.co, {
      name: "Cora In Her Words",
      bio: words(300, "palabra"),
    });
    expect(atLimit.status).toBe(200);
    s = atLimit.json;
    // A bio that came over from a long profile, or was written before the chairs lowered the
    // limit: it stays, and is noted. The name and the link beside it can still be saved.
    const long = words(320, "antes");
    await t.db
      .update(contributionEntries)
      .set({ bio: long })
      .where(
        and(eq(contributionEntries.submissionId, s.id), eq(contributionEntries.personId, ids.co)),
      );
    const check = await call(t.public, "GET", `/api/submissions/${s.id}/check`, {
      cookie: cookies.owner,
    });
    const position = of(s, "co") ? s.contributors.findIndex((c) => c.personId === ids.co) : -1;
    expect(check.json.longBios).toEqual([position]);
    const beside = await save({ cookie: cookies.owner }, s, ids.co, {
      name: "Cora With A Link",
      bio: long,
      link: "https://cora.example/new",
    });
    expect(beside.status, JSON.stringify(beside.json)).toBe(200);
    expect(of(beside.json, "co")).toMatchObject({ link: "https://cora.example/new", bio: long });
    s = beside.json;
    // Written again and still over the limit: refused.
    const still = await save({ cookie: cookies.owner }, s, ids.co, { bio: words(310, "antes") });
    expect(still.status).toBe(422);
    const short = await save({ cookie: cookies.owner }, s, ids.co, {
      name: "Cora In Her Words",
      bio: "Short again.",
    });
    expect(short.status).toBe(200);
    s = short.json;
    expect(
      (await call(t.public, "GET", `/api/submissions/${s.id}/check`, { cookie: cookies.owner }))
        .json.longBios,
    ).toEqual([]);
  });

  it("the link is one https address, the name is never empty, and nothing else is taken: refused at the value, and nothing is saved", async () => {
    const before = await rowsOf(s.id);
    const refusedAt = async (entry: Record<string, unknown>, path: string) => {
      const res = await save({ cookie: cookies.owner }, s, ids.co, entry);
      expect(res.status, JSON.stringify(entry)).toBe(400);
      expect(res.json.error).toBe("invalid");
      expect(
        (res.json.issues as { path: string }[]).map((i) => i.path),
        JSON.stringify(entry),
      ).toContain(path);
    };
    for (const link of [
      "cora.example/portfolio",
      "http://cora.example/portfolio",
      "https://cora:secret@cora.example/",
      "https://elo.example.org@evil.example/",
      "https://localhost/portfolio",
      "https://10.0.0.1/",
      "javascript:alert(1)",
      "https://cora.example/a https://cora.example/b",
      `https://cora.example/${"a".repeat(500)}`,
      "",
    ]) {
      await refusedAt({ link }, "link");
    }
    await refusedAt({ name: "" }, "name");
    await refusedAt({ name: "   " }, "name");
    await refusedAt({ name: null }, "name");
    await refusedAt({ name: "Cora\nTwo Lines" }, "name");
    await refusedAt({ affiliation: "House\u200Bof Co" }, "affiliation");
    await refusedAt({ bio: "b".repeat(5001) }, "bio");
    // Nothing in a save can name who it is by, or put anyone on the proposal.
    for (const extra of [{ savedBy: ids.co }, { personId: ids.owner }, { status: "confirmed" }]) {
      const res = await save({ cookie: cookies.owner }, s, ids.co, extra);
      expect(res.status, JSON.stringify(extra)).toBe(400);
    }
    expect(await rowsOf(s.id)).toEqual(before);
  });

  it("is a change to the proposal like any other: submitted work stays valid, and after the call nobody saves", async () => {
    let sent = await draft(cookies.owner);
    sent = await invite(cookies.owner, sent, "co", { name: "Typed Co" });
    expect((await confirm(cookies.co, sent.id)).status).toBe(200);
    sent = await filled(cookies.owner, await read(cookies.owner, sent.id));
    sent = await submit(cookies.owner, sent);
    expect(sent.status).toBe("submitted");
    // Submitted: the owner and the co-author still save, and the proposal is still valid.
    const byOwner = await save({ cookie: cookies.owner }, sent, ids.co, {
      name: "Cora On A Submitted Talk",
      bio: "A bio added after sending in.",
    });
    expect(byOwner.status).toBe(200);
    const byCo = await save({ cookie: cookies.co }, byOwner.json, ids.co, {
      name: "Cora, Corrected",
      bio: "A bio added after sending in.",
    });
    expect(byCo.status).toBe(200);
    // Its chair reads it now, and may not save it.
    const chair = await save({ cookie: cookies.chair }, byCo.json, ids.co, { name: "By A Chair" });
    expect(chair.status).toBe(403);
    expect(chair.json).toEqual({ error: "forbidden" });

    // The call closes (the conference goes into review): nobody saves, the owner neither.
    await setPhase("reviewing");
    for (const who of ["owner", "co"] as const) {
      const late = await save({ cookie: cookies[who] }, byCo.json, ids.co, { name: "Too Late" });
      expect(late.status, who).toBe(409);
      expect(late.json).toEqual({ error: "call_closed" });
    }
    await setPhase("cfp_open");
    // Once a decision was sent it is no longer theirs to change.
    await t.db.update(submissions).set({ status: "accepted" }).where(eq(submissions.id, sent.id));
    for (const who of ["owner", "co"] as const) {
      const decided = await save({ cookie: cookies[who] }, byCo.json, ids.co, { name: "Decided" });
      expect(decided.status, who).toBe(403);
    }
    expect(of(await read(cookies.owner, sent.id), "co")).toMatchObject({
      displayName: "Cora, Corrected",
      savedBy: ids.co,
    });
  });
});

/**
 * A missing bio and a long one are notes, and keep nothing from being submitted (spec 05,
 * §1.4). So nothing the chairs change about bios can leave submitted work invalid, and both
 * ways of changing a configuration take it: the settings save and the import, which make one
 * check of submitted work between them (submittedWorkGains). That check reads what a proposal
 * holds about its people, never a profile.
 */
describe("the chairs change the rule for bios", () => {
  it("a lower limit is taken by the settings save and by the import alike: submitted work stays valid, and the page notes the bios that are now over it", async () => {
    const slug = "entries-limit";
    const config = theCall(slug);
    const k = await saveConference(t.db, config, "cfp_open");
    await grantRole(t.db, { conferenceId: k.id, personId: ids.chair, role: "chair" });
    const made = await call(t.public, "POST", `/api/conferences/${slug}/submissions`, {
      cookie: cookies.owner,
      body: { typeKey: "talk", language: "en", participationMode: "in_person" },
    });
    expect(made.status).toBe(201);
    let s = made.json as Sub;
    const bio = await save({ cookie: cookies.owner }, s, ids.owner, {
      name: "Olga Owner",
      bio: words(40, "word"),
    });
    expect(bio.status).toBe(200);
    s = await submit(cookies.owner, await filled(cookies.owner, bio.json));
    const noted = async () =>
      (await call(t.public, "GET", `/api/submissions/${s.id}/check`, { cookie: cookies.owner }))
        .json as { issues: unknown[]; longBios: number[]; missingBios: number[] };
    expect(await noted()).toMatchObject({ issues: [], longBios: [], missingBios: [] });

    // The settings save: 25 words at most from now on. Nothing blocks it.
    const settings = await call(t.public, "GET", `/api/conferences/${slug}/settings`, {
      cookie: cookies.chair,
    });
    const lower = structuredClone(settings.json.config);
    lower.rules.bio = { requested: true, maxWords: 25 };
    const preview = await call(t.public, "POST", `/api/conferences/${slug}/config/preview`, {
      cookie: cookies.chair,
      ifMatch: settings.json.token,
      body: lower,
    });
    expect(preview.json).toMatchObject({ blocked: null, issues: [], canSave: true });
    const saved = await call(t.public, "PUT", `/api/conferences/${slug}/config`, {
      cookie: cookies.chair,
      ifMatch: settings.json.token,
      body: lower,
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    // The proposal is as valid as it was; its page notes the bio that is now too long, and a
    // save of that bio as it is, beside a new link, still goes through.
    expect(await noted()).toMatchObject({ issues: [], longBios: [0] });
    const beside = await save({ cookie: cookies.owner }, s, ids.owner, {
      name: "Olga Owner",
      bio: words(40, "word"),
      link: "https://olga.example/",
    });
    expect(beside.status).toBe(200);
    expect(
      (await save({ cookie: cookies.owner }, beside.json, ids.owner, { bio: words(26, "w") }))
        .status,
    ).toBe(422);

    // The import: lower still, and no longer asked for. Taken as well, by the same check.
    const dir = mkdtempSync(join(tmpdir(), "elochair-entries-"));
    const file = join(dir, "lower.json");
    const lowest = structuredClone(lower);
    lowest.rules.bio = { requested: false, maxWords: 10 };
    writeFileSync(file, JSON.stringify(lowest));
    const said: string[] = [];
    const done = await runCli(["import-config", file], {
      db: t.db,
      env: { NODE_ENV: "development" },
      migrate: async () => {},
      user: "tester",
      now: () => NOW,
      out: {
        log: (...a: unknown[]) => said.push(a.join(" ")),
        error: (...a: unknown[]) => said.push(a.join(" ")),
        table: () => {},
      },
    });
    expect(done, said.join("\n")).toBe(0);
    expect(said.join("\n")).not.toContain("was not imported");
    expect(await noted()).toMatchObject({ issues: [], longBios: [0], missingBios: [] });
    expect((await read(cookies.owner, s.id)).status).toBe("submitted");
  });
});

describe("when someone declines, leaves or is removed", () => {
  it("their bio and link go; what the owner typed of their name stays for the chairs, and nobody else sees them", async () => {
    let s = await draft(cookies.owner);
    s = await invite(cookies.owner, s, "co", { name: "Typed Co", affiliation: "Typed House" });
    s = await invite(cookies.owner, s, "invitee", { name: "Typed Invitee" });
    s = await invite(cookies.owner, s, "third", { name: "Typed Third" });
    expect((await confirm(cookies.co, s.id)).status).toBe(200);
    s = await read(cookies.owner, s.id);
    for (const who of ["co", "invitee", "third"] as const) {
      const res = await save({ cookie: cookies.owner }, s, ids[who], {
        name: `GONE-name of ${who}`,
        affiliation: "GONE-affiliation",
        bio: `GONE-bio of ${who}`,
        link: `https://gone-${who}.example/`,
      });
      expect(res.status).toBe(200);
      s = res.json;
    }
    expect((await rowsOf(s.id)).length).toBe(4);
    // The co-author leaves, the invited person declines, the owner removes the third.
    expect(
      (
        await call(t.public, "POST", `/api/submissions/${s.id}/leave`, {
          cookie: cookies.co,
          body: {},
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await call(t.public, "POST", `/api/me/invitations/${s.id}/answer`, {
          cookie: cookies.invitee,
          body: { answer: "decline" },
        })
      ).json,
    ).toEqual({ answer: "declined" });
    s = await read(cookies.owner, s.id);
    const removed = await call(
      t.public,
      "DELETE",
      `/api/submissions/${s.id}/contributors/${ids.third}`,
      {
        cookie: cookies.owner,
        body: { version: s.version },
      },
    );
    expect(removed.status).toBe(200);
    // Only the owner's entry is left, in the table and on the page.
    expect((await rowsOf(s.id)).map((r) => r.personId)).toEqual([ids.owner]);
    s = await read(cookies.owner, s.id);
    expect(s.contributors.map((c) => c.personId)).toEqual([ids.owner]);
    expect(findLeaks(s, ["GONE-", "gone-"])).toEqual([]);
    // The notices to the owner named them as the proposal did.
    const notices = (await mailTo(address("owner"))).slice(-2);
    expect(notices.map((m) => m.subject)).toEqual([
      "Test call: GONE-name of co left your proposal",
      "Test call: GONE-name of invitee declined to take part in your proposal",
    ]);

    // Sent in, its chair sees the two who left as the owner typed them when inviting: no
    // bio, no link, and nothing of what was written on the proposal since.
    s = await submit(cookies.owner, await filled(cookies.owner, s));
    const chair = await read(cookies.chair, s.id);
    expect(chair.view).toBe("chair");
    expect(
      chair.contributors.map((c) => [c.status, c.displayName, c.affiliation, c.bio, c.link]),
    ).toEqual([
      ["confirmed", "PROFILE-Owner-Name", "PROFILE-Owner-Aff", "PROFILE-Owner-Bio-en", null],
      ["declined", "Typed Co", "Typed House", null, null],
      ["declined", "Typed Invitee", null, null, null],
    ]);
    expect(findLeaks(chair, ["GONE-", "gone-"])).toEqual([]);
    const csv = await (
      await t.public.request(`/api/conferences/${K}/contributors.csv`, {
        headers: { cookie: cookies.chair },
      })
    ).text();
    expect(findLeaks(csv, ["GONE-", "gone-"])).toEqual([]);
    expect(csv).toContain("Typed Co");
  });

  it("an entry goes with its proposal when the draft is deleted", async () => {
    let s = await draft(cookies.owner);
    s = await invite(cookies.owner, s, "co", { name: "Typed Co" });
    expect((await rowsOf(s.id)).length).toBe(2);
    const gone = await call(t.public, "DELETE", `/api/submissions/${s.id}`, {
      cookie: cookies.owner,
      body: { version: s.version },
    });
    expect(gone.status).toBe(204);
    expect(await rowsOf(s.id)).toEqual([]);
  });
});

/**
 * Who reads an entry, route by route. One proposal for each way a committee reviews, each
 * with an owner, a confirmed co-author and an invited person, and an entry for each that
 * holds a marker in every value.
 */
describe("who reads an entry", () => {
  const FORMATS = ["talk", "exhibition", "performance"] as const;
  type Format = (typeof FORMATS)[number];
  const subs = {} as Record<Format, Sub>;
  const mark = (format: Format, who: string) => ({
    name: `ENTRY-name-${format}-${who}`,
    affiliation: `ENTRY-house-${format}-${who}`,
    bio: `ENTRY-vita-${format}-${who}`,
    link: `https://entry-folio-${format}-${who}.example/`,
  });
  const whole = (format: Format, who: string) => [
    `ENTRY-name-${format}-${who}`,
    `ENTRY-house-${format}-${who}`,
    `ENTRY-vita-${format}-${who}`,
    `entry-folio-${format}-${who}`,
  ];
  const named = (format: Format, who: string) => whole(format, who).slice(0, 2);
  const texts = (format: Format, who: string) => whole(format, who).slice(2);
  const everyEntry = FORMATS.flatMap((f) => ["owner", "co", "invitee"].flatMap((w) => whole(f, w)));
  let tokenM: string;
  let tokenC: string;

  beforeAll(async () => {
    for (const format of FORMATS) {
      let s = await draft(cookies.owner, format);
      s = await invite(cookies.owner, s, "co", { name: "Typed Co" });
      s = await invite(cookies.owner, s, "invitee", { name: "Typed Invitee" });
      expect((await confirm(cookies.co, s.id)).status).toBe(200);
      s = await read(cookies.owner, s.id);
      for (const who of ["owner", "co", "invitee"] as const) {
        const res = await save({ cookie: cookies.owner }, s, ids[who], mark(format, who));
        expect(res.status, JSON.stringify(res.json)).toBe(200);
        s = res.json;
      }
      subs[format] = s;
    }
    tokenM = (
      await createApiToken(t.db, { personId: ids.chair, conferenceId, tier: "M", name: "m" })
    ).token;
    tokenC = (
      await createApiToken(t.db, { personId: ids.chair, conferenceId, tier: "C", name: "c" })
    ).token;
  }, 120_000);

  it("while it is a draft: its people, and nobody else by any route", async () => {
    for (const format of FORMATS) {
      const s = subs[format];
      const mine = ["owner", "co", "invitee"].flatMap((w) => whole(format, w));
      // The owner and the co-author: every entry, with the addresses.
      for (const who of ["owner", "co"] as const) {
        const out = await read(cookies[who], s.id);
        expect(out.view, who).toBe("submitter");
        expect(findLeaks(out, mine), who).toEqual(mine);
        expect(findLeaks(out, [address("co"), address("invitee")]), who).toHaveLength(2);
      }
      // Someone invited is one of its people: the entries, their own among them, and no address.
      const invited = await read(cookies.invitee, s.id);
      expect(invited.view).toBe("invitee");
      expect(findLeaks(invited, mine)).toEqual(mine);
      expect(findLeaks(invited, [address("owner"), address("co"), address("invitee")])).toEqual([]);
      // Nobody else is told that it exists.
      for (const who of ["stranger", "chair", "reviewer"] as const) {
        expect((await get(cookies[who], s.id)).status, who).toBe(404);
      }
      expect((await get(undefined, s.id)).status).toBe(404);
      // Never a profile, to any of them.
      for (const who of ["owner", "co", "invitee"] as const) {
        expect(findLeaks(await read(cookies[who], s.id), ALL_PROFILES), who).toEqual([]);
      }
    }
    // The lists: "My submissions" for each of its people; nothing in the chairs' list, in an
    // agent's of either tier, or in an export.
    for (const who of ["owner", "co", "invitee"] as const) {
      const list = await call(t.public, "GET", "/api/me/submissions", { cookie: cookies[who] });
      expect(findLeaks(list.json, everyEntry).length, who).toBe(everyEntry.length);
    }
    const chairs = await call(t.public, "GET", `/api/conferences/${K}/submissions?limit=500`, {
      cookie: cookies.chair,
    });
    expect(findLeaks(chairs.json, everyEntry)).toEqual([]);
  });

  it("the invitation's page and its email name the owner and the invited person as the proposal does, and hold nothing else of anyone", async () => {
    const s = subs.exhibition;
    // The invitation is sent again, now that the proposal has its entries.
    t.setNow(new Date(NOW.getTime() + 2 * 60 * 60 * 1000));
    const resent = await call(
      t.public,
      "POST",
      `/api/submissions/${s.id}/contributors/${ids.invitee}/resend`,
      { cookie: cookies.owner, body: { version: s.version } },
    );
    expect(resent.status).toBe(204);
    t.setNow(NOW);
    const mail = (await mailTo(address("invitee"))).at(-1);
    expect(mail?.text).toContain("ENTRY-name-exhibition-owner");
    const others = [
      ...texts("exhibition", "owner"),
      "ENTRY-house-exhibition-owner",
      ...whole("exhibition", "co"),
      ...whole("exhibition", "invitee"),
      ...ALL_PROFILES,
    ];
    expect(findLeaks([mail?.subject, mail?.text], others)).toEqual([]);
    const info = await call(t.public, "POST", "/api/invitations/info", {
      body: { token: await inviteToken(address("invitee")) },
    });
    expect(info.status).toBe(200);
    expect(info.json).toMatchObject({
      ownerName: "ENTRY-name-exhibition-owner",
      invitedName: "ENTRY-name-exhibition-invitee",
    });
    // Not their own bio or link, nor anyone's: the page is opened by whoever holds the link.
    expect(
      findLeaks(info.json, [
        ...others.filter((x) => x !== "ENTRY-name-exhibition-invitee"),
        "ENTRY-house-exhibition-invitee",
        ...texts("exhibition", "invitee"),
      ]),
    ).toEqual([]);
  });

  it("sent in: its chairs read every entry, on the proposal's page, in the list and in both exports", async () => {
    for (const format of FORMATS) {
      subs[format] = await submit(cookies.owner, await filled(cookies.owner, subs[format], format));
    }
    const mine = (format: Format) => ["owner", "co", "invitee"].flatMap((w) => whole(format, w));
    for (const format of FORMATS) {
      const out = await read(cookies.chair, subs[format].id);
      expect(out.view).toBe("chair");
      expect(findLeaks(out, mine(format))).toEqual(mine(format));
      expect(out.contributors.map((c) => c.savedBy)).toEqual([ids.owner, ids.owner, ids.owner]);
      // Of the accounts: the address of whoever confirmed, and what no entry holds of them.
      expect(findLeaks(out, ["PROFILE-Owner-", "PROFILE-Co-", "PROFILE-Invitee-"])).toEqual([]);
      expect(findLeaks(out, ["PROFILE-pronouns"])).toEqual(["PROFILE-pronouns"]);
    }
    const list = await call(t.public, "GET", `/api/conferences/${K}/submissions?limit=500`, {
      cookie: cookies.chair,
    });
    expect(findLeaks(list.json, everyEntry)).toEqual(everyEntry);
    const fetchCsv = async (kind: string, headers: Record<string, string>, internal = false) => {
      const res = await (internal ? t.internal : t.public).request(
        `/api/conferences/${K}/${kind}.csv`,
        { headers },
      );
      return { status: res.status, text: await res.text() };
    };
    const contributorsCsv = await fetchCsv("contributors", { cookie: cookies.chair });
    expect(contributorsCsv.status).toBe(200);
    expect(findLeaks(contributorsCsv.text, everyEntry)).toEqual(everyEntry);
    // (Read as text, the file has lost the byte order mark it begins with.)
    expect(contributorsCsv.text.replace(/^\uFEFF/, "").split("\r\n")[0]).toBe(
      '"reference","position","role","status","is_owner","name","email","affiliation","country","pronouns","has_bio","bio","link"',
    );
    // The rows of these three proposals hold nothing of anyone's profile. (Other proposals
    // of this file are in the export too, and their owner's entry began as the profile.)
    const references = FORMATS.map((f) => subs[f].id.slice(0, 8).toUpperCase());
    const rows = (text: string, marks: string[]) =>
      text.split("\r\n").filter((line) => marks.some((mark) => line.includes(mark)));
    const theirs = rows(contributorsCsv.text, references);
    expect(theirs).toHaveLength(9);
    expect(findLeaks(theirs, ALL_PROFILES)).toEqual(["PROFILE-"]);
    expect(findLeaks(theirs, ["PROFILE-Owner-", "PROFILE-Co-", "PROFILE-Invitee-"])).toEqual([]);
    // Of an account, the export has what the chair's page has: for whoever confirmed, their
    // address, country and pronouns; for someone invited, the address the owner typed.
    expect(theirs.filter((line) => line.includes("PROFILE-pronouns"))).toHaveLength(6);
    expect(theirs.filter((line) => line.includes('"invited"')).join()).not.toContain("PROFILE-");
    // The proposals' export names each person as the proposal does.
    const submissionsCsv = await fetchCsv("submissions", { cookie: cookies.chair });
    const names = FORMATS.flatMap((f) =>
      ["owner", "co", "invitee"].map((w) => `ENTRY-name-${f}-${w}`),
    );
    expect(findLeaks(submissionsCsv.text, names)).toEqual(names);
    const listed = rows(
      submissionsCsv.text,
      FORMATS.map((f) => subs[f].id),
    );
    expect(listed).toHaveLength(3);
    expect(findLeaks(listed, ALL_PROFILES)).toEqual([]);
    // An agent of tier M gets no export; one of tier C gets its owner's, where content may be.
    expect((await fetchCsv("contributors", { authorization: `Bearer ${tokenM}` })).status).toBe(
      403,
    );
    const viaC = await fetchCsv("contributors", { authorization: `Bearer ${tokenC}` }, true);
    expect(viaC.text).toBe(contributorsCsv.text);
    // A reviewer of the committee, a stranger and the public have no export and no such list.
    for (const cookie of [cookies.reviewer, cookies.stranger]) {
      expect((await fetchCsv("contributors", { cookie })).status).toBe(403);
      const theirs = await call(t.public, "GET", `/api/conferences/${K}/submissions?limit=500`, {
        cookie,
      });
      expect(findLeaks(theirs.json, everyEntry)).toEqual([]);
    }
  });

  it("an agent of tier M is given nothing of an entry, by any tool or route; one of tier C what its owner is", async () => {
    const m = await connect(t.public, tokenM);
    const c = await connect(t.internal, tokenC);
    const parse = (result: Awaited<ReturnType<Client["callTool"]>>) =>
      JSON.parse((result.content as { text: string }[])[0]?.text ?? "null");
    for (const tool of ["list_submissions", "conference_overview", "presenter_cap_report"]) {
      const out = await m.callTool({
        name: tool,
        arguments: tool === "list_submissions" ? { limit: 500 } : {},
      });
      expect(parse(out).error, tool).toBeUndefined();
      expect(findLeaks(out, [...everyEntry, ...ALL_PROFILES]), tool).toEqual([]);
    }
    // The list does hold these three proposals, as numbers and keys.
    const listed = parse(await m.callTool({ name: "list_submissions", arguments: { limit: 500 } }));
    for (const format of FORMATS) {
      const item = (listed.items as { id: string; view: string }[]).find(
        (i) => i.id === subs[format].id,
      );
      expect(item?.view, format).toBe("metadata");
    }
    for (const format of FORMATS) {
      const args = { name: "get_submission", arguments: { id: subs[format].id } };
      const forM = await m.callTool(args);
      expect(parse(forM).view).toBe("metadata");
      expect(findLeaks(forM, [...everyEntry, ...ALL_PROFILES])).toEqual([]);
      const forC = parse(await c.callTool(args));
      expect(forC.view).toBe("chair");
      expect(forC).toEqual(await read(cookies.chair, subs[format].id));
    }
    await m.close();
    await c.close();
    const rest = await call(t.public, "GET", `/api/conferences/${K}/submissions?limit=500`, {
      token: tokenM,
    });
    expect(rest.status).toBe(200);
    expect(findLeaks(rest.json, [...everyEntry, ...ALL_PROFILES])).toEqual([]);
    for (const format of FORMATS) {
      const one = await call(t.public, "GET", `/api/submissions/${subs[format].id}`, {
        token: tokenM,
      });
      expect(findLeaks(one.json, [...everyEntry, ...ALL_PROFILES])).toEqual([]);
    }
  });

  it("its reviewers, as their committee's review allows: nothing under anonymized review, names where names are shown, the bio and the link where it is open", async () => {
    for (const format of FORMATS) {
      await t.db
        .insert(assignments)
        .values({ conferenceId, reviewerId: ids.reviewer, submissionId: subs[format].id });
    }
    // Assigned, and the conference not in review yet: nothing of any of them.
    for (const format of FORMATS) {
      expect((await get(cookies.reviewer, subs[format].id)).status).toBe(404);
    }
    await setPhase("reviewing");
    try {
      const view = async (format: Format) => (await get(cookies.reviewer, subs[format].id)).json;
      // Anonymized (the scientific committee is double-blind): no entry, of anyone, and no
      // list of people at all.
      const anonymized = await view("talk");
      expect(anonymized).toMatchObject({ view: "reviewer", blindMode: "double" });
      expect(findLeaks(anonymized, [...everyEntry, ...ALL_PROFILES, "@example.org"])).toEqual([]);
      expect("contributors" in anonymized).toBe(false);
      // Names shown: the name and the affiliation of whoever confirmed, never the bio or the
      // link, never someone who is only invited.
      const single = await view("exhibition");
      expect(single).toMatchObject({ view: "reviewer", blindMode: "single" });
      const shownSingle = [...named("exhibition", "owner"), ...named("exhibition", "co")];
      expect(findLeaks(single, everyEntry)).toEqual(shownSingle);
      // Open: their bios and links too, and still nobody who has not confirmed.
      const open = await view("performance");
      expect(open).toMatchObject({ view: "reviewer", blindMode: "open" });
      const shownOpen = [...whole("performance", "owner"), ...whole("performance", "co")];
      expect(findLeaks(open, everyEntry)).toEqual(shownOpen);
      for (const out of [single, open]) {
        expect(findLeaks(out, [...ALL_PROFILES, "@example.org", ids.owner, ids.co])).toEqual([]);
      }
      // The reviewer's own lists hold no more than that.
      const mine = await call(t.public, "GET", "/api/me/reviews", { cookie: cookies.reviewer });
      expect(mine.status).toBe(200);
      expect(findLeaks(mine.json, [...everyEntry, ...ALL_PROFILES])).toEqual([]);
      const list = await call(t.public, "GET", `/api/conferences/${K}/submissions?limit=500`, {
        cookie: cookies.reviewer,
      });
      expect(findLeaks(list.json, everyEntry).sort()).toEqual(
        [...shownSingle, ...shownOpen].sort(),
      );
      // A reviewer saves no entry, and neither does a chair, of a proposal in review.
      for (const who of ["reviewer", "chair"] as const) {
        const res = await save({ cookie: cookies[who] }, subs.performance, ids.owner, {
          name: "X",
        });
        expect(res.status, who).toBe(403);
      }
    } finally {
      await setPhase("cfp_open");
      await t.db.delete(assignments).where(eq(assignments.conferenceId, conferenceId));
    }
  });

  it("the public once the proposal is published, of whoever confirmed; and an agent of tier M not the bio or the link even then", async () => {
    const s = subs.exhibition;
    expect((await get(undefined, s.id)).status).toBe(404);
    await t.db.update(submissions).set({ status: "published" }).where(eq(submissions.id, s.id));
    try {
      const forPublic = (await get(undefined, s.id)).json;
      expect(forPublic.view).toBe("public");
      const confirmed = [...whole("exhibition", "owner"), ...whole("exhibition", "co")];
      expect(findLeaks(forPublic, everyEntry)).toEqual(confirmed);
      expect(findLeaks(forPublic, [...ALL_PROFILES, "@example.org", ids.owner])).toEqual([]);
      // A stranger and a reviewer without an assignment are the public here.
      expect((await get(cookies.stranger, s.id)).json).toEqual(forPublic);
      // An agent of tier M: the names and affiliations the program prints, and no bio or link.
      const forM = (await call(t.public, "GET", `/api/submissions/${s.id}`, { token: tokenM }))
        .json;
      expect(forM.view).toBe("public");
      expect(findLeaks(forM, everyEntry)).toEqual([
        ...named("exhibition", "owner"),
        ...named("exhibition", "co"),
      ]);
      const m = await connect(t.public, tokenM);
      const viaTool = await m.callTool({ name: "get_submission", arguments: { id: s.id } });
      expect(
        findLeaks(viaTool, [...texts("exhibition", "owner"), ...texts("exhibition", "co")]),
      ).toEqual([]);
      await m.close();
    } finally {
      await t.db.update(submissions).set({ status: "submitted" }).where(eq(submissions.id, s.id));
    }
  });

  it("names and affiliations are looked for in anonymized text as the proposal has them and as the accounts of those who confirmed have them, and a missing or long bio is noted by its entries", async () => {
    let s = await draft(cookies.owner, "talk");
    const entry = await save({ cookie: cookies.owner }, s, ids.owner, {
      name: "Quirina Entryname",
      affiliation: "Institute of Entry Studies",
    });
    s = entry.json;
    const said = async (abstract: string) => {
      const res = await call(t.public, "PATCH", `/api/submissions/${s.id}`, {
        cookie: cookies.owner,
        body: { version: s.version, title: "Anonymized", abstract },
      });
      expect(res.status).toBe(200);
      s = res.json;
      const check = await call(t.public, "GET", `/api/submissions/${s.id}/check`, {
        cookie: cookies.owner,
      });
      return check.json as {
        selfIdentification: { path: string; kind: string }[];
        missingBios: number[];
        longBios: number[];
      };
    };
    // The name and the affiliation on the proposal are found.
    const found = await said(
      `${words(250)} as Quirina Entryname wrote at the Institute of Entry Studies`,
    );
    expect(found.selfIdentification).toEqual([
      { path: "abstract", kind: "name" },
      { path: "abstract", kind: "affiliation" },
    ]);
    // RC-63-001. So are the account's own of whoever has confirmed, the owner among them,
    // whatever the proposal calls them by now: the text would name its author all the same.
    const profile = await said(`${words(250)} as PROFILE-Owner-Name wrote at PROFILE-Owner-Aff`);
    expect(profile.selfIdentification).toEqual([
      { path: "abstract", kind: "name" },
      { path: "abstract", kind: "affiliation" },
    ]);
    // What the check says is where and of what kind: never the words, and never whose.
    expect(findLeaks(profile, ["PROFILE-", "Quirina", "Entry Studies"])).toEqual([]);
    // The conference asks for bios: the owner's entry has none now.
    expect(profile.missingBios).toEqual([0]);
    expect(profile.longBios).toEqual([]);

    // Someone else who has confirmed: their account is looked for, whatever name the owner
    // keeps for them, and the owner is told the place and the kind and nothing of the account.
    // Someone who is only invited: what the owner typed, and nothing of their account.
    s = await invite(cookies.owner, s, "co", { name: "Typed Co" });
    s = await invite(cookies.owner, s, "invitee", { name: "Typed Invitee" });
    expect((await confirm(cookies.co, s.id)).status).toBe(200);
    s = await read(cookies.owner, s.id);
    const renamed = await save({ cookie: cookies.owner }, s, ids.co, { name: "X" });
    expect(renamed.status).toBe(200);
    s = renamed.json;
    const co = await said(`${words(250)} as PROFILE-Co-Name wrote at PROFILE-Co-Aff`);
    expect(co.selfIdentification).toEqual([
      { path: "abstract", kind: "name" },
      { path: "abstract", kind: "affiliation" },
    ]);
    const everything = await call(t.public, "GET", `/api/submissions/${s.id}`, {
      cookie: cookies.owner,
    });
    // The owner's page holds the words of the owner's own abstract, and the co-author's
    // account nowhere else: not on the proposal, and not in what the check answers.
    expect(
      findLeaks({ ...everything.json, abstract: "" }, ["PROFILE-Co-", "PROFILE-Invitee-"]),
    ).toEqual([]);
    expect(findLeaks(co, ["PROFILE-"])).toEqual([]);
    const invited = await said(
      `${words(250)} as PROFILE-Invitee-Name wrote at PROFILE-Invitee-Aff`,
    );
    expect(invited.selfIdentification).toEqual([]);
    const typedName = await said(`${words(250)} as Typed Invitee wrote`);
    expect(typedName.selfIdentification).toEqual([{ path: "abstract", kind: "name" }]);
  });
});

/**
 * A version of the app from before the entries reads and writes none of them. What it relies
 * on is the database's to keep (a place on a proposal can be made and removed without an
 * entry), and what it leaves behind is put right when this version starts again.
 */
describe("what an older version of the app leaves, and the next start of this one", () => {
  it("that version's writes go through with the table there: a place without an entry, and a place removed with one", async () => {
    let s = await draft(cookies.owner);
    s = await invite(cookies.owner, s, "co", { name: "Typed Co" });
    // It adds someone and writes no entry: nothing requires one.
    await t.db.insert(contributions).values({
      submissionId: s.id,
      personId: ids.third,
      role: "coauthor",
      position: 2,
      status: "invited",
      invitedEmail: address("third"),
      invitedName: "Typed By The Older Version",
    });
    // It removes someone who has one: the entry goes with their place.
    await t.db
      .delete(contributions)
      .where(and(eq(contributions.submissionId, s.id), eq(contributions.personId, ids.co)));
    expect((await rowsOf(s.id)).map((r) => r.personId)).toEqual([ids.owner]);
    // This version reads the proposal all the same: the person without an entry has no name
    // yet, and nothing of their account is shown in its place.
    const read1 = await read(cookies.owner, s.id);
    expect(read1.contributors.map((c) => [c.personId, c.displayName])).toEqual([
      [ids.owner, "PROFILE-Owner-Name"],
      [ids.third, null],
    ]);
    // It deletes the proposal: every entry goes with it.
    await t.db.delete(submissions).where(eq(submissions.id, s.id));
    expect(await rowsOf(s.id)).toEqual([]);
  });

  it("at the next start, whoever has no entry gets what that version showed of them, whoever declined loses theirs, and a second start changes nothing", async () => {
    let s = await draft(cookies.owner, "talk", "es");
    s = await invite(cookies.owner, s, "invitee");
    const saved = await save({ cookie: cookies.owner }, s, ids.owner, {
      name: "Olga, As She Wrote It",
      bio: "A bio written on the proposal.",
      link: "https://olga.example/",
    });
    s = saved.json;
    // The older version runs for a while. It invites two people, and one of them confirms: it
    // shows the first as typed, and the second by their profile.
    await t.db.insert(contributions).values([
      {
        submissionId: s.id,
        personId: ids.third,
        role: "coauthor",
        position: 2,
        status: "invited",
        invitedEmail: address("third"),
        invitedName: "Typed Third",
        invitedAffiliation: "Typed House",
      },
      {
        submissionId: s.id,
        personId: ids.co,
        role: "coauthor",
        position: 3,
        status: "confirmed",
        invitedEmail: address("co"),
        invitedName: "Typed Co",
      },
    ]);
    // Someone invited under this version, by the address alone, confirms under the older one:
    // their entry is still without a name.
    await t.db
      .update(contributions)
      .set({ status: "confirmed" })
      .where(and(eq(contributions.submissionId, s.id), eq(contributions.personId, ids.invitee)));
    // And on another proposal someone declines under it: their entry is still there.
    let other = await draft(cookies.owner);
    other = await invite(cookies.owner, other, "co", { name: "Typed Co" });
    const withBio = await save({ cookie: cookies.owner }, other, ids.co, {
      name: "Typed Co",
      bio: "LEFT-bio of someone who then declined",
    });
    expect(withBio.status).toBe(200);
    await t.db
      .update(contributions)
      .set({ status: "declined" })
      .where(and(eq(contributions.submissionId, other.id), eq(contributions.personId, ids.co)));
    // Until this version starts again, the entry that was left is shown to nobody.
    expect(findLeaks(await read(cookies.owner, other.id), ["LEFT-bio"])).toEqual([]);

    await moveOverEntries(t.db);
    const after = async () =>
      (await rowsOf(s.id))
        .sort((a, b) => a.personId.localeCompare(b.personId))
        .map((r) => [r.personId, r.name, r.affiliation, r.bio, r.link, r.savedByPersonId]);
    const expected = [
      // Saved on the proposal: untouched.
      [
        ids.owner,
        "Olga, As She Wrote It",
        null,
        "A bio written on the proposal.",
        "https://olga.example/",
        ids.owner,
      ],
      // Confirmed under the older version, which showed their profile: that is their entry.
      [ids.co, "PROFILE-Co-Name", "PROFILE-Co-Aff", "PROFILE-Co-Bio-en", null, null],
      // Invited here without a name, confirmed there: the name they confirmed under.
      [ids.invitee, "PROFILE-Invitee-Name", null, null, null, null],
      // Invited there: as the owner typed them.
      [ids.third, "Typed Third", "Typed House", null, null, null],
    ].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    expect(await after()).toEqual(expected);
    expect(await rowsOf(other.id)).toHaveLength(1);
    expect((await rowsOf(other.id))[0]?.personId).toBe(ids.owner);
    // A second start, and a third: nothing left to do.
    const all = async () =>
      (await t.db.select().from(contributionEntries)).sort((a, b) =>
        `${a.submissionId}${a.personId}`.localeCompare(`${b.submissionId}${b.personId}`),
      );
    const settled = await all();
    await moveOverEntries(t.db);
    await moveOverEntries(t.db);
    expect(await all()).toEqual(settled);
    // The owner's own entry is never given a name by a start: it is theirs to type.
    const nameless = await draft(cookies.stranger);
    await t.db
      .update(people)
      .set({ displayName: "Named Afterwards" })
      .where(eq(people.id, ids.stranger));
    await moveOverEntries(t.db);
    expect((await rowsOf(nameless.id))[0]?.name).toBeNull();
    await t.db.update(people).set({ displayName: null }).where(eq(people.id, ids.stranger));
  });

  it("whoever saved an entry can be removed from the database without taking it along", async () => {
    const [temp] = await t.db
      .insert(people)
      .values({ email: "pe-temp@example.org", displayName: "Temp" })
      .returning({ id: people.id });
    const s = await draft(cookies.owner);
    await t.db
      .update(contributionEntries)
      .set({ savedByPersonId: temp?.id, savedAt: NOW })
      .where(eq(contributionEntries.submissionId, s.id));
    await t.db.delete(people).where(eq(people.id, temp?.id ?? ""));
    const [row] = await rowsOf(s.id);
    expect(row).toMatchObject({ savedByPersonId: null, name: "PROFILE-Owner-Name" });
  });
});

/** What these tests say of a person in a database from before the entries. */
type PersonThen = { displayName?: string; affiliation?: string; bios?: Record<string, string> };

/**
 * A person in a database as it was before the entries, written by the columns the table had
 * then. The table has gained a column since (`site_language`), which such a database does not
 * have: an insert through today's table definition names it, and is refused there.
 */
async function personThen(db: Db, email: string, profile: PersonThen): Promise<string> {
  await db.execute(sql`
    insert into people (email, display_name, affiliation, bios)
    values (${email}, ${profile.displayName ?? null}, ${profile.affiliation ?? null},
      ${JSON.stringify(profile.bios ?? {})}::jsonb)
  `);
  const [row] = await db.select({ id: people.id }).from(people).where(eq(people.email, email));
  return row?.id ?? "";
}

/**
 * A conference in such a database, by the columns the table had then, for the same reason:
 * the table has gained a column since (`practice_of`, spec 07).
 */
async function conferenceThen(db: Db, slug: string, config: unknown): Promise<{ id: string }> {
  await db.execute(sql`
    insert into conferences (slug, phase, config)
    values (${slug}, 'cfp_open', ${JSON.stringify(config)}::jsonb)
  `);
  const [row] = await db
    .select({ id: conferences.id })
    .from(conferences)
    .where(eq(conferences.slug, slug));
  if (!row) throw new Error("the conference was not written");
  return row;
}

describe("moving over: the migration", () => {
  it("gives everyone who is on a proposal that day an entry that says what the proposal showed of them, and whoever declined none", async () => {
    // A database as it was before the entries: every migration up to the one before them.
    const all = fileURLToPath(new URL("../drizzle", import.meta.url));
    const journal = JSON.parse(readFileSync(join(all, "meta/_journal.json"), "utf8")) as {
      entries: { idx: number; tag: string }[];
    };
    const first = journal.entries.findIndex((e) => e.tag === "0013_contribution_entries");
    expect(first).toBeGreaterThan(0);
    // The two of this step, one after the other. What a later step added comes after them, and
    // is run with them on "the day the entries land", below.
    expect(journal.entries.slice(first, first + 2).map((e) => e.tag)).toEqual([
      "0013_contribution_entries",
      "0014_entries_moved_over",
    ]);
    const before = mkdtempSync(join(tmpdir(), "elochair-before-entries-"));
    for (const e of journal.entries.slice(0, first)) {
      writeFileSync(join(before, `${e.tag}.sql`), readFileSync(join(all, `${e.tag}.sql`)));
    }
    mkdirSync(join(before, "meta"));
    writeFileSync(
      join(before, "meta/_journal.json"),
      JSON.stringify({ ...journal, entries: journal.entries.slice(0, first) }),
    );
    const old = openDatabase({ migrationsDir: before });
    await old.migrate();
    const db = old.db;
    const none = await db.execute(
      sql`select 1 from information_schema.tables where table_name = 'contribution_entries'`,
    );
    expect((none as unknown as { rows: unknown[] }).rows).toEqual([]);

    const config = theCall("moving-call");
    const k = await conferenceThen(db, "moving-call", config);
    const person = (email: string, profile: PersonThen = {}) => personThen(db, email, profile);
    const owner = await person("mv-owner@example.org", {
      displayName: "Olga Owner",
      affiliation: "  Owner House ",
      bios: { en: "Owner bio in English", es: "\nBio de Olga en español\n" },
    });
    const confirmed = await person("mv-confirmed@example.org", {
      displayName: "Carla Confirmed",
      bios: { pt: "Bio em português", fr: "Bio en français" },
    });
    const nameless = await person("mv-nameless@example.org", { bios: { es: "   " } });
    const invited = await person("mv-invited@example.org", {
      displayName: "SECRET profile name",
      affiliation: "SECRET profile affiliation",
      bios: { es: "SECRET profile bio" },
    });
    const declined = await person("mv-declined@example.org", { displayName: "Dan Declined" });
    const [s] = await db
      .insert(submissions)
      .values({
        conferenceId: k?.id ?? "",
        ownerPersonId: owner,
        typeKey: "talk",
        language: "es",
        title: "Before the entries",
        abstract: "Words.",
      })
      .returning({ id: submissions.id });
    const submissionId = s?.id ?? "";
    // Written as that version wrote them: these columns, and no others.
    const place = (
      personId: string,
      position: number,
      status: string,
      typed: [string, string | null, string | null] | null,
    ) =>
      db.execute(sql`
        insert into contributions (submission_id, person_id, role, position, status, invited_email, invited_name, invited_affiliation)
        values (${submissionId}, ${personId}, ${position === 0 ? "lead" : "coauthor"}, ${position}, ${status},
          ${typed?.[0] ?? null}, ${typed?.[1] ?? null}, ${typed?.[2] ?? null})`);
    await place(owner, 0, "confirmed", null);
    await place(confirmed, 1, "confirmed", [
      "mv-confirmed@example.org",
      "Typed Carla",
      "Typed House",
    ]);
    await place(nameless, 2, "confirmed", ["mv-nameless@example.org", "Typed Nameless", null]);
    await place(invited, 3, "invited", [
      "mv-invited@example.org",
      "Typed Invited",
      "Typed Invited House",
    ]);
    await place(declined, 4, "declined", ["mv-declined@example.org", "Typed Declined", null]);

    // The day the entries land.
    await migrate(db as never, { migrationsFolder: all });
    const moved = (await db.select().from(contributionEntries)).sort((a, b) =>
      a.personId.localeCompare(b.personId),
    );
    const byPerson = new Map(moved.map((r) => [r.personId, r]));
    // Confirmed: the profile, as the proposal showed it; the bio in the proposal's language.
    expect(byPerson.get(owner)).toMatchObject({
      name: "Olga Owner",
      affiliation: "Owner House",
      bio: "Bio de Olga en español",
      link: null,
      savedAt: null,
      savedByPersonId: null,
    });
    // No bio in Spanish or in the conference's main language: the first by its code (fr).
    expect(byPerson.get(confirmed)).toMatchObject({
      name: "Carla Confirmed",
      affiliation: null,
      bio: "Bio en français",
    });
    // Confirmed without a name on the profile: the proposal showed none, and has none.
    expect(byPerson.get(nameless)).toMatchObject({ name: null, affiliation: null, bio: null });
    // Invited: what the owner typed, and nothing of the account.
    expect(byPerson.get(invited)).toMatchObject({
      name: "Typed Invited",
      affiliation: "Typed Invited House",
      bio: null,
      link: null,
    });
    expect(findLeaks(moved, ["SECRET"])).toEqual([]);
    // Declined: no entry.
    expect(byPerson.has(declined)).toBe(false);
    expect(moved).toHaveLength(4);

    // The app's own statement, on the same people, gives the very same entries: the migration
    // is a copy of it. (Taken away and given again.)
    const text = (rows: typeof moved) =>
      rows.map((r) => [r.personId, r.name, r.affiliation, r.bio, r.link]);
    await db.delete(contributionEntries);
    await giveEntries(db);
    const given = (await db.select().from(contributionEntries)).sort((a, b) =>
      a.personId.localeCompare(b.personId),
    );
    expect(text(given)).toEqual(text(moved));
    // And at a start of the server there is nothing left to do.
    await moveOverEntries(db);
    expect(text(await db.select().from(contributionEntries)).length).toBe(4);
    await old.close();
  });
});

describe("test people and test proposals (spec 04)", () => {
  it("a test author keeps a test proposal's entries whatever the call says, the chair behind them is on record, and the reset removes them all and nothing real", async () => {
    const page = await call(t.public, "GET", `/api/conferences/${K}/test-people`, {
      cookie: cookies.chair,
    });
    expect(page.status).toBe(200);
    const testPeople = page.json.people as {
      id: string;
      key: string;
      name: string;
      email: string;
    }[];
    const author1 = testPeople.find((p) => p.key === "author1");
    const author2 = testPeople.find((p) => p.key === "author2");
    if (!author1 || !author2) throw new Error("no test authors");
    const act = (id: string) =>
      call(t.public, "POST", `/api/conferences/${K}/test-people/${id}/act`, {
        cookie: cookies.chair,
        body: {},
      });
    const back = () =>
      call(t.public, "POST", "/api/me/acting/end", { cookie: cookies.chair, body: {} });
    const realBefore = (await t.db.select().from(contributionEntries)).length;
    // The real call is closed (the conference is in review): a test proposal is not bound
    // by it.
    await setPhase("reviewing");
    expect((await act(author1.id)).status).toBe(200);
    let s: Sub;
    try {
      s = await draft(cookies.chair);
      // The test author's own entry begins as the test person's profile.
      expect(s.contributors[0]).toMatchObject({ displayName: author1.name, bio: null });
      const invited = await call(t.public, "POST", `/api/submissions/${s.id}/contributors`, {
        cookie: cookies.chair,
        body: {
          version: s.version,
          email: author2.email,
          role: "coauthor",
          lang: "en",
          name: "Typed Test Two",
        },
      });
      expect(invited.status, JSON.stringify(invited.json)).toBe(201);
      s = invited.json;
      const saved = await save({ cookie: cookies.chair }, s, author2.id, {
        name: "Test Two, As Printed",
        bio: "A test bio.",
        link: "https://test-two.example/",
      });
      expect(saved.status, JSON.stringify(saved.json)).toBe(200);
      expect(saved.json.contributors[1]).toMatchObject({
        displayName: "Test Two, As Printed",
        savedBy: author1.id,
      });
      s = saved.json;
    } finally {
      await back();
    }
    // The other test author confirms, and corrects their own entry, and nobody else's.
    expect((await act(author2.id)).status).toBe(200);
    try {
      expect((await confirm(cookies.chair, s.id)).json).toEqual({ answer: "confirmed" });
      const theirs = await read(cookies.chair, s.id);
      const own = await save({ cookie: cookies.chair }, theirs, author2.id, {
        name: "Test Two, In Their Words",
      });
      expect(own.status).toBe(200);
      expect(own.json.contributors[1]).toMatchObject({ savedBy: author2.id });
      expect(
        (await save({ cookie: cookies.chair }, own.json, author1.id, { name: "No" })).status,
      ).toBe(403);
    } finally {
      await back();
    }
    await setPhase("cfp_open");
    // The audit log names the chair who acted, and the test person whose entry it was.
    const rows = await t.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "contributor.entry_saved"), eq(auditLog.targetId, s.id)));
    expect(rows.map((r) => r.actorPersonId)).toEqual([ids.chair, ids.chair]);
    // As themself the chair is not one of its people, and a draft is nobody else's.
    expect((await get(cookies.chair, s.id)).status).toBe(404);
    expect(
      (await save({ cookie: cookies.chair }, s, author1.id, { name: "As A Chair" })).status,
    ).toBe(404);
    // No real list and no export holds a test proposal's entries.
    const csv = await (
      await t.public.request(`/api/conferences/${K}/contributors.csv`, {
        headers: { cookie: cookies.chair },
      })
    ).text();
    expect(findLeaks(csv, ["Test Two", "test-two.example"])).toEqual([]);

    expect((await rowsOf(s.id)).length).toBe(2);
    const k = (await t.db.select().from(conferences).where(eq(conferences.id, conferenceId)))[0];
    if (!k) throw new Error("no conference");
    const config = (await saveConference(t.db, theCall(K))).config;
    const counts = await resetTestData(
      t.db,
      { id: k.id, slug: k.slug, phase: k.phase, config, reviewBeganAt: null, practiceOf: null },
      "system",
    );
    expect(counts.proposals).toBeGreaterThanOrEqual(1);
    expect(await rowsOf(s.id)).toEqual([]);
    const testIds = testPeople.map((p) => p.id);
    expect(
      await t.db
        .select()
        .from(contributionEntries)
        .where(inArray(contributionEntries.personId, testIds)),
    ).toEqual([]);
    // Every real entry is still there.
    expect((await t.db.select().from(contributionEntries)).length).toBe(realBefore);
  });
});

/*
 * The in-memory database runs one statement at a time, so nothing above can show what happens
 * when two saves meet, and it is not the Postgres the app runs on. On Postgres
 * (TEST_DATABASE_URL, as for settings-locks.test.ts and people.test.ts) they do run at once,
 * and the two migrations are run by the server they are written for. Run this before a release
 * that touches the entries:
 *   docker run --rm -d --name elochair-entries -e POSTGRES_PASSWORD=entries \
 *     -p 127.0.0.1:55477:5432 postgres:16
 *   TEST_DATABASE_URL=postgres://postgres:entries@127.0.0.1:55477/postgres \
 *     npx vitest run apps/server/src/proposal-entries.test.ts
 */
describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "on Postgres, entries and requests made at the same moment",
  () => {
    let pg: TestApp;
    const run = Date.now();
    const slug = `entries-pg-${run}`;
    const mail = (who: string) => `pe-pg-${run}-${who}@example.org`;
    const who = {} as Record<"owner" | "co" | "other", { cookie: string; id: string }>;
    /** A save from a page that holds `s`: it names that version, and the entry `s` shows. */
    const pgSave = (cookie: string, s: Sub, target: string, bio: string) => {
      const shown = s.contributors.find((c) => c.personId === target);
      return call(pg.public, "PUT", `/api/submissions/${s.id}/contributors/${target}/entry`, {
        cookie,
        body: {
          version: s.version,
          base: entryRevision(shown && { ...shown, name: shown.displayName }),
          name: "A Name",
          affiliation: null,
          bio,
          link: null,
        },
      });
    };
    const pgRows = (submissionId: string) =>
      pg.db
        .select()
        .from(contributionEntries)
        .where(eq(contributionEntries.submissionId, submissionId));
    /** A draft with the owner and one person invited, who confirms where asked. */
    async function proposal(confirmed: boolean): Promise<Sub> {
      const made = await call(pg.public, "POST", `/api/conferences/${slug}/submissions`, {
        cookie: who.owner.cookie,
        body: { typeKey: "talk", language: "en", participationMode: "in_person" },
      });
      expect(made.status, JSON.stringify(made.json)).toBe(201);
      await pg.db.delete(invitationSends);
      const invited = await call(
        pg.public,
        "POST",
        `/api/submissions/${made.json.id}/contributors`,
        {
          cookie: who.owner.cookie,
          body: {
            version: made.json.version,
            email: mail("co"),
            role: "coauthor",
            lang: "en",
            name: "Typed Co",
          },
        },
      );
      expect(invited.status, JSON.stringify(invited.json)).toBe(201);
      if (!confirmed) return invited.json;
      const answered = await call(pg.public, "POST", `/api/me/invitations/${made.json.id}/answer`, {
        cookie: who.co.cookie,
        body: { answer: "confirm", acceptedAgreements: AGREEMENTS, displayName: "Cora Co" },
      });
      expect(answered.status, JSON.stringify(answered.json)).toBe(200);
      return (
        await call(pg.public, "GET", `/api/submissions/${made.json.id}`, {
          cookie: who.owner.cookie,
        })
      ).json;
    }

    beforeAll(async () => {
      pg = await makeTestApp({}, { databaseUrl: process.env.TEST_DATABASE_URL });
      pg.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
      pg.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
      pg.setNow(NOW);
      await saveConference(pg.db, theCall(slug), "cfp_open");
      for (const name of ["owner", "co", "other"] as const) {
        const cookie = await signIn(pg, mail(name));
        who[name] = { cookie, id: await personId(pg, mail(name)) };
      }
    }, 120_000);
    afterAll(() => pg?.close());

    it("the owner and a co-author save the same entry at once: one save stands, and the other is told the proposal changed", async () => {
      for (let round = 0; round < 5; round++) {
        const s = await proposal(true);
        const [byOwner, byCo] = await Promise.all([
          pgSave(who.owner.cookie, s, who.co.id, `The owner's wording, round ${round}.`),
          pgSave(who.co.cookie, s, who.co.id, `Cora's own wording, round ${round}.`),
        ]);
        expect([byOwner.status, byCo.status].sort(), `round ${round}`).toEqual([200, 409]);
        const stale = byOwner.status === 409 ? byOwner : byCo;
        expect(stale.json).toEqual({ error: "stale", version: s.version + 1 });
        const [row] = (await pgRows(s.id)).filter((r) => r.personId === who.co.id);
        // What stands is the whole of one of the two, with whose it was.
        expect([
          [`The owner's wording, round ${round}.`, who.owner.id],
          [`Cora's own wording, round ${round}.`, who.co.id],
        ]).toContainEqual([row?.bio, row?.savedByPersonId]);
        expect(row?.savedByPersonId).toBe(byOwner.status === 200 ? who.owner.id : who.co.id);
        const after = await call(pg.public, "GET", `/api/submissions/${s.id}`, {
          cookie: who.owner.cookie,
        });
        expect(after.json.version).toBe(s.version + 1);
      }
    });

    it("an entry is saved while its person declines, or leaves: whichever comes first, no entry is left for someone who is gone", async () => {
      for (let round = 0; round < 5; round++) {
        // Invited: the owner writes their bio at the moment they decline.
        const invited = await proposal(false);
        const [saved, declined] = await Promise.all([
          pgSave(who.owner.cookie, invited, who.co.id, "A bio for someone who is declining."),
          call(pg.public, "POST", `/api/me/invitations/${invited.id}/answer`, {
            cookie: who.co.cookie,
            body: { answer: "decline" },
          }),
        ]);
        expect(declined.status, `round ${round}`).toBe(200);
        // Saved first, and then gone with them; or told that the proposal has changed.
        expect([200, 409], `round ${round}`).toContain(saved.status);
        expect((await pgRows(invited.id)).map((r) => r.personId)).toEqual([who.owner.id]);

        // Confirmed: they correct their own entry at the moment they leave.
        const joined = await proposal(true);
        const [own, left] = await Promise.all([
          pgSave(who.co.cookie, joined, who.co.id, "A bio by someone who is leaving."),
          call(pg.public, "POST", `/api/submissions/${joined.id}/leave`, {
            cookie: who.co.cookie,
            body: {},
          }),
        ]);
        expect(left.status, `round ${round}`).toBe(204);
        // Saved and then gone with them; or, once they have left, told what anyone is told to
        // whom the draft is not shown (404): they are no longer one of its people.
        expect([200, 404], `round ${round}`).toContain(own.status);
        expect((await pgRows(joined.id)).map((r) => r.personId)).toEqual([who.owner.id]);
      }
    });

    it("two people are invited to one proposal at once, and the server starts meanwhile: each has one entry", async () => {
      const made = await call(pg.public, "POST", `/api/conferences/${slug}/submissions`, {
        cookie: who.owner.cookie,
        body: { typeKey: "talk", language: "en", participationMode: "in_person" },
      });
      await pg.db.delete(invitationSends);
      const invite = (name: "co" | "other") =>
        call(pg.public, "POST", `/api/submissions/${made.json.id}/contributors`, {
          cookie: who.owner.cookie,
          body: {
            version: made.json.version,
            email: mail(name),
            role: "coauthor",
            lang: "en",
            name: `Typed ${name}`,
          },
        });
      const [a, b] = await Promise.all([invite("co"), invite("other"), moveOverEntries(pg.db)]);
      // Both name the same version: one invitation goes through, the other is out of date.
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      await moveOverEntries(pg.db);
      const rows = await pgRows(made.json.id);
      expect(rows.map((r) => r.name).sort()).toEqual(
        [null, a.status === 201 ? "Typed co" : "Typed other"].sort(),
      );
      expect(new Set(rows.map((r) => r.personId)).size).toBe(rows.length);
    });

    it("the two migrations run on Postgres, and move everyone over", async () => {
      // A database of its own, as it was before the entries.
      const admin = postgres(process.env.TEST_DATABASE_URL as string, {
        max: 1,
        onnotice: () => {},
      });
      const name = `entries_moving_${run}`;
      await admin.unsafe(`create database ${name}`);
      const url = new URL(process.env.TEST_DATABASE_URL as string);
      url.pathname = `/${name}`;
      const all = fileURLToPath(new URL("../drizzle", import.meta.url));
      const journal = JSON.parse(readFileSync(join(all, "meta/_journal.json"), "utf8")) as {
        entries: { idx: number; tag: string }[];
      };
      const first = journal.entries.findIndex((e) => e.tag === "0013_contribution_entries");
      const before = mkdtempSync(join(tmpdir(), "elochair-before-entries-pg-"));
      for (const e of journal.entries.slice(0, first)) {
        writeFileSync(join(before, `${e.tag}.sql`), readFileSync(join(all, `${e.tag}.sql`)));
      }
      mkdirSync(join(before, "meta"));
      writeFileSync(
        join(before, "meta/_journal.json"),
        JSON.stringify({ ...journal, entries: journal.entries.slice(0, first) }),
      );
      const old = openDatabase({ url: url.toString(), migrationsDir: before });
      try {
        await old.migrate();
        const db = old.db;
        const k = await conferenceThen(db, "moving-pg", theCall("moving-pg"));
        const person = (email: string, profile: PersonThen = {}) => personThen(db, email, profile);
        const owner = await person("mv-pg-owner@example.org", {
          displayName: "Olga Owner",
          affiliation: "Owner House",
          bios: { en: "Owner bio in English", es: "Bio de Olga" },
        });
        const invited = await person("mv-pg-invited@example.org", {
          displayName: "SECRET profile name",
          bios: { es: "SECRET profile bio" },
        });
        const declined = await person("mv-pg-declined@example.org", { displayName: "Dan" });
        const [s] = await db
          .insert(submissions)
          .values({
            conferenceId: k?.id ?? "",
            ownerPersonId: owner,
            typeKey: "talk",
            language: "es",
            title: "Before the entries",
            abstract: "Words.",
          })
          .returning({ id: submissions.id });
        const place = (personId: string, position: number, status: string, typed: string | null) =>
          db.execute(sql`
            insert into contributions (submission_id, person_id, role, position, status, invited_email, invited_name)
            values (${s?.id ?? ""}, ${personId}, ${position === 0 ? "lead" : "coauthor"}, ${position}, ${status},
              ${typed ? `${typed}@example.org` : null}, ${typed})`);
        await place(owner, 0, "confirmed", null);
        await place(invited, 1, "invited", "Typed Invited");
        await place(declined, 2, "declined", "Typed Declined");
        // The day the entries land, on the server they land on.
        const now = openDatabase({ url: url.toString() });
        try {
          await now.migrate();
          const moved = await now.db.select().from(contributionEntries);
          expect(
            moved
              .map((r) => [r.personId, r.name, r.affiliation, r.bio, r.link, r.savedByPersonId])
              .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
          ).toEqual(
            [
              [owner, "Olga Owner", "Owner House", "Bio de Olga", null, null],
              [invited, "Typed Invited", null, null, null, null],
            ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
          );
          // The app's own statement finds nothing left to do, and gives the same entries.
          await moveOverEntries(now.db);
          expect(await now.db.select().from(contributionEntries)).toEqual(moved);
          await now.db.delete(contributionEntries);
          await giveEntries(now.db);
          const given = await now.db.select().from(contributionEntries);
          expect(given.map((r) => [r.personId, r.name, r.affiliation, r.bio]).sort()).toEqual(
            moved.map((r) => [r.personId, r.name, r.affiliation, r.bio]).sort(),
          );
          // That version's own removal of a person takes their entry along.
          await now.db.delete(contributions).where(eq(contributions.personId, invited));
          expect((await now.db.select().from(contributionEntries)).map((r) => r.personId)).toEqual([
            owner,
          ]);
        } finally {
          await now.close();
        }
      } finally {
        await old.close();
        await admin.unsafe(`drop database ${name}`);
        await admin.end();
      }
    });
  },
);
