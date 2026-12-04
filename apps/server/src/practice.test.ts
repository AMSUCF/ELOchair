import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ConferenceConfigInput,
  PRACTICE_WORDS,
  conferences as seeded,
} from "@elochair/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCli } from "./cli";
import {
  auditLog,
  conferenceLooks,
  conferenceRoles,
  conferences,
  outbox,
  pageImages,
  conferencePages as pageTable,
  people,
  submissions,
} from "./db/schema";
import { fixtureCall } from "./fixtures";
import type { MemoryTransport } from "./mail";
import { Budget, RateLimiter } from "./ratelimit";
import { getConference, grantRole, saveConference } from "./repo";
import { openFileStore } from "./services/fileStore";
import { runNotifications } from "./services/notifications";
import { copyConference } from "./services/practice";
import { plainPicture } from "./test-images";
import { call, makeTestApp, ORIGIN, personId, signIn, type TestApp } from "./testkit";

/*
 * A practice conference (spec 07): a hidden copy of a conference, made and brought up to date
 * by the `copy-conference` command, that says on every screen and in every email that it is
 * not the real one. The made-up call is the real conference here; nothing reads what a real
 * conference's organizers decided.
 */

const NOW = new Date("2027-02-01T12:00:00Z");
const HOUR = 60 * 60 * 1000;
const REAL = "prac-real";
const COPY = "prac-real-practice";
const AGREEMENTS = fixtureCall.agreements?.map((a) => ({ key: a.key, version: a.version })) ?? [];
const POOL = fixtureCall.reviewPools[0]?.key ?? "";
const words = (n: number) => Array.from({ length: n }, () => "verse").join(" ");
const SHELL = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="description" content="Submissions and peer review." />
    <title>ELOchair</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

const theCall = (
  slug: string,
  more: Partial<ConferenceConfigInput> = {},
): ConferenceConfigInput => ({
  ...structuredClone(fixtureCall),
  slug,
  aliases: [],
  ...more,
});

function openLimits(app: TestApp) {
  const window = 15 * 60 * 1000;
  app.deps.limits.writesPerPerson = new RateLimiter(100_000, window);
  app.deps.limits.uploadsPerPerson = new RateLimiter(100_000, window);
  app.deps.limits.uploadBytesPerPerson = new Budget(Number.MAX_SAFE_INTEGER, window);
  app.deps.limits.storedBytesPerPerson = new Budget(Number.MAX_SAFE_INTEGER, window);
  app.deps.limits.linkPerIp = new RateLimiter(100_000, window);
  app.deps.limits.linkPerEmail = new RateLimiter(100_000, window);
  app.deps.limits.invitationLinksPerIp = new RateLimiter(100_000, window);
}

/** ELO 2027's own configuration, which the repository holds: a conference that is dressed. */
const conferences27 = (): ConferenceConfigInput => structuredClone(seeded.elo2027);

type World = Awaited<ReturnType<typeof world>>;

/** An app with a files directory, and the helpers every test here drives it with. */
async function world(prefix: string) {
  const dist = mkdtempSync(join(tmpdir(), "elochair-practice-web-"));
  mkdirSync(join(dist, "assets"));
  writeFileSync(join(dist, "index.html"), SHELL);
  const t = await makeTestApp({ WEB_DIST: dist });
  const files = mkdtempSync(join(tmpdir(), "elochair-practice-files-"));
  t.deps.files = openFileStore(files, { minFreeMegabytes: 0 }).store;
  openLimits(t);
  t.setNow(NOW);
  const address = (who: string) => `${prefix}-${who}@example.org`;
  const out: string[] = [];
  const cli = (args: string[], env: { FILES_DIR?: string } = { FILES_DIR: files }) => {
    out.length = 0;
    return runCli(args, {
      db: t.db,
      env: { NODE_ENV: "test", ...env },
      migrate: async () => {},
      user: "an-operator",
      now: () => NOW,
      out: { log: (x: string) => out.push(x), error: (x: string) => out.push(x), table: () => {} },
    });
  };
  const api = (cookie: string | null, method: string, path: string, body?: unknown) =>
    call(t.public, method, path, { ...(cookie ? { cookie } : {}), body });
  const row = async (slug: string) =>
    (await t.db.select().from(conferences).where(eq(conferences.slug, slug)))[0];
  /** A conference's stored configuration, as the few things these tests read of it. */
  const configOf = async (slug: string) => {
    const k = await row(slug);
    if (!k) throw new Error(`no conference ${slug}`);
    return k.config as Record<string, unknown> & {
      host: string;
      aliases: string[];
      title: unknown;
    };
  };
  /** Everyone who sends a proposal has said what they are called. */
  const named = async (cookie: string) => {
    const saved = await api(cookie, "PUT", "/api/me/profile", {
      displayName: "Someone Named",
      affiliation: null,
      country: null,
      languages: [],
      pronouns: null,
      orcid: null,
      bios: {},
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  };
  const pageRow = async (slug: string) => {
    const k = await row(slug);
    return (
      await t.db
        .select()
        .from(pageTable)
        .where(eq(pageTable.conferenceId, k?.id ?? ""))
    )[0];
  };
  const lookRow = async (slug: string) => {
    const k = await row(slug);
    return (
      await t.db
        .select()
        .from(conferenceLooks)
        .where(eq(conferenceLooks.conferenceId, k?.id ?? ""))
    )[0];
  };
  const picturesOf = async (slug: string) => {
    const k = await row(slug);
    return t.db
      .select()
      .from(pageImages)
      .where(eq(pageImages.conferenceId, k?.id ?? ""))
      .orderBy(pageImages.seq);
  };
  async function upload(cookie: string, slug: string, colour: string, description: string) {
    const res = await t.public.request(
      new Request(`http://local/api/conferences/${slug}/page/images`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          cookie,
          "content-type": "application/octet-stream",
          "x-file-description": encodeURIComponent(description),
        },
        body: (await plainPicture("png", { width: 40, height: 24 }, colour)) as never,
      }),
    );
    const json = (await res.json()) as { id: string };
    expect(res.status, JSON.stringify(json)).toBe(201);
    return json.id;
  }
  const pageWith = (words: string, picture?: string) => ({
    sections: [
      { kind: "hero", anchor: "top", buttons: [{ to: "start" }] },
      {
        kind: "text",
        anchor: "call",
        heading: { en: "The call" },
        body: { en: [{ type: "p", runs: [{ text: words }] }] },
      },
      ...(picture
        ? [{ kind: "picture", anchor: "venue", image: { id: picture, alt: { en: "A place" } } }]
        : []),
      { kind: "formats", anchor: "submit" },
    ],
  });
  async function savePage(cookie: string, slug: string, page: unknown, publish = true) {
    const at = `/api/conferences/${slug}/page`;
    const draft = await api(cookie, "GET", `${at}/draft`);
    const saved = await api(cookie, "PUT", `${at}/draft`, { version: draft.json.version, page });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    if (!publish) return;
    const published = await api(cookie, "POST", `${at}/publish`, { version: saved.json.version });
    expect(published.status, JSON.stringify(published.json)).toBe(200);
  }
  async function saveLook(cookie: string, slug: string, look: unknown) {
    const at = `/api/conferences/${slug}/look`;
    const now = await api(cookie, "GET", at);
    const saved = await api(cookie, "PUT", at, { version: now.json.version, look });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  }
  /** A talk, started, written and sent in by whoever holds the cookie. */
  async function talk(cookie: string, slug: string, title: string, send = true): Promise<string> {
    await named(cookie);
    const made = await api(cookie, "POST", `/api/conferences/${slug}/submissions`, {
      typeKey: "talk",
      language: "en",
      participationMode: "in_person",
    });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    const filled = await api(cookie, "PATCH", `/api/submissions/${made.json.id}`, {
      version: made.json.version,
      title,
      abstract: words(260),
    });
    expect(filled.status, JSON.stringify(filled.json)).toBe(200);
    if (send) {
      const sent = await api(cookie, "POST", `/api/submissions/${made.json.id}/submit`, {
        version: filled.json.version,
        acceptedAgreements: AGREEMENTS,
      });
      expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    }
    return made.json.id as string;
  }
  const mail = async (email: string, ...kinds: string[]) =>
    (
      await t.db
        .select()
        .from(outbox)
        .where(and(eq(outbox.toEmail, email), inArray(outbox.kind, kinds)))
        .orderBy(outbox.createdAt)
    ).map((m) => ({ kind: m.kind, subject: m.subject, text: m.bodyText }));
  const audits = async (slug: string, action: string) => {
    const k = await row(slug);
    return t.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.conferenceId, k?.id ?? ""), eq(auditLog.action, action)));
  };
  const close = async () => {
    await t.close();
    rmSync(files, { recursive: true, force: true });
    rmSync(dist, { recursive: true, force: true });
  };
  return {
    t,
    files,
    address,
    out,
    cli,
    api,
    row,
    configOf,
    named,
    pageRow,
    lookRow,
    picturesOf,
    upload,
    pageWith,
    savePage,
    saveLook,
    talk,
    mail,
    audits,
    close,
  };
}

/** A real conference with two chairs, an admin, a track chair and a reviewer; a page; a look. */
async function realConference(w: World, slug = REAL) {
  const k = await saveConference(w.t.db, theCall(slug), "cfp_open");
  const who = {} as Record<
    "chair" | "admin" | "track" | "reviewer" | "stranger" | "site" | "author",
    { cookie: string; id: string; email: string }
  >;
  for (const name of [
    "chair",
    "admin",
    "track",
    "reviewer",
    "stranger",
    "site",
    "author",
  ] as const) {
    const email = w.address(name);
    who[name] = { cookie: await signIn(w.t, email), id: await personId(w.t, email), email };
  }
  await grantRole(w.t.db, { conferenceId: k.id, personId: who.chair.id, role: "chair" });
  await grantRole(w.t.db, { conferenceId: k.id, personId: who.admin.id, role: "admin" });
  await grantRole(w.t.db, { conferenceId: k.id, personId: who.track.id, role: "track_chair" });
  await grantRole(w.t.db, {
    conferenceId: k.id,
    personId: who.reviewer.id,
    role: "reviewer",
    scope: [POOL],
  });
  await w.t.db.update(people).set({ siteAdmin: true }).where(eq(people.id, who.site.id));
  return { k, who };
}

describe("making a practice conference, and bringing it up to date", () => {
  let w: World;
  let who: Awaited<ReturnType<typeof realConference>>["who"];
  let realId: string;
  let venue: string;
  let logo: string;
  const ownOf = (config: unknown) => {
    const { slug, aliases, title, ...rest } = config as Record<string, unknown>;
    return { own: { slug, aliases, title }, rest };
  };

  beforeAll(async () => {
    w = await world("pc");
    const made = await realConference(w);
    who = made.who;
    realId = made.k.id;
    // The real conference has a page with a picture, published, a draft that has moved on
    // since, a look with a logo, a short address, and a proposal that was sent to it.
    await saveConference(w.t.db, theCall(REAL, { aliases: ["thereal"] }));
    venue = await w.upload(who.chair.cookie, REAL, "#2f6f4f", "The venue, seen from the street");
    await w.savePage(who.chair.cookie, REAL, w.pageWith("PUBLISHED-WORDS", venue));
    await w.savePage(who.chair.cookie, REAL, w.pageWith("DRAFTED-WORDS", venue), false);
    logo = await w.upload(who.chair.cookie, REAL, "#7a1f5c", "The mark of a made-up meeting");
    await w.saveLook(who.chair.cookie, REAL, {
      accent: { light: "#7a1f5c", dark: "#f2b8dc" },
      fonts: "serif",
      logo,
    });
    await w.talk(who.author.cookie, REAL, "A real talk, sent to the real conference");
  }, 120_000);
  afterAll(() => w?.close());

  it("needs a source that is there and a place for its pictures, and says so", async () => {
    expect(await w.cli(["copy-conference", "no-such-conference", COPY])).toBe(1);
    expect(w.out.join("\n")).toContain('no conference "no-such-conference"');
    expect(await w.cli(["copy-conference", REAL])).toBe(1);
    expect(w.out.join("\n")).toContain("missing <to>");
    expect(await w.cli(["copy-conference", REAL, REAL])).toBe(1);
    expect(w.out.join("\n")).toContain("not a practice conference of itself");
    expect(await w.cli(["copy-conference", REAL, COPY], {})).toBe(1);
    expect(w.out.join("\n")).toContain("FILES_DIR is not set");
    // A slug the app does not take, and a short address that is taken or is a slug.
    expect(await w.cli(["copy-conference", REAL, "Not A Slug"])).toBe(1);
    expect(w.out.join("\n")).toContain("cannot have this configuration");
    expect(await w.cli(["copy-conference", REAL, COPY, "--alias", "thereal"])).toBe(1);
    expect(w.out.join("\n")).toContain('another conference has the short address "thereal"');
    expect(await w.cli(["copy-conference", REAL, "thereal"])).toBe(1);
    expect(w.out.join("\n")).toContain('"thereal" is a short address of another conference');
    expect(await w.row(COPY)).toBeUndefined();
    expect(await w.row("thereal")).toBeUndefined();
    expect(await w.t.db.select().from(conferences)).toHaveLength(1);
  });

  it("makes a practice conference with the source's configuration, phase, page, look and chairs, under a slug, a title and a short address of its own, and copies nothing anyone sent", async () => {
    const before = {
      row: await w.row(REAL),
      page: await w.pageRow(REAL),
      look: await w.lookRow(REAL),
      pictures: await w.picturesOf(REAL),
      files: readdirSync(w.files).length,
    };
    expect(await w.cli(["copy-conference", REAL, COPY, "--alias", "practice"])).toBe(0);
    expect(w.out).toEqual([
      `made ${COPY}, a practice conference of ${REAL} (phase cfp_open): its configuration, page and look (2 pictures stored, 0 already there); 2 people chair it, as at ${REAL}. No proposal, person or review was copied.`,
      "its short address: /practice",
    ]);

    const copy = await w.row(COPY);
    expect(copy?.practiceOf).toBe(realId);
    expect(copy?.phase).toBe("cfp_open");
    // The configuration: the source's, under what is the copy's own.
    const source = ownOf(before.row?.config);
    const made = ownOf(copy?.config);
    expect(made.rest).toEqual(source.rest);
    expect(made.own).toEqual({
      slug: COPY,
      aliases: ["practice"],
      title: {
        en: "Test call (practice)",
        es: "Convocatoria de prueba (práctica)",
        pt: "Chamada de teste (treino)",
      },
    });

    // The pictures: rows and files of its own, the same bytes.
    const pictures = await w.picturesOf(COPY);
    expect(pictures.map((p) => [p.description, p.sha256])).toEqual(
      before.pictures.map((p) => [p.description, p.sha256]),
    );
    for (const picture of pictures) {
      expect(before.pictures.map((p) => p.id)).not.toContain(picture.id);
      expect(before.pictures.map((p) => p.storageName)).not.toContain(picture.storageName);
      expect(await w.t.deps.files?.hashOf(picture.storageName)).toBe(picture.sha256);
      expect(await w.t.deps.files?.hashOf(picture.storageName, "small")).toBe(picture.smallSha256);
    }
    expect(readdirSync(w.files).length).toBe(before.files + 4);
    const [ownVenue, ownLogo] = pictures.map((p) => p.id);

    // The page: the draft and the published page, each with the copy's own pictures.
    const page = await w.pageRow(COPY);
    const swap = (value: unknown) =>
      JSON.parse(
        JSON.stringify(value)
          .replaceAll(venue, ownVenue ?? "")
          .replaceAll(logo, ownLogo ?? ""),
      );
    expect(page?.draft).toEqual(swap(before.page?.draft));
    expect(page?.published).toEqual(swap(before.page?.published));
    expect(JSON.stringify(page?.draft)).toContain("DRAFTED-WORDS");
    expect(JSON.stringify(page?.published)).toContain("PUBLISHED-WORDS");
    expect(JSON.stringify(page)).not.toContain(venue);
    expect(page?.previous).toBeNull();
    // Anyone reads it there, pictures and all, as they read the real one.
    const shown = await w.api(null, "GET", `/api/conferences/${COPY}/page`);
    expect(JSON.stringify(shown.json.page)).toContain("PUBLISHED-WORDS");
    const given = await w.t.public.request(`/api/conferences/${COPY}/page/images/${ownVenue}`);
    expect(given.status).toBe(200);
    // And the look, with its logo.
    expect((await w.lookRow(COPY))?.look).toEqual({
      accent: { light: "#7a1f5c", dark: "#f2b8dc" },
      fonts: "serif",
      logo: ownLogo,
    });

    // Who runs the source runs the copy, in the same role; nobody else has anything there.
    const roles = await w.t.db
      .select()
      .from(conferenceRoles)
      .where(eq(conferenceRoles.conferenceId, copy?.id ?? ""));
    expect(roles.map((r) => [r.personId, r.role]).sort()).toEqual(
      [
        [who.chair.id, "chair"],
        [who.admin.id, "admin"],
      ].sort(),
    );
    // Nothing anyone sent: the real conference's proposal is the real conference's.
    expect(
      await w.t.db
        .select()
        .from(submissions)
        .where(eq(submissions.conferenceId, copy?.id ?? "")),
    ).toEqual([]);
    expect(
      await w.t.db.select().from(submissions).where(eq(submissions.conferenceId, realId)),
    ).toHaveLength(1);

    // The source is as it was, to the letter.
    expect(await w.row(REAL)).toEqual(before.row);
    expect(await w.pageRow(REAL)).toEqual(before.page);
    expect(await w.lookRow(REAL)).toEqual(before.look);
    expect(await w.picturesOf(REAL)).toEqual(before.pictures);

    // On record, as the system, with who ran it.
    const [logged] = await w.audits(COPY, "conference.practice_created");
    expect(logged).toMatchObject({ actorKind: "system", actorPersonId: null });
    expect(logged?.details).toMatchObject({
      by: "an-operator",
      from: REAL,
      slug: COPY,
      phase: "cfp_open",
      config: true,
      page: true,
      look: true,
      roles: 2,
      pictures: 2,
      aliases: ["practice"],
    });
    expect(await w.audits(COPY, "role.granted")).toHaveLength(2);
  });

  it("run again with nothing new, says that nothing was changed, and writes nothing", async () => {
    const before = {
      row: await w.row(COPY),
      page: await w.pageRow(COPY),
      look: await w.lookRow(COPY),
      pictures: await w.picturesOf(COPY),
      files: readdirSync(w.files).length,
      audit: (await w.t.db.select().from(auditLog)).length,
    };
    for (const args of [[], ["--alias", "practice"]]) {
      expect(await w.cli(["copy-conference", REAL, COPY, ...args])).toBe(0);
      expect(w.out[0]).toBe(`${COPY} is up to date with ${REAL}; nothing was changed`);
    }
    expect(await w.row(COPY)).toEqual(before.row);
    expect(await w.pageRow(COPY)).toEqual(before.page);
    expect(await w.lookRow(COPY)).toEqual(before.look);
    expect(await w.picturesOf(COPY)).toEqual(before.pictures);
    expect(readdirSync(w.files).length).toBe(before.files);
    expect((await w.t.db.select().from(auditLog)).length).toBe(before.audit);
  });

  it("is an ordinary conference to an older version of the app: statements that do not name the column read it and write it, make real conferences, and leave it a practice conference", async () => {
    // What a version from before sends: the columns it knows, by name.
    await w.t.db.execute(
      sql`insert into conferences (slug, phase, config)
          select 'prac-made-by-an-older-version', 'draft', config from conferences where slug = ${REAL}`,
    );
    expect((await w.row("prac-made-by-an-older-version"))?.practiceOf).toBeNull();
    await w.t.db.delete(conferences).where(eq(conferences.slug, "prac-made-by-an-older-version"));
    const read = (await w.t.db.execute(
      sql`select id, slug, phase, config, created_at, updated_at, review_began_at
          from conferences where slug = ${COPY}`,
    )) as unknown as { rows?: unknown[] } | unknown[];
    expect((Array.isArray(read) ? read : (read.rows ?? [])).length).toBe(1);
    // Its settings save and its phase move write the columns they name, and no other.
    await w.t.db.execute(
      sql`update conferences set config = config, phase = phase, updated_at = now() where slug = ${COPY}`,
    );
    expect((await w.row(COPY))?.practiceOf).toBe(realId);
  });

  it("refuses a target that is a real conference, a source that is a practice conference, and a practice conference of another conference", async () => {
    const other = await saveConference(w.t.db, theCall("prac-other"), "cfp_open");
    const before = await w.row("prac-other");
    expect(await w.cli(["copy-conference", REAL, "prac-other"])).toBe(1);
    expect(w.out.join("\n")).toContain("prac-other exists and is not a practice conference");
    expect(await w.row("prac-other")).toEqual(before);
    expect((await w.row("prac-other"))?.practiceOf).toBeNull();

    expect(await w.cli(["copy-conference", COPY, "prac-copy-of-a-copy"])).toBe(1);
    expect(w.out.join("\n")).toContain(`${COPY} is a practice conference`);
    expect(await w.row("prac-copy-of-a-copy")).toBeUndefined();

    expect(await w.cli(["copy-conference", "prac-other", COPY])).toBe(1);
    expect(w.out.join("\n")).toContain(
      `${COPY} is a practice conference of another conference, not of prac-other`,
    );
    expect((await w.row(COPY))?.practiceOf).toBe(realId);
    expect(other.id).not.toBe(realId);
  });

  it("is not made or unmade from the site: a settings save and import-config change the configuration and never what kind of conference it is", async () => {
    const settings = async (slug: string) =>
      w.api(who.chair.cookie, "GET", `/api/conferences/${slug}/settings`);
    for (const [slug, kind] of [
      [REAL, null],
      [COPY, realId],
    ] as const) {
      const now = await settings(slug);
      expect(now.status).toBe(200);
      // The settings a chair is given say nothing of it, so there is nothing to send back.
      expect(JSON.stringify(now.json.config)).not.toContain("practiceOf");
      const saved = await call(w.t.public, "PUT", `/api/conferences/${slug}/config`, {
        cookie: who.chair.cookie,
        ifMatch: now.json.token,
        body: {
          ...now.json.config,
          host: `A host renamed at ${slug}`,
          // Whatever a save carries about it is dropped before anything is stored.
          practice: kind === null,
          practiceOf: kind === null ? realId : null,
          practice_of: kind === null ? realId : null,
        },
      });
      expect(saved.status, JSON.stringify(saved.json)).toBe(200);
      const stored = await w.row(slug);
      expect(stored?.practiceOf).toBe(kind);
      expect((await w.configOf(slug)).host).toBe(`A host renamed at ${slug}`);
      expect(Object.keys(await w.configOf(slug)).filter((key) => /practice/i.test(key))).toEqual(
        [],
      );

      // import-config replaces the configuration of the conference of that slug, and no more.
      const file = join(w.files, `${slug}.json`);
      writeFileSync(
        file,
        JSON.stringify({ ...(stored?.config as object), practiceOf: realId, practice: true }),
      );
      expect(await w.cli(["import-config", file])).toBe(0);
      expect((await w.row(slug))?.practiceOf).toBe(kind);
      rmSync(file);
    }
    // And the database keeps what the app relies on: the conference a practice conference
    // was copied from cannot be deleted from under it, and none is a practice of itself.
    await expect(w.t.db.delete(conferences).where(eq(conferences.id, realId))).rejects.toThrow();
    await expect(
      w.t.db.update(conferences).set({ practiceOf: realId }).where(eq(conferences.id, realId)),
    ).rejects.toThrow();
    expect((await w.row(REAL))?.practiceOf).toBeNull();
    // Put the real conference's host back, so that the two differ in what follows only by
    // what a test changes on purpose.
    const now = await settings(REAL);
    await call(w.t.public, "PUT", `/api/conferences/${REAL}/config`, {
      cookie: who.chair.cookie,
      ifMatch: now.json.token,
      body: { ...now.json.config, host: "Universidade Inventada do Norte" },
    });
  });

  it("brings its configuration, page and look up to date from the source, keeps what is its own, and touches nothing else: not its phase, not its roles, nothing anyone sent there", async () => {
    // In the practice conference, people practise: a proposal is sent, the page and the look
    // are changed, a reviewer is added, and it is moved into review.
    const practised = await w.talk(who.author.cookie, COPY, "A talk sent for practice");
    const tried = await w.upload(who.chair.cookie, COPY, "#335577", "Something tried out");
    await w.savePage(who.chair.cookie, COPY, w.pageWith("TRIED-BY-ITS-CHAIRS", tried));
    await w.saveLook(who.chair.cookie, COPY, { fonts: "grotesque" });
    const copyId = (await w.row(COPY))?.id ?? "";
    await grantRole(w.t.db, {
      conferenceId: copyId,
      personId: who.reviewer.id,
      role: "reviewer",
      scope: [POOL],
    });
    const moved = await w.api(who.chair.cookie, "PUT", `/api/conferences/${COPY}/phase`, {
      phase: "reviewing",
      from: "cfp_open",
      force: true,
      reason: "practising the review",
    });
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    // Meanwhile the real conference changes: a setting, its page, its look, and one more chair.
    const now = await w.api(who.chair.cookie, "GET", `/api/conferences/${REAL}/settings`);
    const changed = await call(w.t.public, "PUT", `/api/conferences/${REAL}/config`, {
      cookie: who.chair.cookie,
      ifMatch: now.json.token,
      body: { ...now.json.config, host: "A host the real conference chose since" },
    });
    expect(changed.status, JSON.stringify(changed.json)).toBe(200);
    await w.savePage(who.chair.cookie, REAL, w.pageWith("PUBLISHED-SINCE", venue));
    await w.saveLook(who.chair.cookie, REAL, {
      accent: { light: "#1f4f7a", dark: "#b8dcf2" },
      logo,
    });
    await grantRole(w.t.db, { conferenceId: realId, personId: who.stranger.id, role: "chair" });

    const before = { row: await w.row(COPY), page: await w.pageRow(COPY) };
    expect(await w.cli(["copy-conference", REAL, COPY])).toBe(0);
    expect(w.out[0]).toBe(
      `${COPY}: brought up to date from ${REAL}: its configuration, page, look (0 pictures stored, 2 already there). Its phase, its people and what was sent there were not touched.`,
    );
    const after = await w.row(COPY);
    // Its configuration is the source's again, under what is its own.
    expect(ownOf(after?.config).rest).toEqual(ownOf((await w.row(REAL))?.config).rest);
    expect(ownOf(after?.config).own).toEqual(ownOf(before.row?.config).own);
    expect((await w.configOf(COPY)).host).toBe("A host the real conference chose since");
    // Its phase is its own, and so is the mark that it has been in review.
    expect(after?.phase).toBe("reviewing");
    expect(after?.practiceOf).toBe(realId);
    expect(after?.reviewBeganAt).toEqual(before.row?.reviewBeganAt);
    // Its page is the source's, and what was public there is the page before.
    const page = await w.pageRow(COPY);
    expect(JSON.stringify(page?.published)).toContain("PUBLISHED-SINCE");
    expect(JSON.stringify(page?.draft)).toContain("PUBLISHED-SINCE");
    expect(page?.previous).toEqual(before.page?.published);
    expect(JSON.stringify(page?.previous)).toContain("TRIED-BY-ITS-CHAIRS");
    expect(page?.version).toBe((before.page?.version ?? 0) + 1);
    // Its look is the source's, with its own copy of the logo.
    const look = (await w.lookRow(COPY))?.look as { accent: unknown; logo: string; fonts?: string };
    expect(look.accent).toEqual({ light: "#1f4f7a", dark: "#b8dcf2" });
    expect(look.fonts).toBeUndefined();
    expect(look.logo).not.toBe(logo);
    expect((await w.picturesOf(COPY)).map((p) => p.id)).toContain(look.logo);
    // The picture its chairs tried is still its picture: it is on the page before.
    expect((await w.picturesOf(COPY)).map((p) => p.id)).toContain(tried);
    // Its roles are its own: the reviewer it was given stays, the source's new chair is not added.
    const roles = await w.t.db
      .select()
      .from(conferenceRoles)
      .where(eq(conferenceRoles.conferenceId, copyId));
    expect(roles.map((r) => [r.personId, r.role]).sort()).toEqual(
      [
        [who.chair.id, "chair"],
        [who.admin.id, "admin"],
        [who.reviewer.id, "reviewer"],
      ].sort(),
    );
    // What was sent there is there, as it was.
    const [sent] = await w.t.db.select().from(submissions).where(eq(submissions.id, practised));
    expect(sent).toMatchObject({ conferenceId: copyId, status: "submitted" });
    const [logged] = await w.audits(COPY, "conference.practice_updated");
    expect(logged?.details).toMatchObject({
      by: "an-operator",
      from: REAL,
      config: true,
      page: true,
      look: true,
      roles: 0,
    });
    // And once more: nothing is new.
    expect(await w.cli(["copy-conference", REAL, COPY])).toBe(0);
    expect(w.out[0]).toBe(`${COPY} is up to date with ${REAL}; nothing was changed`);
    expect(await w.audits(COPY, "conference.practice_updated")).toHaveLength(1);
  });

  it("says when a copy will not wear what its source wears: a copy named after its source does", async () => {
    // ELO 2027 wears a look of its own (dressedAs), and so does a copy named elo2027-practice.
    await saveConference(w.t.db, { ...conferences27(), aliases: [] }, "draft");
    expect(await w.cli(["copy-conference", "elo2027", "elo2027-practice"])).toBe(0);
    expect(w.out).toEqual([
      "made elo2027-practice, a practice conference of elo2027 (phase draft): its configuration, page and look (0 pictures stored, 0 already there); 0 people chair it, as at elo2027. No proposal, person or review was copied.",
      "it has no short address (--alias gives it one): it is reached at its own address",
    ]);
    expect(await w.cli(["copy-conference", "elo2027", "elo-try-it"])).toBe(0);
    expect(w.out.at(-1)).toBe(
      "elo-try-it does not wear what elo2027 wears: a practice copy named elo2027-practice does",
    );
    // Neither has a page or a look: the source has none, and no empty row was made for them.
    expect(await w.pageRow("elo2027-practice")).toBeUndefined();
    expect(await w.lookRow("elo2027-practice")).toBeUndefined();
  });

  it("gives it a title or a short address of its own when it is told to, and keeps them afterwards", async () => {
    expect(
      await w.cli(["copy-conference", REAL, COPY, "--title", "Try it here", "--alias", "tryit"]),
    ).toBe(0);
    expect(w.out[0]).toContain("its configuration (");
    const config = await w.configOf(COPY);
    expect(config.title).toEqual({ en: "Try it here", es: "Try it here", pt: "Try it here" });
    expect(config.aliases).toEqual(["tryit"]);
    expect(await w.cli(["copy-conference", REAL, COPY])).toBe(0);
    expect(w.out[0]).toBe(`${COPY} is up to date with ${REAL}; nothing was changed`);
    expect((await w.configOf(COPY)).aliases).toEqual(["tryit"]);
    expect(await w.cli(["copy-conference", REAL, COPY, "--alias", "practice"])).toBe(0);
    expect((await w.configOf(COPY)).aliases).toEqual(["practice"]);
  });

  it("asks the file store for room before it copies a picture, and where there is none refuses with nothing written: no conference, no row, no file", async () => {
    // The same directory, as a server that may hold nothing more would have it.
    const full = openFileStore(w.files, { minFreeMegabytes: 0, maxTotalMegabytes: 0 }).store;
    expect(await full.room()).toBe("store_full");
    const before = {
      files: readdirSync(w.files).sort(),
      conferences: (await w.t.db.select().from(conferences)).length,
      pictures: (await w.t.db.select().from(pageImages)).length,
    };
    await expect(
      copyConference(w.t.db, full, { from: REAL, to: "prac-no-room", now: NOW, by: "a-test" }),
    ).rejects.toThrow(/no room for the pictures of prac-real .*store_full.*Nothing was changed/s);
    expect(readdirSync(w.files).sort()).toEqual(before.files);
    expect(await w.row("prac-no-room")).toBeUndefined();
    expect((await w.t.db.select().from(conferences)).length).toBe(before.conferences);
    expect((await w.t.db.select().from(pageImages)).length).toBe(before.pictures);
    // What it held for them is given back: the store is asked for nothing afterwards.
    expect(full.reservedBytes()).toBe(0);
    expect(w.t.deps.files?.reservedBytes()).toBe(0);
  });

  it("leaves no file behind when it fails after its pictures were written: all of it, or nothing", async () => {
    // The look's row is written after the pictures: here the database refuses it.
    await w.t.db.execute(
      sql`create function prac_refuse() returns trigger as $$ begin raise exception 'refused for the test'; end $$ language plpgsql`,
    );
    await w.t.db.execute(
      sql`create trigger prac_refuse before insert on conference_looks for each row execute function prac_refuse()`,
    );
    const before = readdirSync(w.files).sort();
    try {
      await expect(
        copyConference(w.t.db, w.t.deps.files ?? null, {
          from: REAL,
          to: "prac-fails-late",
          now: NOW,
          by: "a-test",
        }),
      ).rejects.toThrow(/refused for the test|Failed query/);
    } finally {
      await w.t.db.execute(sql`drop trigger prac_refuse on conference_looks`);
      await w.t.db.execute(sql`drop function prac_refuse()`);
    }
    expect(await w.row("prac-fails-late")).toBeUndefined();
    // Every file that was there is there, and no other.
    expect(readdirSync(w.files).sort()).toEqual(before);
    expect(w.t.deps.files?.reservedBytes()).toBe(0);
  });

  it("gives the copy one picture for each picture of the source, each with its own words, also where two are the same file to the byte", async () => {
    const twins = await saveConference(w.t.db, theCall("prac-twins"), "cfp_open");
    await grantRole(w.t.db, { conferenceId: twins.id, personId: who.chair.id, role: "chair" });
    // The same picture added twice, as two things: on the page, and as the logo.
    const onPage = await w.upload(
      who.chair.cookie,
      "prac-twins",
      "#445566",
      "A banner over the door",
    );
    const asLogo = await w.upload(
      who.chair.cookie,
      "prac-twins",
      "#445566",
      "The mark of the meeting",
    );
    const [a, b] = await w.picturesOf("prac-twins");
    expect(a?.sha256).toBe(b?.sha256);
    await w.savePage(who.chair.cookie, "prac-twins", w.pageWith("TWINS", onPage));
    await w.saveLook(who.chair.cookie, "prac-twins", { logo: asLogo });

    expect(await w.cli(["copy-conference", "prac-twins", "prac-twins-practice"])).toBe(0);
    expect(w.out[0]).toContain("(2 pictures stored, 0 already there)");
    const copied = await w.picturesOf("prac-twins-practice");
    expect(copied.map((p) => p.description).sort()).toEqual([
      "A banner over the door",
      "The mark of the meeting",
    ]);
    // Each has a file of its own, as in the source.
    expect(new Set(copied.map((p) => p.storageName)).size).toBe(2);
    const described = new Map(copied.map((p) => [p.id, p.description]));
    const look = (await w.lookRow("prac-twins-practice"))?.look as { logo: string };
    expect(described.get(look.logo)).toBe("The mark of the meeting");
    const page = JSON.stringify((await w.pageRow("prac-twins-practice"))?.published);
    const used = copied.find((p) => page.includes(p.id));
    expect(used?.description).toBe("A banner over the door");
    expect(page).not.toContain(look.logo);
    // What everyone is told of the logo is the logo's own text alternative.
    const shown = await w.api(null, "GET", "/api/conferences/prac-twins-practice/look");
    expect(shown.json.logo).toMatchObject({
      id: look.logo,
      description: "The mark of the meeting",
    });
    // And a second run finds both there.
    expect(await w.cli(["copy-conference", "prac-twins", "prac-twins-practice"])).toBe(0);
    expect(w.out[0]).toBe("prac-twins-practice is up to date with prac-twins; nothing was changed");
    expect(await w.picturesOf("prac-twins-practice")).toHaveLength(2);
  });

  it("is held to every check a settings save is held to: where what was sent there would no longer be valid, it says what blocks it and changes nothing at all", async () => {
    // The real conference drops the format in which a proposal was sent for practice (it has
    // none of its own in it), and changes its page as well.
    const k = await getConference(w.t.db, REAL);
    if (!k) throw new Error("no conference");
    const without = structuredClone(k.config);
    const talkFormat = without.submissionTypes.find((type) => type.key === "talk");
    if (!talkFormat) throw new Error("no talk");
    // A talk now takes ten words at most: the one that was sent for practice has 260.
    talkFormat.abstract = { ...talkFormat.abstract, minWords: 1, maxWords: 10 };
    // (The real conference's own proposal is withdrawn first, or its settings would not save.)
    const [own] = await w.t.db
      .select()
      .from(submissions)
      .where(eq(submissions.conferenceId, realId));
    await w.t.db
      .update(submissions)
      .set({ status: "withdrawn" })
      .where(eq(submissions.id, own?.id ?? ""));
    await saveConference(w.t.db, without);
    await w.savePage(
      who.chair.cookie,
      REAL,
      w.pageWith("PUBLISHED-AFTER-THE-FORMATS-CHANGED", venue),
    );

    const before = {
      row: await w.row(COPY),
      page: await w.pageRow(COPY),
      look: await w.lookRow(COPY),
      audit: (await w.t.db.select().from(auditLog)).length,
    };
    expect(await w.cli(["copy-conference", REAL, COPY])).toBe(1);
    const said = w.out.join("\n");
    expect(said).toContain(`${COPY} was not brought up to date`);
    expect(said).toContain(
      "work that was sent stays valid, in a practice conference as in any other",
    );
    expect(said).toMatch(
      /1 proposal sent in prac-real-practice would get a problem it does not have now \(.*\)\./,
    );
    expect(said).toContain("Nothing was changed.");
    // Nothing at all: not the configuration, and not the page that would have fitted.
    expect(await w.row(COPY)).toEqual(before.row);
    expect(await w.pageRow(COPY)).toEqual(before.page);
    expect(await w.lookRow(COPY)).toEqual(before.look);
    expect((await w.t.db.select().from(auditLog)).length).toBe(before.audit);
    expect(JSON.stringify((await w.pageRow(COPY))?.published)).not.toContain("AFTER-THE-FORMATS");
  });
});

describe("a practice conference is hidden, marked, and never stands for the site", () => {
  let w: World;
  let who: Awaited<ReturnType<typeof realConference>>["who"];
  const list = async (cookie: string | null) =>
    (await w.api(cookie, "GET", "/api/conferences")).json as {
      conferences: { slug: string; practice?: boolean }[];
      single: string | null;
    };
  const document = async (path: string, headers: Record<string, string> = {}) => {
    const res = await w.t.public.request(path, { headers });
    return { status: res.status, headers: res.headers, html: await res.text() };
  };

  beforeAll(async () => {
    w = await world("ph");
    who = (await realConference(w)).who;
    const venue = await w.upload(who.chair.cookie, REAL, "#2f6f4f", "The venue");
    await w.savePage(who.chair.cookie, REAL, {
      ...w.pageWith("THE-REAL-CALL", venue),
      description: { en: "What the real conference says of itself." },
      preview: venue,
    });
    expect(await w.cli(["copy-conference", REAL, COPY, "--alias", "practice"])).toBe(0);
  }, 120_000);
  afterAll(() => w?.close());

  it("is in the list of conferences only for whoever holds a role in it, marked; a real conference's entry says nothing of practice", async () => {
    for (const [name, cookie] of [
      ["the public", null],
      ["someone with no role", who.stranger.cookie],
      ["the real conference's reviewer", who.reviewer.cookie],
      ["the real conference's track chair", who.track.cookie],
    ] as const) {
      const shown = await list(cookie);
      expect(
        shown.conferences.map((k) => k.slug),
        name,
      ).toEqual([REAL]);
      expect(Object.keys(shown.conferences[0] ?? {}), name).not.toContain("practice");
    }
    for (const [name, cookie] of [
      ["a chair of it", who.chair.cookie],
      ["an admin of it", who.admin.cookie],
      ["a site admin", who.site.cookie],
    ] as const) {
      const shown = await list(cookie);
      expect(
        shown.conferences.map((k) => [k.slug, k.practice]),
        name,
      ).toEqual([
        [REAL, undefined],
        [COPY, true],
      ]);
    }
  });

  it("is reached by its address by everyone, as a conference in its phase is, and says there that it is a practice conference and where the real one is", async () => {
    for (const cookie of [null, who.stranger.cookie, who.chair.cookie]) {
      const detail = await w.api(cookie, "GET", `/api/conferences/${COPY}`);
      expect(detail.status).toBe(200);
      expect(detail.json.practice).toBe(true);
      const told = await w.api(cookie, "GET", `/api/conferences/${COPY}/practice`);
      expect(told.json).toEqual({
        view: "practice",
        practice: true,
        of: { slug: REAL, title: fixtureCall.title, defaultLanguage: "en" },
      });
      const real = await w.api(cookie, "GET", `/api/conferences/${REAL}`);
      expect(Object.keys(real.json)).not.toContain("practice");
      expect((await w.api(cookie, "GET", `/api/conferences/${REAL}/practice`)).json).toEqual({
        view: "practice",
        practice: false,
      });
    }
    expect((await w.api(null, "GET", "/api/conferences/no-such/practice")).status).toBe(404);
    // Its short address leads to it, and is not a crawler's to follow.
    const short = await w.t.public.request("/practice", { headers: { "accept-language": "es" } });
    expect(short.status).toBe(302);
    expect(short.headers.get("location")).toBe(`/es/c/${COPY}`);
    expect(short.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("never stands for the site: with one real conference and its practice copy, the site is about the real one, for everyone", async () => {
    for (const cookie of [null, who.stranger.cookie, who.chair.cookie, who.site.cookie]) {
      expect((await list(cookie)).single).toBe(REAL);
    }
    // The front address is the real conference's page, with what it says to a shared link.
    const front = await document("/en/");
    expect(front.html).toContain(
      "<title>Test call: A made-up call with stable formats, for tests. – ELOchair</title>",
    );
    expect(front.html).toContain(`<link rel="canonical" href="${ORIGIN}/en/" />`);
    expect(front.html).toContain("What the real conference says of itself.");
    expect(front.html).toContain('property="og:image"');
    expect(front.html).not.toContain("noindex");
    expect(front.headers.get("x-robots-tag")).toBeNull();
    expect(front.html).not.toContain("practice");
  });

  it("tells crawlers and shared links nothing but that it is not to be indexed: at its page and at every address under it", async () => {
    for (const path of [`/en/c/${COPY}`, `/c/${COPY}`, `/es/c/${COPY}/`]) {
      const page = await document(path, { "accept-language": "pt" });
      expect(page.status, path).toBe(200);
      expect(page.headers.get("x-robots-tag"), path).toBe("noindex, nofollow");
      expect(page.html, path).toContain('<meta name="robots" content="noindex, nofollow" />');
      // Its name is its title, in the page's language, and that is all.
      const lang = path.startsWith("/en") ? "en" : path.startsWith("/es") ? "es" : "pt";
      const title = {
        en: "Test call (practice)",
        es: "Convocatoria de prueba (práctica)",
        pt: "Chamada de teste (treino)",
      }[lang];
      expect(page.html, path).toContain(`<title>${title} – ELOchair</title>`);
      expect(page.html, path).toContain(`<html lang="${lang}"`);
      for (const absent of [
        "canonical",
        "og:",
        "twitter:",
        "hreflang",
        "<noscript>",
        "THE-REAL-CALL",
        "says of itself",
      ]) {
        expect(page.html, `${path}: ${absent}`).not.toContain(absent);
      }
      // (The app's own description of itself is all the description there is.)
      expect(page.html, path).toContain('content="Submissions and peer review."');
    }
    for (const path of [`/en/c/${COPY}/submit`, `/pt/c/${COPY}/manage`, `/c/${COPY}/settings`]) {
      const page = await document(path);
      expect(page.headers.get("x-robots-tag"), path).toBe("noindex, nofollow");
      expect(page.html, path).toContain('<meta name="robots" content="noindex, nofollow" />');
      expect(page.html, path).toContain("<title>ELOchair</title>");
    }
    // The real conference's addresses say what they said.
    for (const path of [`/en/c/${REAL}/submit`, "/en/my", "/en/c/no-such-conference/submit"]) {
      const page = await document(path);
      expect(page.headers.get("x-robots-tag"), path).toBeNull();
      expect(page.html, path).not.toContain("robots");
    }
    // Its pictures are no more a crawler's than its pages; the real conference's are as they were.
    const [own] = await w.picturesOf(COPY);
    const [real] = await w.picturesOf(REAL);
    const mine = await w.t.public.request(`/api/conferences/${COPY}/page/images/${own?.id}`);
    expect(mine.status).toBe(200);
    expect(mine.headers.get("x-robots-tag")).toBe("noindex");
    const theirs = await w.t.public.request(`/api/conferences/${REAL}/page/images/${real?.id}`);
    expect(theirs.status).toBe(200);
    expect(theirs.headers.get("x-robots-tag")).toBeNull();
  });

  it("is not what 'Manage conference' opens, and is in the list of what its chairs manage, marked", async () => {
    const menu = await w.api(who.chair.cookie, "GET", "/api/me/menu");
    expect(menu.json.manages).toEqual({ count: 2, open: REAL });
    const managed = await w.api(who.chair.cookie, "GET", "/api/me/conferences");
    expect(
      managed.json.conferences.map((k: { slug: string; practice?: boolean }) => [
        k.slug,
        k.practice,
      ]),
    ).toEqual([
      [REAL, undefined],
      [COPY, true],
    ]);
    // Its figures say so to whoever reads them (a chair's agent reads the same), and the
    // real conference's say nothing of it.
    const figures = await w.api(who.chair.cookie, "GET", `/api/conferences/${COPY}/overview`);
    expect(figures.json).toMatchObject({ slug: COPY, practice: true });
    expect(
      Object.keys((await w.api(who.chair.cookie, "GET", `/api/conferences/${REAL}/overview`)).json),
    ).not.toContain("practice");
    // Someone who manages the real conference and holds nothing in the copy sees one.
    const track = await w.api(who.track.cookie, "GET", "/api/me/menu");
    expect(track.json.manages).toEqual({ count: 1, open: REAL });
    // Their roles on the account page say which is which.
    const me = await w.api(who.chair.cookie, "GET", "/api/me");
    expect(
      me.json.roles.map((r: { conference: string; practice?: boolean }) => [
        r.conference,
        r.practice,
      ]),
    ).toEqual([
      [REAL, undefined],
      [COPY, true],
    ]);
  });

  it("marks what is of it among a person's own: their proposals and invitations, their reviews, their email choices", async () => {
    const real = await w.talk(who.author.cookie, REAL, "A real talk");
    const practised = await w.talk(who.author.cookie, COPY, "A talk for practice");
    const mine = await w.api(who.author.cookie, "GET", "/api/me/submissions");
    const byId = new Map<string, { slug: string; practice?: boolean }>(
      mine.json.items.map((i: { submission: { id: string }; conference: unknown }) => [
        i.submission.id,
        i.conference,
      ]),
    );
    expect(byId.get(practised)).toMatchObject({ slug: COPY, practice: true });
    expect(byId.get(real)?.slug).toBe(REAL);
    expect(Object.keys(byId.get(real) ?? {})).not.toContain("practice");
    // The page of a proposal there is told so too, with the conference it is in.
    const of = await w.api(who.author.cookie, "GET", `/api/submissions/${practised}/conference`);
    expect(of.json).toMatchObject({ slug: COPY, practice: true });
    expect(
      Object.keys(
        (await w.api(who.author.cookie, "GET", `/api/submissions/${real}/conference`)).json,
      ),
    ).not.toContain("practice");

    // A reviewer of both: the practice conference's list and email choices are marked.
    const copyId = (await w.row(COPY))?.id ?? "";
    const realId = (await w.row(REAL))?.id ?? "";
    await grantRole(w.t.db, {
      conferenceId: copyId,
      personId: who.reviewer.id,
      role: "reviewer",
      scope: [POOL],
    });
    for (const id of [copyId, realId]) {
      await w.t.db.update(conferences).set({ phase: "reviewing" }).where(eq(conferences.id, id));
    }
    try {
      const reviews = await w.api(who.reviewer.cookie, "GET", "/api/me/reviews");
      expect(
        reviews.json.conferences.map((k: { conference: { slug: string; practice?: boolean } }) => [
          k.conference.slug,
          k.conference.practice,
        ]),
      ).toEqual([
        [REAL, undefined],
        [COPY, true],
      ]);
      const choices = await w.api(who.reviewer.cookie, "GET", "/api/me/notifications");
      expect(
        choices.json.conferences.map((k: { conference: { slug: string; practice?: boolean } }) => [
          k.conference.slug,
          k.conference.practice,
        ]),
      ).toEqual([
        [REAL, undefined],
        [COPY, true],
      ]);
    } finally {
      for (const id of [copyId, realId]) {
        await w.t.db.update(conferences).set({ phase: "cfp_open" }).where(eq(conferences.id, id));
      }
    }
  });

  it("does not give away a real conference that is still a draft, and is itself a draft's when it is one", async () => {
    const hidden = await saveConference(w.t.db, theCall("prac-draft"), "draft");
    await grantRole(w.t.db, { conferenceId: hidden.id, personId: who.chair.id, role: "chair" });
    expect(await w.cli(["copy-conference", "prac-draft", "prac-draft-practice"])).toBe(0);
    expect(w.out[0]).toContain("(phase draft)");
    // A draft does not exist for anyone but its chairs, practice or not.
    expect((await w.api(null, "GET", "/api/conferences/prac-draft-practice")).status).toBe(404);
    expect((await w.api(null, "GET", "/api/conferences/prac-draft-practice/practice")).status).toBe(
      404,
    );
    expect((await list(who.stranger.cookie)).conferences.map((k) => k.slug)).toEqual([REAL]);
    expect((await document("/en/c/prac-draft-practice")).html).not.toContain("robots");
    expect((await list(null)).single).toBe(REAL);
    // Opened to the public while the real one is still a draft, it names no real conference
    // to someone who may not see that one.
    await w.t.db
      .update(conferences)
      .set({ phase: "cfp_open" })
      .where(eq(conferences.slug, "prac-draft-practice"));
    expect(
      (await w.api(null, "GET", "/api/conferences/prac-draft-practice/practice")).json,
    ).toEqual({
      view: "practice",
      practice: true,
      of: null,
    });
    expect(
      (await w.api(who.chair.cookie, "GET", "/api/conferences/prac-draft-practice/practice")).json
        .of,
    ).toMatchObject({ slug: "prac-draft" });
    // Two practice conferences and one real one that is public: the site is still about that one.
    expect((await list(null)).single).toBe(REAL);
    expect((await list(null)).conferences.map((k) => k.slug)).toEqual([REAL]);
  });
});

describe("every email about a practice conference says so", () => {
  let w: World;
  let who: Awaited<ReturnType<typeof realConference>>["who"];
  const first = (text: string | undefined) => text?.split("\n\n")[0];
  const rest = (text: string | undefined) => text?.split("\n\n").slice(1).join("\n\n");
  const linkToken = async (email: string) => {
    await call(w.t.public, "GET", `/api/_test/outbox/latest?to=${encodeURIComponent(email)}`);
    const token = (w.t.deps.mail as MemoryTransport).sent
      .filter((m) => m.to === email)
      .map((m) => /#token=([A-Za-z0-9_-]+)/.exec(m.text)?.[1])
      .filter(Boolean)
      .at(-1);
    if (!token) throw new Error(`no link for ${email}`);
    return token;
  };

  beforeAll(async () => {
    w = await world("pm");
    who = (await realConference(w)).who;
    expect(await w.cli(["copy-conference", REAL, COPY])).toBe(0);
  }, 120_000);
  afterAll(() => w?.close());

  it("with a mark at the start of its subject and one first line in its body, and is otherwise the email any conference sends", async () => {
    // The same things done at the real conference and at its practice copy, by other people.
    const mails = {} as Record<
      string,
      Record<string, { subject: string; text: string } | undefined>
    >;
    for (const slug of [REAL, COPY]) {
      const owner = w.address(`owner-${slug}`);
      const cookie = await signIn(w.t, owner);
      await w.named(cookie);
      const made = await w.api(cookie, "POST", `/api/conferences/${slug}/submissions`, {
        typeKey: "talk",
        language: "en",
        participationMode: "in_person",
      });
      const invited = w.address(`coauthor-${slug}`);
      const invitation = await w.api(
        cookie,
        "POST",
        `/api/submissions/${made.json.id}/contributors`,
        {
          version: made.json.version,
          email: invited,
          role: "coauthor",
          lang: "en",
          name: "A Co-author",
        },
      );
      expect(invitation.status, JSON.stringify(invitation.json)).toBe(201);
      const now = await w.api(cookie, "GET", `/api/submissions/${made.json.id}`);
      const filled = await w.api(cookie, "PATCH", `/api/submissions/${made.json.id}`, {
        version: now.json.version,
        title: "The same talk",
        abstract: words(260),
      });
      expect(filled.status, JSON.stringify(filled.json)).toBe(200);
      const sent = await w.api(cookie, "POST", `/api/submissions/${made.json.id}/submit`, {
        version: filled.json.version,
        acceptedAgreements: AGREEMENTS,
      });
      expect(sent.status, JSON.stringify(sent.json)).toBe(200);
      mails[slug] = {
        invitation: (await w.mail(invited, "invitation"))[0],
        received: (await w.mail(owner, "submission_received"))[0],
      };
    }
    for (const kind of ["invitation", "received"]) {
      const real = mails[REAL]?.[kind];
      const practice = mails[COPY]?.[kind];
      expect(real?.subject, kind).toBeTruthy();
      expect(real?.subject, kind).not.toContain("[Practice]");
      expect(real?.text, kind).not.toContain(PRACTICE_WORDS.en.mail);
      expect(practice?.subject.startsWith("[Practice] "), `${kind}: ${practice?.subject}`).toBe(
        true,
      );
      expect(first(practice?.text), kind).toBe(PRACTICE_WORDS.en.mail);
      // What follows the mark is the email the real conference sends, but for the
      // conference's name, the proposal's own link and the invitation's own token.
      const same = (text: string | undefined) =>
        text
          ?.replaceAll("Test call (practice)", "Test call")
          .replace(/#token=[A-Za-z0-9_-]+/g, "#token=…")
          .replace(/\/s\/[0-9a-f-]{36}/g, "/s/…");
      expect(same(practice?.subject.slice("[Practice] ".length)), kind).toBe(same(real?.subject));
      expect(same(rest(practice?.text)), kind).toBe(same(real?.text));
    }
  });

  it("in the language of the email, before the chairs' own wording, which still applies", async () => {
    // The chairs of the practice conference reword an email: their words follow the mark.
    const k = await getConference(w.t.db, COPY);
    if (!k) throw new Error("no conference");
    await saveConference(w.t.db, {
      ...k.config,
      messages: {
        reviewer_invitation: { subject: { es: "Te invitamos a revisar en {conference}" } },
      },
    });
    const inSpanish = w.address("revisora");
    const invited = await w.api(
      who.chair.cookie,
      "POST",
      `/api/conferences/${COPY}/people/invitations`,
      {
        email: inSpanish,
        role: "reviewer",
        pools: [POOL],
        lang: "es",
      },
    );
    expect(invited.status, JSON.stringify(invited.json)).toBe(201);
    const [invitation] = await w.mail(inSpanish, "role_invitation");
    expect(invitation?.subject).toBe(
      "[Práctica] Te invitamos a revisar en Convocatoria de prueba (práctica)",
    );
    expect(first(invitation?.text)).toBe(PRACTICE_WORDS.es.mail);
    expect(rest(invitation?.text)).toContain("te invitan a revisar propuestas");

    // And the review's own notices, in Portuguese for someone who reads in Portuguese.
    const accepted = await call(w.t.public, "POST", "/api/role-invitations/answer", {
      siteLanguage: "pt",
      body: {
        token: await linkToken(inSpanish),
        answer: "accept",
        displayName: "Quem Revê",
        languages: ["pt"],
      },
    });
    expect(accepted.status, JSON.stringify(accepted.json)).toBe(200);
    const reviewer = await personId(w.t, inSpanish);
    await w.t.db
      .update(people)
      .set({ languages: ["pt"] })
      .where(eq(people.id, reviewer));
    const id = await w.talk(who.author.cookie, COPY, "A talk to be reviewed for practice");
    const moved = await w.api(who.chair.cookie, "PUT", `/api/conferences/${COPY}/phase`, {
      phase: "reviewing",
      from: "cfp_open",
      force: true,
      reason: "practising the review",
    });
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    const assigned = await w.api(
      who.chair.cookie,
      "POST",
      `/api/conferences/${COPY}/assignments/submissions/${id}/reviewers`,
      { reviewerId: reviewer, confirmedFull: true },
    );
    expect(assigned.status, JSON.stringify(assigned.json)).toBe(204);
    try {
      // The day's summary, at eight in the morning there.
      w.t.setNow(new Date(NOW.getTime() + 25 * HOUR + 1000));
      await runNotifications(w.t.deps);
      const [news] = await w.mail(inSpanish, "new_assignments");
      expect(news?.subject.startsWith("[Treino] Chamada de teste (treino): ")).toBe(true);
      expect(first(news?.text)).toBe(PRACTICE_WORDS.pt.mail);
    } finally {
      w.t.setNow(NOW);
    }
  });

  it("and the sign-in email, which is about the site and no conference, has no mark", async () => {
    const email = w.address("signs-in");
    await signIn(w.t, email);
    const [link] = await w.mail(email, "magic_link");
    expect(link?.subject).toBeTruthy();
    for (const lang of ["en", "es", "pt"] as const) {
      expect(link?.subject).not.toContain(PRACTICE_WORDS[lang].mark);
      expect(link?.text).not.toContain(PRACTICE_WORDS[lang].mail);
    }
  });
});
