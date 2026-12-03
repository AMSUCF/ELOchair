import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findLeaks } from "@elochair/policy/testing";
import { ConferenceConfig, type ConferenceConfigInput } from "@elochair/schema";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCli } from "./cli";
import {
  assignments,
  auditLog,
  conferences,
  contributions,
  people,
  submissions,
} from "./db/schema";
import { fixtureCall } from "./fixtures";
import type { MemoryTransport } from "./mail";
import { RateLimiter } from "./ratelimit";
import { createApiToken, getConference, grantRole, saveConference } from "./repo";
import { call, entryBase, makeTestApp, personId, signIn, type TestApp } from "./testkit";

/*
 * The people of a proposal (spec 05, step 1): roles that match the format, and the address
 * check of "Add a person". Each rule of the spec has a test here that fails without it.
 *
 * The conference is the made-up call with three of its formats changed for these tests: a
 * "piece" for the exhibition, which names its own roles; a "round table" whose roles leave the
 * lead out; and the talk, which says nothing of roles, as every format did before.
 */

const NOW = new Date("2027-02-01T12:00:00Z");
const K = "people-call";
const AGREEMENTS = fixtureCall.agreements?.map((a) => ({ key: a.key, version: a.version })) ?? [];
const words = (n: number, w = "verse") => Array.from({ length: n }, () => w).join(" ");

const PIECE_ROLES = [
  {
    key: "lead",
    label: { en: "Lead artist", es: "Artista principal" },
  },
  { key: "coauthor", label: { en: "Fellow artist", es: "Artista" } },
] as const;
const TABLE_ROLES = [
  { key: "moderator", label: { en: "Organizer or moderator" } },
  { key: "panelist", label: { en: "Speaker at the table" } },
] as const;

/** The made-up call, with roles of their own for two of its formats. */
function withRoles(base: ConferenceConfigInput, slug: string): ConferenceConfigInput {
  const config = structuredClone(base);
  config.slug = slug;
  config.submissionTypes = config.submissionTypes.map((type) =>
    type.key === "exhibition"
      ? { ...type, roles: PIECE_ROLES.map((r) => ({ ...r, label: { ...r.label } })) }
      : type.key === "panel"
        ? {
            ...type,
            // One person is enough here, so that a proposal without a lead can be sent in.
            team: { min: 1, max: 6 },
            roles: TABLE_ROLES.map((r) => ({ ...r, label: { ...r.label } })),
          }
        : type,
  );
  return config;
}

let t: TestApp;
let conferenceId: string;
type Who = "owner" | "co" | "invitee" | "stranger" | "chair" | "reviewer";
const cookies = {} as Record<Who, string>;
const address = (who: string) => `pp-${who}@example.org`;
/** What a person's row holds: none of it is ever in an answer of the address check. */
const NAME = { co: "MARK-Coauthor-Name", owner: "MARK-Owner-Name" };

type Sub = { id: string; version: number; contributors: { personId: string; role: string }[] };

const start = (cookie: string, typeKey: string, more: Record<string, unknown> = {}) =>
  call(t.public, "POST", `/api/conferences/${K}/submissions`, {
    cookie,
    body: { typeKey, language: "en", participationMode: "in_person", ...more },
  });
async function draft(cookie: string, typeKey: string, more: Record<string, unknown> = {}) {
  const res = await start(cookie, typeKey, more);
  expect(res.status, JSON.stringify(res.json)).toBe(201);
  return res.json as Sub;
}
const read = async (cookie: string, id: string) =>
  (await call(t.public, "GET", `/api/submissions/${id}`, { cookie })).json as Sub;
const invite = (
  cookie: string,
  s: Sub,
  email: string,
  role: string,
  lang: "en" | "es" | "pt" = "en",
) =>
  call(t.public, "POST", `/api/submissions/${s.id}/contributors`, {
    cookie,
    body: { version: s.version, email, role, lang },
  });
const change = (cookie: string, s: Sub, target: string, body: Record<string, unknown>) =>
  call(t.public, "PATCH", `/api/submissions/${s.id}/contributors/${target}`, {
    cookie,
    body: { version: s.version, ...body },
  });
const check = (id: string, email: unknown, opts: { cookie?: string; token?: string } = {}) =>
  call(t.public, "POST", `/api/submissions/${id}/address-check`, { ...opts, body: { email } });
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
const roleOf = async (submissionId: string, who: string) => {
  const [row] = await t.db
    .select({ role: contributions.role })
    .from(contributions)
    .where(
      and(eq(contributions.submissionId, submissionId), eq(contributions.personId, ids[who] ?? "")),
    );
  return row?.role;
};
const ids = {} as Record<string, string>;

beforeAll(async () => {
  t = await makeTestApp();
  t.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
  t.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
  t.setNow(NOW);
  conferenceId = (await saveConference(t.db, withRoles(fixtureCall, K), "cfp_open")).id;
  for (const who of ["owner", "co", "invitee", "stranger", "chair", "reviewer"] as Who[]) {
    cookies[who] = await signIn(t, address(who));
    ids[who] = await personId(t, address(who));
  }
  for (const who of ["owner", "co"] as const) {
    const saved = await call(t.public, "PUT", "/api/me/profile", {
      cookie: cookies[who],
      body: {
        displayName: NAME[who],
        affiliation: "MARK-Affiliation",
        country: null,
        languages: ["en"],
        pronouns: null,
        orcid: null,
        bios: {},
      },
    });
    expect(saved.status).toBe(200);
  }
  await grantRole(t.db, { conferenceId, personId: ids.chair as string, role: "chair" });
  await grantRole(t.db, {
    conferenceId,
    personId: ids.reviewer as string,
    role: "reviewer",
    scope: ["scientific"],
  });
});

afterAll(async () => {
  await t.close();
});

describe("roles that match the format", () => {
  it("the conference says which roles each format offers, and what it calls them", async () => {
    const told = await call(t.public, "GET", `/api/conferences/${K}`);
    const formats = told.json.config.submissionTypes as {
      key: string;
      roles?: { key: string; label: Record<string, string> }[];
    }[];
    const rolesOf = (key: string) => formats.find((f) => f.key === key)?.roles;
    expect(rolesOf("exhibition")).toEqual(PIECE_ROLES);
    expect(rolesOf("panel")?.map((r) => r.key)).toEqual(["moderator", "panelist"]);
    // A format that says nothing has no list: it offers all five, as before.
    expect(rolesOf("talk")).toBeUndefined();
  });

  it("whoever starts a proposal is the format's first role unless they choose another", async () => {
    const piece = await draft(cookies.owner, "exhibition");
    expect(piece.contributors.map((c) => c.role)).toEqual(["lead"]);
    // A round table has no lead: its first role is whoever organizes it.
    const table = await draft(cookies.owner, "panel");
    expect(table.contributors.map((c) => c.role)).toEqual(["moderator"]);
    const chosen = await draft(cookies.owner, "panel", { ownRole: "panelist" });
    expect(chosen.contributors.map((c) => c.role)).toEqual(["panelist"]);
    // A format without a list: the lead, as it always was, or any of the five.
    expect((await draft(cookies.owner, "talk")).contributors.map((c) => c.role)).toEqual(["lead"]);
    for (const ownRole of ["lead", "presenter", "coauthor", "panelist", "moderator"]) {
      const any = await draft(cookies.owner, "talk", { ownRole });
      expect(any.contributors.map((c) => c.role)).toEqual([ownRole]);
    }
  });

  it("starting with a role the format does not offer is refused, and nothing is made", async () => {
    const before = (await call(t.public, "GET", "/api/me/submissions", { cookie: cookies.owner }))
      .json;
    for (const [typeKey, ownRole] of [
      ["exhibition", "presenter"],
      ["exhibition", "moderator"],
      ["panel", "lead"],
      ["panel", "coauthor"],
    ]) {
      const res = await start(cookies.owner, typeKey as string, { ownRole });
      expect(res.status, `${typeKey} as ${ownRole}`).toBe(422);
      expect(res.json).toEqual({
        error: "invalid",
        issues: [{ path: "ownRole", code: "role_not_offered" }],
      });
    }
    const after = (await call(t.public, "GET", "/api/me/submissions", { cookie: cookies.owner }))
      .json;
    expect(after).toEqual(before);
  });

  it("inviting someone to a role the format does not offer is refused, and nobody is written to", async () => {
    const piece = await draft(cookies.owner, "exhibition");
    const sent = mailbox().sent.length;
    for (const role of ["presenter", "panelist", "moderator"]) {
      const res = await invite(cookies.owner, piece, address("never-invited"), role);
      expect(res.status, role).toBe(422);
      expect(res.json).toEqual({
        error: "invalid",
        issues: [{ path: "role", code: "role_not_offered" }],
      });
    }
    await mailTo(address("never-invited"));
    expect(mailbox().sent.length).toBe(sent);
    // No person was made for the address either: the refusal comes before anything is written.
    expect(
      await t.db
        .select()
        .from(people)
        .where(eq(people.email, address("never-invited"))),
    ).toEqual([]);
    expect((await read(cookies.owner, piece.id)).contributors).toHaveLength(1);
    // The role it does offer is taken.
    const ok = await invite(cookies.owner, piece, address("piece-artist"), "coauthor");
    expect(ok.status).toBe(201);
    expect(ok.json.contributors.map((c: { role: string }) => c.role)).toEqual(["lead", "coauthor"]);
  });

  it("the invitation's email and its page name the role as the format does", async () => {
    const piece = await draft(cookies.owner, "exhibition");
    const first = await invite(cookies.owner, piece, address("mail-en"), "coauthor", "en");
    expect(first.status).toBe(201);
    const english = (await mailTo(address("mail-en"))).at(-1)?.text ?? "";
    expect(english).toContain("has listed you as Fellow artist on a proposal");
    expect(english).not.toContain("co-author");
    // In Spanish, the format's Spanish name for it.
    const second = await invite(cookies.owner, first.json, address("mail-es"), "coauthor", "es");
    expect(second.status).toBe(201);
    const spanish = (await mailTo(address("mail-es"))).at(-1)?.text ?? "";
    expect(spanish).toContain("con el rol de Artista en una propuesta");
    expect(spanish).not.toContain("coautoría");
    // In Portuguese the format has no name for it: the conference's main language, as for the
    // format's own name beside it.
    const third = await invite(cookies.owner, second.json, address("mail-pt"), "coauthor", "pt");
    expect(third.status).toBe(201);
    const portuguese = (await mailTo(address("mail-pt"))).at(-1)?.text ?? "";
    expect(portuguese).toContain("Fellow artist");
    expect(portuguese).not.toContain("coautoria");

    // The page of the invitation is told the format's name for the role, to say it too.
    const info = await call(t.public, "POST", "/api/invitations/info", {
      body: { token: await inviteToken(address("mail-en")) },
    });
    expect(info.status).toBe(200);
    expect(info.json.role).toBe("coauthor");
    expect(info.json.roleLabel).toEqual({ en: "Fellow artist", es: "Artista" });
    // And the conference's main language, which the name falls back to as the email's does.
    expect(info.json.conference.defaultLanguage).toBe("en");

    // A format without names of its own: the standard word, and no label, as before.
    const talk = await draft(cookies.owner, "talk");
    expect((await invite(cookies.owner, talk, address("mail-talk"), "coauthor")).status).toBe(201);
    const standard = (await mailTo(address("mail-talk"))).at(-1)?.text ?? "";
    expect(standard).toContain("has listed you as co-author on a proposal");
    const plain = await call(t.public, "POST", "/api/invitations/info", {
      body: { token: await inviteToken(address("mail-talk")) },
    });
    expect(plain.json.roleLabel).toBeNull();
  });

  it("a role is changed to one the format offers, and to no other", async () => {
    const table = await draft(cookies.owner, "panel");
    const refused = await change(cookies.owner, table, ids.owner as string, { role: "lead" });
    expect(refused.status).toBe(422);
    expect(refused.json).toEqual({
      error: "invalid",
      issues: [{ path: "role", code: "role_not_offered" }],
    });
    expect(await roleOf(table.id, "owner")).toBe("moderator");
    const taken = await change(cookies.owner, table, ids.owner as string, { role: "panelist" });
    expect(taken.status).toBe(200);
    expect(await roleOf(table.id, "owner")).toBe("panelist");
  });

  it("a proposal without a lead is sent in where its format has no lead's role", async () => {
    const table = await draft(cookies.owner, "panel");
    const filled = await call(t.public, "PATCH", `/api/submissions/${table.id}`, {
      cookie: cookies.owner,
      body: { version: table.version, title: "A round table", abstract: words(400) },
    });
    expect(filled.status, JSON.stringify(filled.json)).toBe(200);
    const sent = await call(t.public, "POST", `/api/submissions/${table.id}/submit`, {
      cookie: cookies.owner,
      body: { version: filled.json.version, acceptedAgreements: AGREEMENTS },
    });
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    // Where the format has the role, a proposal still needs its lead.
    const piece = await draft(cookies.owner, "exhibition", { ownRole: "coauthor" });
    const pieceFilled = await call(t.public, "PATCH", `/api/submissions/${piece.id}`, {
      cookie: cookies.owner,
      body: { version: piece.version, title: "A piece", abstract: words(400) },
    });
    const refused = await call(t.public, "POST", `/api/submissions/${piece.id}/submit`, {
      cookie: cookies.owner,
      body: { version: pieceFilled.json.version, acceptedAgreements: AGREEMENTS },
    });
    expect(refused.status).toBe(422);
    expect(refused.json.issues).toContainEqual({ path: "contributions", code: "no_lead" });
  });

  it("a proposal keeps a role its format no longer offers, until it is changed", async () => {
    // Made while its format offered all five: the owner presents, and someone moderates.
    const slug = "people-before";
    const before = structuredClone(fixtureCall);
    before.slug = slug;
    const conference = await saveConference(t.db, before, "cfp_open");
    const made = await call(t.public, "POST", `/api/conferences/${slug}/submissions`, {
      cookie: cookies.owner,
      body: { typeKey: "exhibition", language: "en", participationMode: "in_person" },
    });
    expect(made.status).toBe(201);
    const invited = await invite(cookies.owner, made.json, address("kept-moderator"), "moderator");
    expect(invited.status).toBe(201);
    const moderator = await personId(t, address("kept-moderator"));
    ids.kept = moderator;
    // The conference then gives the format its own roles: the lead's and a second, no moderator.
    await t.db
      .update(conferences)
      .set({ config: ConferenceConfig.parse(withRoles(before, slug)) })
      .where(eq(conferences.id, conference.id));

    // The proposal is as it was, and the person keeps the role.
    const now = await read(cookies.owner, made.json.id);
    expect(now.contributors.map((c) => c.role)).toEqual(["lead", "moderator"]);
    // Moving them in the list does not touch it, and neither does naming the role they have.
    const moved = await change(cookies.owner, now, moderator, { position: 0 });
    expect(moved.status).toBe(200);
    expect(await roleOf(made.json.id, "kept")).toBe("moderator");
    const same = await change(cookies.owner, moved.json, moderator, { role: "moderator" });
    expect(same.status).toBe(200);
    // It is changed to one the format offers, and after that not back.
    const toOffered = await change(cookies.owner, same.json, moderator, { role: "coauthor" });
    expect(toOffered.status).toBe(200);
    expect(await roleOf(made.json.id, "kept")).toBe("coauthor");
    const back = await change(cookies.owner, toOffered.json, moderator, { role: "moderator" });
    expect(back.status).toBe(422);
    expect(back.json.issues).toEqual([{ path: "role", code: "role_not_offered" }]);
    // And nobody new is invited to it.
    const again = await invite(
      cookies.owner,
      toOffered.json,
      address("new-moderator"),
      "moderator",
    );
    expect(again.status).toBe(422);
    expect(again.json.issues).toEqual([{ path: "role", code: "role_not_offered" }]);
  });

  it("a chair rewords a format's name for a role on the settings screen, and nothing else of the roles changes", async () => {
    const got = await call(t.public, "GET", `/api/conferences/${K}/settings`, {
      cookie: cookies.chair,
    });
    expect(got.status).toBe(200);
    const config = structuredClone(got.json.config) as ConferenceConfig;
    const piece = config.submissionTypes.find((x) => x.key === "exhibition");
    const second = piece?.roles?.find((r) => r.key === "coauthor");
    if (!second) throw new Error("the piece has no second role");
    second.label.en = "Artist";
    const review = await call(t.public, "POST", `/api/conferences/${K}/config/preview`, {
      cookie: cookies.chair,
      ifMatch: got.json.token,
      body: config,
    });
    expect(review.status).toBe(200);
    expect(review.json).toMatchObject({
      canSave: true,
      blocked: null,
      changes: [
        {
          path: "submissionTypes.exhibition.roles.coauthor.label.en",
          before: "Fellow artist",
          after: "Artist",
        },
      ],
    });
    const saved = await call(t.public, "PUT", `/api/conferences/${K}/config`, {
      cookie: cookies.chair,
      ifMatch: got.json.token,
      body: config,
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    const told = await call(t.public, "GET", `/api/conferences/${K}`);
    const roles = (
      told.json.config.submissionTypes as {
        key: string;
        roles?: { key: string; label: unknown }[];
      }[]
    ).find((x) => x.key === "exhibition")?.roles;
    expect(roles).toEqual([
      PIECE_ROLES[0],
      { key: "coauthor", label: { en: "Artist", es: "Artista" } },
    ]);
    // Put back, for the tests that follow.
    second.label.en = "Fellow artist";
    const again = await call(t.public, "GET", `/api/conferences/${K}/settings`, {
      cookie: cookies.chair,
    });
    const restored = await call(t.public, "PUT", `/api/conferences/${K}/config`, {
      cookie: cookies.chair,
      ifMatch: again.json.token,
      body: config,
    });
    expect(restored.status, JSON.stringify(restored.json)).toBe(200);
  });

  it("a change that would make a submitted proposal need a lead it has not got is refused", async () => {
    // The round table that was sent in above has no lead. Taking the format's own roles away
    // would make every such proposal need one.
    const got = await call(t.public, "GET", `/api/conferences/${K}/settings`, {
      cookie: cookies.chair,
    });
    const config = structuredClone(got.json.config) as ConferenceConfig;
    const table = config.submissionTypes.find((x) => x.key === "panel");
    if (!table) throw new Error("no round table");
    delete table.roles;
    const review = await call(t.public, "POST", `/api/conferences/${K}/config/preview`, {
      cookie: cookies.chair,
      ifMatch: got.json.token,
      body: config,
    });
    expect(review.status).toBe(200);
    expect(review.json.canSave).toBe(false);
    expect(review.json.blocked).toMatchObject({ count: 1, byCode: { no_lead: 1 } });
    const saved = await call(t.public, "PUT", `/api/conferences/${K}/config`, {
      cookie: cookies.chair,
      ifMatch: got.json.token,
      body: config,
    });
    expect(saved.status).not.toBe(200);
    const told = await call(t.public, "GET", `/api/conferences/${K}`);
    expect(
      (told.json.config.submissionTypes as { key: string; roles?: unknown[] }[]).find(
        (x) => x.key === "panel",
      )?.roles,
    ).toHaveLength(2);
  });

  it("what is audited about a proposal's people names a role by its key, never by a format's words", async () => {
    // (A change of the configuration is audited value by value, and a format's name for a
    // role is such a value: public text, like the format's own name.)
    const rows = (
      await t.db.select().from(auditLog).where(eq(auditLog.conferenceId, conferenceId))
    ).filter((r) => r.targetType === "submission");
    const invited = rows.filter((r) => r.action === "contributor.invited");
    expect(invited.length).toBeGreaterThan(0);
    expect(invited.map((r) => (r.details as { role?: string }).role)).toContain("coauthor");
    expect(findLeaks(rows, ["Fellow artist", "Lead artist", "Organizer or moderator"])).toEqual([]);
  });
});

describe("the address check of “Add a person”", () => {
  let proposal: Sub;

  beforeAll(async () => {
    // The owner's draft, with a co-author who confirmed and someone invited who has not.
    let s = await draft(cookies.owner, "talk");
    for (const who of ["co", "invitee"]) {
      const res = await invite(cookies.owner, s, address(who), "coauthor");
      expect(res.status, JSON.stringify(res.json)).toBe(201);
      s = res.json;
    }
    const confirmed = await call(t.public, "POST", "/api/invitations/answer", {
      body: {
        token: await inviteToken(address("co")),
        answer: "confirm",
        acceptedAgreements: AGREEMENTS,
      },
    });
    expect(confirmed.status, JSON.stringify(confirmed.json)).toBe(200);
    proposal = await read(cookies.owner, s.id);
  });

  it("tells the owner that an account uses the address: someone has signed in with it", async () => {
    const res = await check(proposal.id, address("stranger"), { cookie: cookies.owner });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ view: "address_check", answer: "account" });
  });

  it("an account also where its person has a name and never signed in", async () => {
    await t.db
      .insert(people)
      .values({ email: address("named-only"), displayName: "MARK-Named-Only" });
    const res = await check(proposal.id, address("named-only"), { cookie: cookies.owner });
    expect(res.json).toEqual({ view: "address_check", answer: "account" });
    expect(findLeaks(res.json, ["MARK-Named-Only"])).toEqual([]);
  });

  it("tells the owner that no account uses it: nobody's address, or one that was only invited", async () => {
    const nobody = await check(proposal.id, address("nobody-at-all"), { cookie: cookies.owner });
    expect(nobody.status).toBe(200);
    expect(nobody.json).toEqual({ view: "address_check", answer: "no_account" });
    // Asking makes nobody: there is still no person for the address.
    expect(
      await t.db
        .select()
        .from(people)
        .where(eq(people.email, address("nobody-at-all"))),
    ).toEqual([]);
    // Invited to another proposal, never signed in, no name: a row, and nobody's account yet.
    const other = await draft(cookies.owner, "talk");
    expect((await invite(cookies.owner, other, address("only-invited"), "coauthor")).status).toBe(
      201,
    );
    expect(
      await t.db
        .select()
        .from(people)
        .where(eq(people.email, address("only-invited"))),
    ).toHaveLength(1);
    const invited = await check(proposal.id, address("only-invited"), { cookie: cookies.owner });
    expect(invited.json).toEqual({ view: "address_check", answer: "no_account" });
  });

  it("reads the address as it is stored: in any case, with spaces around it refused", async () => {
    const upper = await check(proposal.id, address("stranger").toUpperCase(), {
      cookie: cookies.owner,
    });
    expect(upper.json).toEqual({ view: "address_check", answer: "account" });
  });

  it("says nothing of the person: not a name, an affiliation, an id or the address", async () => {
    const res = await check(proposal.id, address("co"), { cookie: cookies.owner });
    expect(res.json).toEqual({ view: "address_check", answer: "account" });
    expect(Object.keys(res.json).sort()).toEqual(["answer", "view"]);
    expect(
      findLeaks(res.json, [NAME.co, "MARK-Affiliation", ids.co as string, address("co")]),
    ).toEqual([]);
  });

  it("takes one whole address and nothing else", async () => {
    for (const body of [
      {},
      { email: "half" },
      { email: "half@" },
      { email: address("stranger"), name: "X" },
      { email: [address("stranger")] },
    ]) {
      const res = await call(t.public, "POST", `/api/submissions/${proposal.id}/address-check`, {
        cookie: cookies.owner,
        body,
      });
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  it("answers nobody but the owner", async () => {
    const asked = address("stranger");
    // What an answer would hold, and what a person's row holds: none of it in any refusal.
    const secret = ["account", "address_check", asked, NAME.co, NAME.owner];
    const cases: [string, { cookie?: string }, number, string][] = [
      ["the public", {}, 401, "unauthenticated"],
      ["a confirmed co-author", { cookie: cookies.co }, 403, "forbidden"],
      ["an invited person", { cookie: cookies.invitee }, 403, "forbidden"],
      // Someone the proposal is not shown to is told what a missing proposal gets.
      ["a stranger", { cookie: cookies.stranger }, 404, "not_found"],
      ["a chair, of a draft", { cookie: cookies.chair }, 404, "not_found"],
      ["a reviewer of the committee", { cookie: cookies.reviewer }, 404, "not_found"],
    ];
    for (const [who, opts, status, error] of cases) {
      const res = await check(proposal.id, asked, opts);
      expect(res.status, who).toBe(status);
      expect(res.json, who).toEqual({ error });
      expect(findLeaks(res.json, secret), who).toEqual([]);
    }
    // A proposal that does not exist, and what is no id: the same as for a stranger.
    for (const id of ["00000000-0000-4000-8000-00000000abcd", "not-an-id"]) {
      const res = await check(id, asked, { cookie: cookies.owner });
      expect(res.status, id).toBe(404);
    }
  });

  it("never answers an agent, whatever its tier and whoever it acts for", async () => {
    // The owner chairs the conference too, and has agents: they are not the owner.
    await grantRole(t.db, { conferenceId, personId: ids.owner as string, role: "chair" });
    for (const who of ["owner", "chair"] as const) {
      const m = await createApiToken(t.db, {
        personId: ids[who] as string,
        conferenceId,
        tier: "M",
        name: `m-${who}`,
      });
      const c = await createApiToken(t.db, {
        personId: ids[who] as string,
        conferenceId,
        tier: "C",
        name: `c-${who}`,
      });
      const onPublic = await check(proposal.id, address("stranger"), { token: m.token });
      expect(onPublic.status, who).toBe(403);
      expect(onPublic.json).toEqual({ error: "agents_read_only" });
      const onInternal = await call(
        t.internal,
        "POST",
        `/api/submissions/${proposal.id}/address-check`,
        { token: c.token, body: { email: address("stranger") } },
      );
      expect(onInternal.status, who).toBe(403);
      expect(onInternal.json).toEqual({ error: "agents_read_only" });
    }
  });

  it("a real proposal cannot take a test person's address, and is told that and no more", async () => {
    for (const email of ["people-call.author1@testpeople.invalid", "any@testpeople.invalid"]) {
      const res = await check(proposal.id, email, { cookie: cookies.owner });
      // The same for the whole domain, whether or not the conference has such a person.
      expect(res.json, email).toEqual({ view: "address_check", answer: "cannot_be_invited" });
    }
  });

  it("is limited to 30 checks in 15 minutes for each person, and the first refusal is audited", async () => {
    t.deps.limits.addressChecksPerPerson = new RateLimiter(30, 15 * 60 * 1000);
    const limited = async () =>
      t.db.select().from(auditLog).where(eq(auditLog.action, "address_check.rate_limited"));
    expect(await limited()).toEqual([]);
    const checked = "MARK-checked-address@example.org";
    for (let i = 0; i < 30; i++) {
      const res = await check(proposal.id, checked, { cookie: cookies.owner });
      expect(res.status, `check ${i + 1}`).toBe(200);
    }
    for (let i = 0; i < 3; i++) {
      const res = await check(proposal.id, checked, { cookie: cookies.owner });
      expect(res.status).toBe(429);
      expect(res.json).toEqual({ error: "rate_limited" });
    }
    // One row for the window, with ids and the limit's name: never the address.
    const rows = await limited();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorPersonId: ids.owner,
      conferenceId,
      targetType: "submission",
      targetId: proposal.id,
      details: { limit: "address_checks_per_person" },
    });
    // The limit is each person's own: someone else's proposal is checked meanwhile.
    const theirs = await draft(cookies.stranger, "talk");
    expect((await check(theirs.id, checked, { cookie: cookies.stranger })).status).toBe(200);
    // Nothing of what was asked is in the audit log, for the checks that were answered either.
    const all = await t.db.select().from(auditLog);
    expect(findLeaks(all, [checked, checked.toLowerCase(), address("nobody-at-all")])).toEqual([]);
    t.deps.limits.addressChecksPerPerson = new RateLimiter(100_000, 60_000);
  });

  it("the server's own limit is 30 checks in 15 minutes", async () => {
    const fresh = await makeTestApp();
    try {
      const limiter = fresh.deps.limits.addressChecksPerPerson;
      for (let i = 0; i < 30; i++) expect(limiter.attempt("someone")).toBe("allowed");
      expect(limiter.attempt("someone")).toBe("refused_first");
      expect(limiter.attempt("someone else")).toBe("allowed");
    } finally {
      await fresh.close();
    }
  });

  it("a test proposal's check says whether the address is a test person of its conference, and nothing of real accounts", async () => {
    // A chair views as a test author and starts a proposal: a test proposal.
    const listed = await call(t.public, "GET", `/api/conferences/${K}/test-people`, {
      cookie: cookies.chair,
    });
    expect(listed.status).toBe(200);
    const authors = (listed.json.people as { id: string; kind: string; email: string }[]).filter(
      (p) => p.kind === "author",
    );
    expect(authors).toHaveLength(2);
    const acting = await call(
      t.public,
      "POST",
      `/api/conferences/${K}/test-people/${authors[0]?.id}/act`,
      { cookie: cookies.chair, body: {} },
    );
    expect(acting.status).toBe(200);
    try {
      const test = await draft(cookies.chair, "talk");
      const told = async (email: string) =>
        (await check(test.id, email, { cookie: cookies.chair })).json;
      // The other test author of this conference can be added.
      expect(await told(authors[1]?.email ?? "")).toEqual({
        view: "address_check",
        answer: "test_person",
      });
      // Everyone else cannot, and the answer is the same whether or not an account uses the
      // address: a real account, an address nobody has, a test address of no conference.
      const only = { view: "address_check", answer: "test_people_only" };
      expect(await told(address("stranger"))).toEqual(only);
      expect(await told(address("co"))).toEqual(only);
      expect(await told(address("nobody-at-all"))).toEqual(only);
      expect(await told("elsewhere.author1@testpeople.invalid")).toEqual(only);
    } finally {
      await call(t.public, "POST", "/api/me/acting/end", { cookie: cookies.chair, body: {} });
    }
    // Back as themselves, the chair is not the test proposal's owner.
    const mine = await call(t.public, "GET", "/api/me/submissions", { cookie: cookies.chair });
    expect(mine.status).toBe(200);
  });

  it("is refused once people can no longer be added: a submitted proposal's chair and reviewer, and the owner after the call", async () => {
    // Sent in, the proposal is its chairs' to read, and still not theirs to add people to.
    const sent = await draft(cookies.stranger, "talk");
    const filled = await call(t.public, "PATCH", `/api/submissions/${sent.id}`, {
      cookie: cookies.stranger,
      body: { version: sent.version, title: "Sent in", abstract: words(260) },
    });
    expect(filled.status, JSON.stringify(filled.json)).toBe(200);
    // Its owner had no name when they started it, so the proposal has none for them: they
    // give it one, on the proposal (spec 05, §1.4), then send it in.
    const named = await call(
      t.public,
      "PUT",
      `/api/submissions/${sent.id}/contributors/${ids.stranger}/entry`,
      {
        cookie: cookies.stranger,
        body: {
          version: filled.json.version,
          base: await entryBase(t, cookies.stranger, sent.id, ids.stranger ?? ""),
          name: "Sam Stranger",
          affiliation: null,
          bio: null,
          link: null,
        },
      },
    );
    expect(named.status, JSON.stringify(named.json)).toBe(200);
    const submitted = await call(t.public, "POST", `/api/submissions/${sent.id}/submit`, {
      cookie: cookies.stranger,
      body: { version: named.json.version, acceptedAgreements: AGREEMENTS },
    });
    expect(submitted.status, JSON.stringify(submitted.json)).toBe(200);
    // While the call is open its owner still adds people, and so still checks.
    expect((await check(sent.id, address("co"), { cookie: cookies.stranger })).status).toBe(200);
    const chair = await check(sent.id, address("co"), { cookie: cookies.chair });
    expect(chair.status).toBe(403);
    expect(chair.json).toEqual({ error: "forbidden" });

    // The conference goes into review, and the proposal gets a reviewer, who reads it.
    await t.db
      .update(conferences)
      .set({ phase: "reviewing" })
      .where(eq(conferences.id, conferenceId));
    await t.db
      .insert(assignments)
      .values({ conferenceId, reviewerId: ids.reviewer as string, submissionId: sent.id });
    const asReviewer = await call(t.public, "GET", `/api/submissions/${sent.id}`, {
      cookie: cookies.reviewer,
    });
    expect(asReviewer.json.view).toBe("reviewer");
    const reviewer = await check(sent.id, address("co"), { cookie: cookies.reviewer });
    expect(reviewer.status).toBe(403);
    expect(reviewer.json).toEqual({ error: "forbidden" });
    // The call is closed: the owner adds nobody, and learns nothing of an address either.
    const late = await check(sent.id, address("co"), { cookie: cookies.stranger });
    expect(late.status).toBe(409);
    expect(late.json).toEqual({ error: "call_closed" });
    expect(findLeaks([chair.json, reviewer.json, late.json], ["account", NAME.co])).toEqual([]);
  });
});

/*
 * Submitted work stays valid when a configuration is imported, as when it is saved on the
 * settings screen (spec 02, §1.9; spec 05, §1.1): `import-config` refuses a configuration that
 * would leave a proposal that was sent in with a problem it does not have now. The rule that
 * made this matter here: a proposal needs a lead only where its format has that role, so a
 * format that gains the lead's role makes every submitted proposal without a lead incomplete.
 */
describe("importing a configuration over submitted work", () => {
  let dir: string;
  const said: string[] = [];
  const cli = (args: string[]) =>
    runCli(args, {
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
  /** The made-up call with a round table one person can send in, with or without its roles. */
  const call_ = (slug: string, roles: "own" | "none"): ConferenceConfigInput => {
    const config = roles === "own" ? withRoles(fixtureCall, slug) : structuredClone(fixtureCall);
    config.slug = slug;
    config.submissionTypes = config.submissionTypes.map((type) =>
      type.key === "panel" ? { ...type, team: { min: 1, max: 6 } } : type,
    );
    return config;
  };
  const file = async (name: string, config: unknown) => {
    const path = join(dir, `${name}.json`);
    await writeFile(path, JSON.stringify(config));
    return path;
  };
  const startAt = async (slug: string, typeKey: string, title: string, words_: number) => {
    const made = await call(t.public, "POST", `/api/conferences/${slug}/submissions`, {
      cookie: cookies.owner,
      body: { typeKey, language: "en", participationMode: "in_person" },
    });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    const filled = await call(t.public, "PATCH", `/api/submissions/${made.json.id}`, {
      cookie: cookies.owner,
      body: { version: made.json.version, title, abstract: words(words_) },
    });
    expect(filled.status, JSON.stringify(filled.json)).toBe(200);
    return filled.json as Sub;
  };
  const sendIn = async (s: Sub) => {
    const sent = await call(t.public, "POST", `/api/submissions/${s.id}/submit`, {
      cookie: cookies.owner,
      body: { version: s.version, acceptedAgreements: AGREEMENTS },
    });
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
  };
  const rowOf = async (id: string) =>
    (await t.db.select().from(submissions).where(eq(submissions.id, id)))[0];
  const peopleOf = (id: string) =>
    t.db.select().from(contributions).where(eq(contributions.submissionId, id));
  const imports = async (slug: string) => {
    const k = await getConference(t.db, slug);
    return (
      await t.db
        .select()
        .from(auditLog)
        .where(eq(auditLog.conferenceId, k?.id ?? ""))
    ).filter((r) => r.action === "conference.config_imported");
  };
  const problems = async (id: string) =>
    (await call(t.public, "GET", `/api/submissions/${id}/check`, { cookie: cookies.owner })).json
      .issues;
  /** A copy of a configuration with one format changed. */
  const changed = (
    config: ConferenceConfigInput,
    key: string,
    change: (type: ConferenceConfigInput["submissionTypes"][number]) => void,
  ) => {
    const next = structuredClone(config);
    const type = next.submissionTypes.find((x) => x.key === key);
    if (!type) throw new Error(`no format ${key}`);
    change(type);
    return next;
  };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "elochair-people-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("refuses a configuration that would make a submitted proposal need a lead it has not got, and changes nothing", async () => {
    const slug = "import-table";
    const own = call_(slug, "own");
    await saveConference(t.db, own, "cfp_open");
    // A round table of its organizer alone, sent in: complete, and without a lead.
    const table = await startAt(slug, "panel", "A table without a lead", 400);
    expect(table.contributors.map((c) => c.role)).toEqual(["moderator"]);
    await sendIn(table);
    expect(await problems(table.id)).toEqual([]);
    const before = {
      conference: await getConference(t.db, slug),
      proposal: await rowOf(table.id),
      people: await peopleOf(table.id),
    };

    // The format loses its own roles (so it offers all five, the lead's among them), or its
    // list gains the lead's: either way that proposal would have no lead.
    const withoutRoles = changed(own, "panel", (type) => {
      delete type.roles;
    });
    const withLead = changed(own, "panel", (type) => {
      type.roles = [{ key: "lead", label: { en: "Convenor" } }, ...(type.roles ?? [])];
    });
    for (const [name, config] of [
      ["no-roles", withoutRoles],
      ["with-lead", withLead],
    ] as const) {
      said.length = 0;
      expect(await cli(["import-config", await file(`${slug}-${name}`, config)]), name).toBe(1);
      const message = said.join("\n");
      // A plain message: the conference, how many proposals, which format, which problem.
      expect(message).toContain(
        `${slug} was not imported: 1 submitted proposal would get a problem`,
      );
      expect(message).toContain("Nothing was changed.");
      expect(message).toContain(
        "format panel (Panel or roundtable): 1 submitted proposal (no_lead: 1)",
      );
      expect(message).toContain("these proposals have no lead");
      // It names no proposal and nobody.
      expect(findLeaks(message, [table.id, "A table without a lead", NAME.owner])).toEqual([]);
    }

    // Forcing is about the phase: it does not wave this through, and the phase does not move.
    said.length = 0;
    expect(
      await cli([
        "import-config",
        await file(`${slug}-forced`, withoutRoles),
        "--phase",
        "draft",
        "--force",
        "--reason",
        "Trying to force it",
      ]),
    ).toBe(1);
    expect(said.join("\n")).toContain("No flag overrides this");

    // The stored configuration, the phase, the proposal and its people are as they were, and
    // no import is on record.
    const after = await getConference(t.db, slug);
    expect(after?.config).toEqual(before.conference?.config);
    expect(after?.phase).toBe("cfp_open");
    expect(await rowOf(table.id)).toEqual(before.proposal);
    expect(await peopleOf(table.id)).toEqual(before.people);
    expect(await problems(table.id)).toEqual([]);
    expect(await imports(slug)).toEqual([]);
  });

  it("imports the same configuration where no submitted proposal would be left without a lead", async () => {
    const slug = "import-empty";
    const own = call_(slug, "own");
    await saveConference(t.db, own, "cfp_open");
    // A draft of a round table is no submitted work: drafts never block.
    const draft_ = await startAt(slug, "panel", "A draft table", 400);
    const withoutRoles = changed(own, "panel", (type) => {
      delete type.roles;
    });
    said.length = 0;
    expect(await cli(["import-config", await file(`${slug}-no-roles`, withoutRoles)])).toBe(0);
    expect(said).toEqual([`saved ${slug} (phase cfp_open)`]);
    const after = await getConference(t.db, slug);
    expect(after?.config.submissionTypes.find((x) => x.key === "panel")?.roles).toBeUndefined();
    expect(await imports(slug)).toHaveLength(1);
    // The draft now says what it lacks, as any draft does.
    expect(await problems(draft_.id)).toContainEqual({ path: "contributions", code: "no_lead" });
  });

  it("imports roles for formats that had none, over submitted proposals that have their lead", async () => {
    // The import a live conference gets: its formats named no roles, and its proposals were
    // sent in with a lead, a panel's too.
    const slug = "import-live";
    const plain = call_(slug, "none");
    await saveConference(t.db, plain, "cfp_open");
    const talk = await startAt(slug, "talk", "A talk with its lead", 260);
    const panel = await startAt(slug, "panel", "A panel with a lead", 400);
    expect(panel.contributors.map((c) => c.role)).toEqual(["lead"]);
    await sendIn(talk);
    await sendIn(panel);
    const before = { talk: await rowOf(talk.id), panel: await rowOf(panel.id) };

    // Every format gets its own roles; the panel's leave the lead out.
    const withOwn = changed(call_(slug, "own"), "talk", (type) => {
      type.roles = [
        { key: "lead", label: { en: "Lead author" } },
        { key: "coauthor", label: { en: "Co-author" } },
        { key: "presenter", label: { en: "Presenter" } },
      ];
    });
    said.length = 0;
    expect(await cli(["import-config", await file(`${slug}-roles`, withOwn)])).toBe(0);
    expect(said).toEqual([`saved ${slug} (phase cfp_open)`]);
    const formats = (await getConference(t.db, slug))?.config.submissionTypes ?? [];
    const keys = (key: string) => formats.find((x) => x.key === key)?.roles?.map((r) => r.key);
    expect(keys("talk")).toEqual(["lead", "coauthor", "presenter"]);
    expect(keys("panel")).toEqual(["moderator", "panelist"]);
    expect(keys("exhibition")).toEqual(["lead", "coauthor"]);
    // The proposals are as they were, and complete: the panel keeps the lead it has.
    expect(await rowOf(talk.id)).toEqual(before.talk);
    expect(await rowOf(panel.id)).toEqual(before.panel);
    expect((await peopleOf(panel.id)).map((c) => c.role)).toEqual(["lead"]);
    expect(await problems(talk.id)).toEqual([]);
    expect(await problems(panel.id)).toEqual([]);
  });

  it("over a stored configuration that can no longer be read, it imports and says that nothing was checked", async () => {
    // The conference of the first test, whose round table without a lead was sent in. Its
    // stored configuration is now one an older schema wrote, which no longer reads: the
    // import is the way to repair it, and has nothing to compare the new one with.
    const slug = "import-table";
    const own = call_(slug, "own");
    const unreadable = structuredClone(own);
    const first = unreadable.submissionTypes[0];
    if (!first) throw new Error("no format");
    first.key = "t".repeat(70);
    await t.db.update(conferences).set({ config: unreadable }).where(eq(conferences.slug, slug));
    await expect(getConference(t.db, slug)).rejects.toThrow();
    said.length = 0;
    expect(await cli(["import-config", await file(`${slug}-repaired`, own)])).toBe(0);
    expect(said).toEqual([
      `saved ${slug} (phase cfp_open)`,
      "the stored configuration could not be read: submitted proposals were not checked against the new one",
    ]);
    expect((await getConference(t.db, slug))?.config).toEqual(ConferenceConfig.parse(own));
  });

  it("is the settings save's own check: any problem a submitted proposal would gain refuses the import", async () => {
    const slug = "import-limits";
    const plain = call_(slug, "none");
    await saveConference(t.db, plain, "cfp_open");
    const talk = await startAt(slug, "talk", "A talk of 290 words", 290);
    await sendIn(talk);
    await grantRole(t.db, {
      conferenceId: (await getConference(t.db, slug))?.id ?? "",
      personId: ids.chair as string,
      role: "chair",
    });
    // Fewer words than the talk that was sent in has.
    const shorter = changed(plain, "talk", (type) => {
      type.abstract = { ...type.abstract, minWords: 100, maxWords: 280 };
    });
    said.length = 0;
    expect(await cli(["import-config", await file(`${slug}-shorter`, shorter)])).toBe(1);
    expect(said.join("\n")).toContain(
      "format talk (Individual talk): 1 submitted proposal (too_many_words: 1)",
    );
    // No word about a lead where that is not the problem.
    expect(said.join("\n")).not.toContain("no_lead");
    expect(
      (await getConference(t.db, slug))?.config.submissionTypes.find((x) => x.key === "talk")
        ?.abstract.maxWords,
    ).toBe(300);
    // The settings screen's review of the same change counts the same proposal.
    const got = await call(t.public, "GET", `/api/conferences/${slug}/settings`, {
      cookie: cookies.chair,
    });
    const review = await call(t.public, "POST", `/api/conferences/${slug}/config/preview`, {
      cookie: cookies.chair,
      ifMatch: got.json.token,
      body: ConferenceConfig.parse(shorter),
    });
    expect(review.json.blocked).toMatchObject({ count: 1, byCode: { too_many_words: 1 } });
    // A change that leaves submitted work valid is imported.
    const longer = changed(plain, "talk", (type) => {
      type.abstract = { ...type.abstract, maxWords: 400 };
    });
    expect(await cli(["import-config", await file(`${slug}-longer`, longer)])).toBe(0);
  });
});
