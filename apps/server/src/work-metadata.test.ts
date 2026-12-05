import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ConferenceConfigInput,
  ENTITY_ROLES,
  entityRevision,
  entryRevision,
} from "@elochair/schema";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCli } from "./cli";
import { auditLog, conferences, contributionEntries, submissions } from "./db/schema";
import { fixtureCall } from "./fixtures";
import { RateLimiter } from "./ratelimit";
import { createApiToken, grantRole, saveConference } from "./repo";
import { call, makeTestApp, personId, signIn, type TestApp } from "./testkit";

/*
 * What an artist tells us about a work, after ELMS (spec 08): the answers of the block, what
 * is said of each person who made the work, the export chairs take for the archive, and the
 * command that gives a stored conference the questions. The made-up call is the conference.
 */

const NOW = new Date("2027-02-01T12:00:00Z");
const K = "wm-call";
let t: TestApp;
const cookies = {} as Record<
  "chair" | "owner" | "co" | "stranger" | "track" | "chairAuthor",
  string
>;
const ids = {} as Record<keyof typeof cookies, string>;
const address = (who: string) => `wm-${who.toLowerCase()}@example.org`;
const out: string[] = [];
/** A folder for the files of a copied conference: `copy-conference` asks for one. */
const files = mkdtempSync(join(tmpdir(), "elochair-works-files-"));
const cli = (args: string[]) => {
  out.length = 0;
  return runCli(args, {
    db: t.db,
    env: { NODE_ENV: "test", FILES_DIR: files },
    migrate: async () => {},
    user: "an-operator",
    now: () => NOW,
    out: { log: (x: string) => out.push(x), error: (x: string) => out.push(x), table: () => {} },
  });
};
const api = (cookie: string | null, method: string, path: string, body?: unknown) =>
  call(t.public, method, path, { ...(cookie ? { cookie } : {}), body });
const theCall = (slug: string): ConferenceConfigInput => ({
  ...structuredClone(fixtureCall),
  slug,
  aliases: [],
});
/** A proposal of a format, started by whoever holds the cookie, with a title. */
async function proposal(cookie: string, typeKey: string, title: string, fields = {}) {
  const made = await api(cookie, "POST", `/api/conferences/${K}/submissions`, {
    typeKey,
    language: "en",
  });
  expect(made.status, JSON.stringify(made.json)).toBe(201);
  const filled = await api(cookie, "PATCH", `/api/submissions/${made.json.id}`, {
    version: made.json.version,
    title,
    abstract: "A work made for this test.",
    fields,
  });
  expect(filled.status, JSON.stringify(filled.json)).toBe(200);
  return made.json.id as string;
}
const read = async (cookie: string, id: string) =>
  (await api(cookie, "GET", `/api/submissions/${id}`)).json;
type Shown = { personId: string; entity?: Record<string, unknown>; displayName: string | null };
const person = (sub: { contributors: Shown[] }, id: string) =>
  sub.contributors.find((c) => c.personId === id);
/** A save of what is said of a person as an entity, on the proposal and the values as they are. */
async function saveEntity(
  cookie: string,
  id: string,
  target: string,
  entity: Record<string, unknown>,
) {
  const now = await read(cookie, id);
  return api(cookie, "PUT", `/api/submissions/${id}/contributors/${target}/entity`, {
    version: now.version,
    base: entityRevision(person(now, target)?.entity as never),
    type: null,
    country: null,
    creditedAs: null,
    relators: [],
    primary: false,
    ...entity,
  });
}
const status = (id: string, value: string) =>
  t.db.update(submissions).set({ status: value, submittedAt: NOW }).where(eq(submissions.id, id));

beforeAll(async () => {
  t = await makeTestApp();
  t.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
  t.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
  t.deps.limits.linkPerEmail = new RateLimiter(100_000, 60_000);
  t.setNow(NOW);
  const k = await saveConference(t.db, theCall(K), "cfp_open");
  for (const who of Object.keys({
    chair: 0,
    owner: 0,
    co: 0,
    stranger: 0,
    track: 0,
    chairAuthor: 0,
  }) as (keyof typeof cookies)[]) {
    cookies[who] = await signIn(t, address(who));
    ids[who] = await personId(t, address(who));
    const named = await api(cookies[who], "PUT", "/api/me/profile", {
      displayName: `Someone ${who}`,
      affiliation: null,
      country: null,
      languages: [],
      pronouns: null,
      orcid: null,
      bios: {},
    });
    expect(named.status).toBe(200);
  }
  await grantRole(t.db, { conferenceId: k.id, personId: ids.chair, role: "chair" });
  await grantRole(t.db, { conferenceId: k.id, personId: ids.chairAuthor, role: "chair" });
  await grantRole(t.db, { conferenceId: k.id, personId: ids.track, role: "track_chair" });
}, 120_000);
afterAll(async () => {
  await t?.close();
  rmSync(files, { recursive: true, force: true });
});

describe("giving a stored conference the questions about a work", () => {
  it("adds them and the roles to the formats named, touches nothing else, and a second run changes nothing", async () => {
    const [before] = await t.db.select().from(conferences).where(eq(conferences.slug, K));
    expect(await cli(["add-work-metadata", "no-such-conference"])).toBe(1);
    expect(out.join("\n")).toContain('no conference "no-such-conference"');
    expect(await cli(["add-work-metadata", K, "--formats", "exhibition,opera"])).toBe(1);
    expect(out.join("\n")).toContain(`${K} has no format "opera"`);
    expect((await t.db.select().from(conferences).where(eq(conferences.slug, K)))[0]).toEqual(
      before,
    );

    expect(await cli(["add-work-metadata", K])).toBe(0);
    expect(out).toEqual([
      `${K}, performance: added 23 questions about the work and the roles for what each person did`,
      `${K}, exhibition: added 23 questions about the work and the roles for what each person did`,
      "Nothing else of the conference was touched. Every question added is optional.",
    ]);
    const [after] = await t.db.select().from(conferences).where(eq(conferences.slug, K));
    expect(after?.phase).toBe(before?.phase);
    type Types = {
      key: string;
      fields: { key: string; elms?: string }[];
      entityRoles?: string[];
    }[];
    const whole = (row: typeof after) => (row ? (row.config as Record<string, unknown>) : {});
    const types = (row: typeof after) => (whole(row).submissionTypes ?? []) as Types;
    for (const was of types(before)) {
      const now = types(after).find((x) => x.key === was.key);
      const asks = ["exhibition", "performance"].includes(was.key);
      // Its own questions, as they were and where they were; the block after them.
      expect(now?.fields.slice(0, was.fields.length), was.key).toEqual(was.fields);
      expect(now?.fields.length, was.key).toBe(was.fields.length + (asks ? 23 : 0));
      expect(now?.entityRoles, was.key).toEqual(asks ? [...ENTITY_ROLES] : undefined);
      const { fields: _a, entityRoles: _b, ...restNow } = now ?? { fields: [] };
      const { fields: _c, ...restWas } = was;
      expect(restNow, was.key).toEqual(restWas);
    }
    const { submissionTypes: _x, ...restAfter } = whole(after);
    const { submissionTypes: _y, ...restBefore } = whole(before);
    expect(restAfter).toEqual(restBefore);
    const [logged] = await t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "conference.work_metadata_added"));
    expect(logged).toMatchObject({ actorKind: "system", conferenceId: after?.id });
    expect(logged?.details).toEqual({
      by: "an-operator",
      formats: [
        { format: "performance", fields: 23, restored: 0, roles: true },
        { format: "exhibition", fields: 23, restored: 0, roles: true },
      ],
    });

    expect(await cli(["add-work-metadata", K])).toBe(0);
    expect(out).toEqual([
      `${K}: exhibition and performance have every question about the work and their roles already; nothing was changed`,
    ]);
    expect((await t.db.select().from(conferences).where(eq(conferences.slug, K)))[0]).toEqual(
      after,
    );
    expect(
      await t.db
        .select()
        .from(auditLog)
        .where(
          and(
            eq(auditLog.action, "conference.work_metadata_added"),
            eq(auditLog.conferenceId, after?.id ?? ""),
          ),
        ),
    ).toHaveLength(1);
  });

  it("puts back what a settings save under a version from before dropped, when it is run again after going forward", async () => {
    const made = await saveConference(t.db, theCall("wm-back"), "cfp_open");
    expect(await cli(["add-work-metadata", "wm-back"])).toBe(0);
    const stored = async () =>
      (await t.db.select().from(conferences).where(eq(conferences.id, made.id)))[0]?.config;
    const had = await stored();
    // That version's save: the configuration whole, without what it does not know.
    const older = structuredClone(had) as unknown as {
      submissionTypes: { entityRoles?: unknown; fields: Record<string, unknown>[] }[];
    };
    for (const type of older.submissionTypes) {
      delete type.entityRoles;
      for (const f of type.fields) {
        delete f.elms;
        delete f.open;
        for (const o of (f.options as Record<string, unknown>[] | undefined) ?? []) {
          delete o.term;
          delete o.description;
        }
      }
    }
    await t.db
      .update(conferences)
      .set({ config: older as never })
      .where(eq(conferences.id, made.id));
    expect(await stored()).not.toEqual(had);
    expect(await cli(["add-work-metadata", "wm-back"]), out.join("\n")).toBe(0);
    const line = (format: string) =>
      `wm-back, ${format}: put back the archive's terms, definitions and suggestions on 23 questions that had lost them and gave it the roles for what each person did`;
    expect(out).toEqual([
      line("performance"),
      line("exhibition"),
      "Nothing else of the conference was touched. Every question added is optional.",
    ]);
    expect(await stored()).toEqual(had);
    const logged = await t.db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, "conference.work_metadata_added"),
          eq(auditLog.conferenceId, made.id),
        ),
      );
    expect(logged.map((row) => (row.details as { formats: unknown }).formats)).toEqual([
      [
        { format: "performance", fields: 23, restored: 0, roles: true },
        { format: "exhibition", fields: 23, restored: 0, roles: true },
      ],
      [
        { format: "performance", fields: 0, restored: 23, roles: true },
        { format: "exhibition", fields: 0, restored: 23, roles: true },
      ],
    ]);
  });

  it("reaches a practice copy either way: by the command on the copy, or by copying the conference again once it has them", async () => {
    const asks = async (slug: string) => {
      const [row] = await t.db.select().from(conferences).where(eq(conferences.slug, slug));
      type Types = { key: string; fields: { elms?: string }[]; entityRoles?: string[] }[];
      const types = (row?.config as { submissionTypes: Types } | undefined)?.submissionTypes ?? [];
      return Object.fromEntries(
        types
          .filter((type) => type.fields.some((f) => f.elms) || type.entityRoles)
          .map((type) => [
            type.key,
            [type.fields.filter((f) => f.elms).length, type.entityRoles?.length ?? 0],
          ]),
      );
    };
    const BOTH = { performance: [23, 18], exhibition: [23, 18] };
    const real = await saveConference(t.db, theCall("wm-real"), "cfp_open");
    await grantRole(t.db, { conferenceId: real.id, personId: ids.chair, role: "chair" });
    expect(await cli(["copy-conference", "wm-real", "wm-real-practice"]), out.join("\n")).toBe(0);
    // On the copy alone, to try them there first: a practice conference is a conference.
    expect(await cli(["add-work-metadata", "wm-real-practice"]), out.join("\n")).toBe(0);
    expect(await asks("wm-real-practice")).toEqual(BOTH);
    expect(await asks("wm-real")).toEqual({});
    // Then on the real one. Copied again, the copy is as the real one is: nothing to change.
    expect(await cli(["add-work-metadata", "wm-real"])).toBe(0);
    expect(await asks("wm-real")).toEqual(BOTH);
    expect(await cli(["copy-conference", "wm-real", "wm-real-practice"]), out.join("\n")).toBe(0);
    expect(out[0]).toBe("wm-real-practice is up to date with wm-real; nothing was changed");
    expect(await asks("wm-real-practice")).toEqual(BOTH);
    // The other way: the real one has them, and a copy made of it has them from the start.
    expect(await cli(["copy-conference", "wm-real", "wm-try-it"]), out.join("\n")).toBe(0);
    expect(await asks("wm-try-it")).toEqual(BOTH);
  });
});

describe("the answers about a work", () => {
  it("are terms chosen from the archive's lists and terms typed, kept as typed; too many terms, or one too long, is said at its question", async () => {
    const id = await proposal(cookies.owner, "exhibition", "A work with answers", {
      work_genres: ["poetry", "installation"],
      work_computer_languages: "javascript; My Own Engine",
      work_publication_year: 2026,
    });
    const saved = await read(cookies.owner, id);
    expect(saved.fields).toMatchObject({
      work_genres: ["poetry", "installation"],
      work_computer_languages: "javascript; My Own Engine",
      work_publication_year: 2026,
    });
    const check = async (fields: Record<string, unknown>) => {
      const now = await read(cookies.owner, id);
      const patched = await api(cookies.owner, "PATCH", `/api/submissions/${id}`, {
        version: now.version,
        fields: { ...now.fields, ...fields },
      });
      expect(patched.status, JSON.stringify(patched.json)).toBe(200);
      const found = await api(cookies.owner, "GET", `/api/submissions/${id}/check`);
      return (found.json.issues as { path: string; code: string }[])
        .filter((i) => i.path.startsWith("fields.work_"))
        .map((i) => `${i.path}: ${i.code}`);
    };
    expect(await check({})).toEqual([]);
    expect(
      await check({ work_software: Array.from({ length: 41 }, (_, i) => `tool ${i}`).join("; ") }),
    ).toEqual(["fields.work_software: too_many_terms"]);
    expect(await check({ work_software: "x".repeat(121) })).toEqual([
      "fields.work_software: term_too_long",
    ]);
    expect(await check({ work_software: "Web Browser", work_genres: ["no_such_genre"] })).toEqual([
      "fields.work_genres: unknown_option",
    ]);
  });
});

describe("what is said of each person who made a work", () => {
  let id: string;
  beforeAll(async () => {
    id = await proposal(cookies.owner, "exhibition", "A work of two people");
    const now = await read(cookies.owner, id);
    const invited = await api(cookies.owner, "POST", `/api/submissions/${id}/contributors`, {
      version: now.version,
      email: address("co"),
      role: "coauthor",
      lang: "en",
      name: "Someone Invited",
    });
    expect(invited.status, JSON.stringify(invited.json)).toBe(201);
  });

  it("is saved by whoever may save the person's entry, by a save of its own, and given to the proposal's people and its chairs", async () => {
    const mine = await saveEntity(cookies.owner, id, ids.owner, {
      type: "person",
      country: "CO",
      creditedAs: "La Autora",
      relators: ["aut", "prg"],
      primary: true,
    });
    expect(mine.status, JSON.stringify(mine.json)).toBe(200);
    const whole = {
      type: "person",
      country: "CO",
      creditedAs: "La Autora",
      relators: ["aut", "prg"],
      primary: true,
    };
    expect(person(mine.json, ids.owner)?.entity).toEqual(whole);
    // Someone of whom nothing is said has none, and the entry's own four values are as they were.
    expect(person(mine.json, ids.co)).toBeDefined();
    expect(Object.keys(person(mine.json, ids.co) ?? {})).not.toContain("entity");
    expect(person(mine.json, ids.owner)?.displayName).toBe("Someone owner");
    // The owner keeps every entry: the invited person's too.
    const theirs = await saveEntity(cookies.owner, id, ids.co, {
      type: "group",
      relators: ["cmp"],
    });
    expect(theirs.status, JSON.stringify(theirs.json)).toBe(200);
    expect(person(theirs.json, ids.co)?.entity).toMatchObject({ type: "group", relators: ["cmp"] });
    // Once it is sent in, a chair is given it; someone who is not on the proposal is given
    // no proposal.
    await status(id, "submitted");
    expect(person(await read(cookies.chair, id), ids.owner)?.entity).toEqual(whole);
    expect((await api(cookies.stranger, "GET", `/api/submissions/${id}`)).status).toBe(404);
    // On record: whose, and which values, never a word of them.
    const logged = await t.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "contributor.entity_saved"), eq(auditLog.targetId, id)));
    expect(logged.map((row) => row.details)).toEqual([
      { personId: ids.owner, changed: ["country", "creditedAs", "primary", "relators", "type"] },
      { personId: ids.co, changed: ["relators", "type"] },
    ]);
    expect(JSON.stringify(logged)).not.toContain("La Autora");
  });

  it("is refused to whoever may not save the entry, for a role that is no relator, and where it was made on values someone has changed since", async () => {
    // Invited and not confirmed: they may not save anything yet. A stranger: no such proposal.
    const now = await read(cookies.owner, id);
    const body = {
      version: now.version,
      base: 0,
      type: null,
      country: null,
      creditedAs: null,
      relators: [],
      primary: false,
    };
    const at = (who: string) => `/api/submissions/${id}/contributors/${who}/entity`;
    expect((await api(cookies.co, "PUT", at(ids.co), body)).status).toBeGreaterThanOrEqual(403);
    expect((await api(cookies.stranger, "PUT", at(ids.owner), body)).status).toBe(404);
    expect((await api(null, "PUT", at(ids.owner), body)).status).toBe(401);
    // A chair reads a proposal and does not write it.
    expect((await api(cookies.chair, "PUT", at(ids.owner), body)).status).toBe(403);
    for (const bad of [{ relators: ["author"] }, { country: "Colombia" }, { type: "band" }]) {
      expect(
        (await saveEntity(cookies.owner, id, ids.owner, bad)).status,
        JSON.stringify(bad),
      ).toBe(400);
    }
    // Typed on what was said before someone changed it: refused, and nothing is replaced.
    const stale = await api(cookies.owner, "PUT", at(ids.owner), {
      ...body,
      base: entityRevision(null),
      creditedAs: "Typed on an older page",
    });
    expect(stale).toMatchObject({ status: 409, json: { error: "entity_stale" } });
    expect(person(await read(cookies.owner, id), ids.owner)?.entity).toMatchObject({
      creditedAs: "La Autora",
    });
  });

  it("has one lead at most: saving another person as it takes it from whoever was", async () => {
    const other = await saveEntity(cookies.owner, id, ids.co, {
      type: "group",
      relators: ["cmp"],
      primary: true,
    });
    expect(other.status, JSON.stringify(other.json)).toBe(200);
    expect(person(other.json, ids.co)?.entity).toMatchObject({ primary: true });
    expect(person(other.json, ids.owner)?.entity).toMatchObject({
      primary: false,
      creditedAs: "La Autora",
    });
    const rows = await t.db
      .select()
      .from(contributionEntries)
      .where(eq(contributionEntries.submissionId, id));
    expect(rows.filter((row) => row.workPrimary).map((row) => row.personId)).toEqual([ids.co]);
  });

  it("leaves the entry's own save as it was: its four values, on their own revision", async () => {
    // (A draft again: a save of an entry holds a proposal that was sent to the call's rules,
    // which this small one does not meet.)
    await status(id, "draft");
    const now = await read(cookies.owner, id);
    const me = person(now, ids.owner) as Shown & {
      affiliation: string | null;
      bio: string | null;
      link: string | null;
    };
    const saved = await api(
      cookies.owner,
      "PUT",
      `/api/submissions/${id}/contributors/${ids.owner}/entry`,
      {
        version: now.version,
        base: entryRevision({
          name: me.displayName,
          affiliation: me.affiliation,
          bio: me.bio,
          link: me.link,
        }),
        name: "Someone owner",
        affiliation: "A house of her own",
        bio: null,
        link: null,
      },
    );
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    // What is said of her as an entity is as it was.
    expect(person(saved.json, ids.owner)?.entity).toMatchObject({
      creditedAs: "La Autora",
      relators: ["aut", "prg"],
    });
  });

  it("is left as it is by a version of the app from before, which writes an entry by the columns it knows", async () => {
    // That version's save of an entry, by its own statement: the columns the table had then.
    const savedThen = (who: string, name: string) =>
      t.db.execute(sql`
        insert into contribution_entries
          (submission_id, person_id, name, affiliation, bio, link, saved_at, saved_by_person_id)
        values (${id}, ${who}, ${name}, null, null, null, now(), ${ids.owner})
        on conflict (submission_id, person_id) do update set
          name = excluded.name, affiliation = excluded.affiliation, bio = excluded.bio,
          link = excluded.link, saved_at = excluded.saved_at,
          saved_by_person_id = excluded.saved_by_person_id
      `);
    await savedThen(ids.owner, "Saved by the version from before");
    const after = await read(cookies.owner, id);
    expect(person(after, ids.owner)).toMatchObject({
      displayName: "Saved by the version from before",
      entity: { type: "person", country: "CO", creditedAs: "La Autora", relators: ["aut", "prg"] },
    });
    // An entry that version makes anew says nothing of an entity, and is one this version reads.
    await t.db
      .delete(contributionEntries)
      .where(
        and(eq(contributionEntries.submissionId, id), eq(contributionEntries.personId, ids.co)),
      );
    await savedThen(ids.co, "Made by the version from before");
    const [row] = await t.db
      .select()
      .from(contributionEntries)
      .where(
        and(eq(contributionEntries.submissionId, id), eq(contributionEntries.personId, ids.co)),
      );
    expect(row).toMatchObject({
      entityType: null,
      countryOfOrigin: null,
      creditedAs: null,
      relators: [],
      workPrimary: false,
    });
    const then = person(await read(cookies.owner, id), ids.co);
    expect(then?.displayName).toBe("Made by the version from before");
    expect(Object.keys(then ?? {})).not.toContain("entity");
  });

  it("is asked only where the format lists roles", async () => {
    const talk = await proposal(cookies.owner, "talk", "A talk, not a work");
    const refused = await saveEntity(cookies.owner, talk, ids.owner, { type: "person" });
    expect(refused).toMatchObject({ status: 422, json: { error: "entity_not_asked" } });
  });
});

describe("the works, for the archive", () => {
  let sent: string;
  let accepted: string;
  let draft: string;
  let chairs: string;
  const works = (cookie: string | null, query = "") =>
    api(cookie, "GET", `/api/conferences/${K}/works${query}`);

  beforeAll(async () => {
    // What the tests above left is no work for these: every proposal so far is a draft.
    await t.db.update(submissions).set({ status: "draft" });
    sent = await proposal(cookies.owner, "exhibition", "A work that was sent", {
      work_genres: ["poetry", "installation"],
      work_digital_qualities: ["t_2d", "generative"],
      work_computer_languages: "javascript; My Own Engine; python",
      work_sensory: "Sight; wonder",
      work_publication_status: "published",
      work_publication_year: 2026,
      work_rights: "CC BY 4.0",
    });
    await saveEntity(cookies.owner, sent, ids.owner, {
      type: "group",
      country: "CO",
      creditedAs: "Colectivo Inventado",
      relators: ["aut", "prg"],
      primary: true,
    });
    accepted = await proposal(cookies.co, "performance", "A performance that was accepted", {
      work_sensory: "Wonder; Sound",
      work_computer_languages: "JAVASCRIPT",
    });
    draft = await proposal(cookies.owner, "exhibition", "A draft nobody exports", {
      work_sensory: "Never Exported",
    });
    // A chair's own proposal: not in that chair's export, as in every export.
    chairs = await proposal(cookies.chairAuthor, "exhibition", "A chair's own work", {
      work_sensory: "A Chair's Own Term",
    });
    await status(sent, "submitted");
    await status(accepted, "accepted");
    await status(chairs, "submitted");
    expect(draft).toBeTruthy();
  });

  it("are for the conference's chairs in person: nobody else is given them, and an agent is not", async () => {
    for (const path of ["", "/export", "/export?format=csv"]) {
      expect((await works(null, path)).status, path).toBe(403);
      expect((await works(cookies.stranger, path)).status, path).toBe(403);
      expect((await works(cookies.owner, path)).status, path).toBe(403);
      expect((await works(cookies.track, path)).status, path).toBe(403);
    }
    const token = await createApiToken(t.db, {
      personId: ids.chair,
      conferenceId:
        (await t.db.select().from(conferences).where(eq(conferences.slug, K)))[0]?.id ?? "",
      tier: "M",
      name: "an agent",
    });
    const asAgent = await call(t.public, "GET", `/api/conferences/${K}/works/export`, {
      token: token.token,
    });
    expect(asAgent.status).toBe(403);
    expect((await works(cookies.chair, "/export?format=xml")).status).toBe(400);
  });

  it("say how many there are, and which typed terms are in no list, with how many works have each, without regard to case", async () => {
    const page = await works(cookies.chair);
    expect(page.status).toBe(200);
    expect(page.json).toEqual({
      view: "works",
      formats: ["performance", "exhibition"],
      // The draft is no work yet; the other chair's own is hers to see, not theirs to hide.
      works: { all: 3, accepted: 1 },
      reconcile: [
        { elms: "Computer Languages", terms: [{ term: "My Own Engine", works: 1 }] },
        {
          elms: "Sensory Modalities",
          terms: [
            // Typed "wonder" on one work and "Wonder" on another: one term, of two works.
            { term: "wonder", works: 2 },
            { term: "A Chair's Own Term", works: 1 },
          ],
        },
      ],
    });
    // The chair who is its author is not given her own.
    const hers = await works(cookies.chairAuthor);
    expect(hers.json.works).toEqual({ all: 2, accepted: 1 });
    expect(JSON.stringify(hers.json)).not.toContain("A Chair's Own Term");
  });

  it("are exported as JSON under ELMS's own names, each term with where it is from, and each person as an entity with its roles", async () => {
    const exported = await works(cookies.chairAuthor, "/export?format=json&which=all");
    expect(exported.status).toBe(200);
    expect(exported.headers.get("content-disposition")).toBe(
      `attachment; filename="${K}-works-all.json"`,
    );
    expect(exported.headers.get("cache-control")).toBe("no-store");
    expect(exported.json.works.map((w: { Title: string }) => w.Title).sort()).toEqual([
      "A performance that was accepted",
      "A work that was sent",
    ]);
    const work = exported.json.works.find((w: { Proposal: string }) => w.Proposal === sent);
    expect(work).toMatchObject({
      Proposal: sent,
      Format: "exhibition",
      Status: "submitted",
      Title: "A work that was sent",
      "Work Description": "A work made for this test.",
    });
    expect(work.version).toMatchObject({
      "Original Publication Status": [{ term: "Published", source: "seed" }],
      "Original Publication Year": [{ term: "2026", source: "own" }],
      "Digital Quality(ies)": [
        { term: "2D", source: "elms" },
        { term: "Generative", source: "elms" },
      ],
      "Genre(s)": [
        { term: "Poetry", source: "next" },
        { term: "Installation", source: "elms" },
      ],
      "Computer Languages": [
        { term: "JavaScript", source: "next" },
        { term: "My Own Engine", source: "own" },
        { term: "Python", source: "seed" },
      ],
      "Sensory Modalities": [
        { term: "Sight", source: "next" },
        { term: "wonder", source: "own" },
      ],
      "Rights Notice": [{ term: "CC BY 4.0", source: "own" }],
      "Authoring Platforms": [],
    });
    expect(Object.keys(work.version)).toHaveLength(23);
    expect(work.entities).toEqual([
      {
        "Entity Name": "Someone owner",
        "Entity Type": "Group",
        "Entity Country of Origin": "Colombia",
        "Role Pseudonym": "Colectivo Inventado",
        "Primary Role": true,
        roles: [
          { Role: "Author", "Role Abbreviation": "aut" },
          { Role: "Programmer", "Role Abbreviation": "prg" },
        ],
      },
    ]);
    // The accepted ones alone, when asked.
    const few = await works(cookies.chair, "/export?which=accepted");
    expect(few.json.works.map((w: { Title: string }) => w.Title)).toEqual([
      "A performance that was accepted",
    ]);
    // On record: what was asked for and how many works, never a word of any.
    const logged = await t.db.select().from(auditLog).where(eq(auditLog.action, "works.exported"));
    expect(logged.map((row) => row.details)).toEqual([
      { format: "json", which: "all", works: 2 },
      { format: "json", which: "accepted", works: 1 },
    ]);
    expect(JSON.stringify(logged)).not.toContain("A work that was sent");
  });

  it("are exported as CSV, one row for each role of each entity, with a second column for the terms that are in no list", async () => {
    const exported = await t.public.request(
      `/api/conferences/${K}/works/export?format=csv&which=all`,
      {
        headers: { cookie: cookies.chairAuthor },
      },
    );
    expect(exported.status).toBe(200);
    expect(exported.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    /** A CSV as rows of cells: every cell quoted or not, a quote in a cell doubled. */
    const parse = (text: string): string[][] => {
      const rows: string[][] = [[]];
      let cell = "";
      let quoted = false;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
          if (ch === '"' && text[i + 1] === '"') {
            cell += '"';
            i += 1;
          } else if (ch === '"') quoted = false;
          else cell += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ",") {
          rows.at(-1)?.push(cell);
          cell = "";
        } else if (ch === "\n") {
          rows.at(-1)?.push(cell);
          cell = "";
          rows.push([]);
        } else if (ch !== "\r") cell += ch;
      }
      if (cell !== "" || (rows.at(-1)?.length ?? 0) > 0) rows.at(-1)?.push(cell);
      return rows.filter((row) => row.length > 0);
    };
    const [header = [], ...lines] = parse(await exported.text());
    expect(header.slice(0, 7)).toEqual([
      "Proposal",
      "Format",
      "Status",
      "Title",
      "Work Description",
      "Original Publication Status",
      "Original Publication Year",
    ]);
    expect(header.slice(-7)).toEqual([
      "Entity Name",
      "Entity Type",
      "Entity Country of Origin",
      "Role",
      "Role Abbreviation",
      "Primary Role",
      "Role Pseudonym",
    ]);
    expect(header).toContain("Computer Languages (artist's own terms)");
    expect(header).not.toContain("Genre(s) (artist's own terms)");
    // Two roles of one entity of one work: two rows; a work whose one person has none: one.
    const of = (title: string) => lines.filter((line) => line.includes(title));
    const rows = of("A work that was sent");
    expect(rows).toHaveLength(2);
    const cells = (line: string[] | undefined) =>
      Object.fromEntries((line ?? []).map((cell, i) => [header[i], cell]));
    expect(cells(rows[0])).toMatchObject({
      "Genre(s)": "Poetry; Installation",
      "Computer Languages": "JavaScript; My Own Engine; Python",
      "Computer Languages (artist's own terms)": "My Own Engine",
      "Entity Name": "Someone owner",
      "Entity Type": "Group",
      "Entity Country of Origin": "Colombia",
      Role: "Author",
      "Role Abbreviation": "aut",
      "Primary Role": "yes",
      "Role Pseudonym": "Colectivo Inventado",
    });
    expect(cells(rows[1])).toMatchObject({ Role: "Programmer", "Role Abbreviation": "prg" });
    expect(of("A performance that was accepted")).toHaveLength(1);
    expect(of("A draft nobody exports")).toHaveLength(0);
    expect(of("A chair's own work")).toHaveLength(0);
  });
});
