import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ConferenceConfigInput,
  conferencePages,
  conferences,
  PAGE,
  type PageSeed,
} from "@elochair/schema";
import { and, eq, like, type SQL, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCli } from "./cli";
import {
  auditLog,
  conferenceLooks,
  conferences as conferenceTable,
  pageImages,
  conferencePages as pageTable,
  people,
} from "./db/schema";
import { fixtureCall } from "./fixtures";
import { PAGE_ASSETS_DIR } from "./pageAssets";
import { escapeHtml } from "./pageMeta";
import { Budget, RateLimiter } from "./ratelimit";
import {
  createApiToken,
  findOrCreatePerson,
  getConference,
  grantRole,
  saveConference,
} from "./repo";
import { type FileStore, openFileStore, smallNameOf } from "./services/fileStore";
import { checkFiles } from "./services/files";
import { loadPageSeed } from "./services/pageSeed";
import { HIDDEN, jpegWithHiddenDetails, plainPicture } from "./test-images";
import { call, makeTestApp, ORIGIN, personId, signIn, type TestApp } from "./testkit";

/*
 * A conference's own page (spec 06): the draft, publishing, the page before, the pictures,
 * who may do what by each route, what the front address says, and the command that loads the
 * page the repository holds. The made-up call is the conference; nothing here reads what a
 * real conference's configuration says, except that ELO 2027's own page loads into ELO 2027.
 */

const NOW = new Date("2027-02-01T12:00:00Z");
/** What the made-up photograph hides in words: its camera, its comment and its two by-lines. */
const MARKERS = Object.values(HIDDEN).filter(
  (v): v is Extract<typeof v, string> => typeof v === "string",
);
const HOUR = 60 * 60 * 1000;
const K = "page-call";
const HIDDEN_K = "page-hidden";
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

function theCall(slug: string, more: Partial<ConferenceConfigInput> = {}): ConferenceConfigInput {
  return { ...structuredClone(fixtureCall), slug, aliases: [], ...more };
}

let t: TestApp;
let store: FileStore;
let dir: string;
let dist: string;
let conferenceId: string;
type Who = "chair" | "second" | "admin" | "site" | "track" | "reviewer" | "stranger" | "elsewhere";
const WHO: Who[] = [
  "chair",
  "second",
  "admin",
  "site",
  "track",
  "reviewer",
  "stranger",
  "elsewhere",
];
const cookies = {} as Record<Who, string>;
const ids = {} as Record<Who, string>;
const address = (who: string) => `cp-${who}@example.org`;
let tokenM: string;
let tokenC: string;

type Asker = { cookie?: string; token?: string; internal?: boolean };
const api = (who: Asker, method: string, path: string, body?: unknown) =>
  call(who.internal ? t.internal : t.public, method, path, { ...who, body });
const pageOf = (slug: string) => `/api/conferences/${slug}/page`;

const line = (en: string, es?: string): Record<string, string> => (es ? { en, es } : { en });
const body = (words: string) => ({ en: [{ type: "p", runs: [{ text: words }] }] });
/** A small page: some words, and a picture where one is given. */
const pageWith = (words: string, picture?: string, more: Record<string, unknown> = {}) => ({
  sections: [
    { kind: "hero", anchor: "top", buttons: [{ to: "start" }] },
    { kind: "text", anchor: "call", heading: line("The call"), body: body(words) },
    ...(picture
      ? [{ kind: "picture", anchor: "venue", image: { id: picture, alt: line("A made-up place") } }]
      : []),
    { kind: "formats", anchor: "submit" },
  ],
  ...more,
});

type Draft = {
  version: number;
  draft: { sections: { kind: string; anchor: string }[] };
  published: { sections: unknown[] } | null;
  hasPrevious: boolean;
  draftIsPublished: boolean;
  images: { id: string; draft: boolean; published: boolean; previous: boolean }[];
};
const draftOf = async (slug = K, who: Asker = { cookie: cookies.chair }) =>
  (await api(who, "GET", `${pageOf(slug)}/draft`)).json as Draft;
async function save(page: unknown, who: Asker = { cookie: cookies.chair }, slug = K) {
  const { version } = await draftOf(slug);
  return api(who, "PUT", `${pageOf(slug)}/draft`, { version, page });
}
async function act(step: "publish" | "restore" | "reset", who: Asker = { cookie: cookies.chair }) {
  const { version } = await draftOf();
  return api(who, "POST", `${pageOf(K)}/${step}`, { version });
}
const shown = async (who: Asker = {}, slug = K) => api(who, "GET", pageOf(slug));

async function upload(
  who: Asker,
  bytes: Uint8Array,
  opts: {
    description?: string | null;
    slug?: string;
    contentType?: string;
    query?: string;
    /** Another app than the one most of this file drives (the one on Postgres). */
    app?: TestApp;
  } = {},
) {
  const headers: Record<string, string> = {
    origin: ORIGIN,
    "content-type": opts.contentType ?? "application/octet-stream",
  };
  if (who.cookie) headers.cookie = who.cookie;
  if (who.token) headers.authorization = `Bearer ${who.token}`;
  if (opts.description !== null) {
    headers["x-file-description"] = encodeURIComponent(opts.description ?? "A made-up picture");
  }
  const app = opts.app ?? t;
  const res = await (who.internal ? app.internal : app.public).request(
    new Request(`http://local${pageOf(opts.slug ?? K)}/images${opts.query ?? ""}`, {
      method: "POST",
      headers,
      body: bytes as never,
    }),
  );
  const text = await res.text();
  // biome-ignore lint/suspicious/noExplicitAny: tests assert on loosely typed JSON responses
  return { status: res.status, json: (text ? JSON.parse(text) : null) as any };
}
async function added(bytes?: Uint8Array): Promise<string> {
  const res = await upload(
    { cookie: cookies.chair },
    bytes ?? (await plainPicture("png", { width: 40, height: 30 }, "#2f6f4f")),
  );
  expect(res.status, JSON.stringify(res.json)).toBe(201);
  return res.json.id as string;
}
async function picture(
  who: Asker,
  id: string,
  opts: { slug?: string; query?: string; headers?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = { ...opts.headers };
  if (who.cookie) headers.cookie = who.cookie;
  if (who.token) headers.authorization = `Bearer ${who.token}`;
  const res = await (who.internal ? t.internal : t.public).request(
    `${pageOf(opts.slug ?? K)}/images/${id}${opts.query ?? ""}`,
    { headers },
  );
  return { status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()) };
}
const auditOf = async (action: string) =>
  t.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.conferenceId, conferenceId), like(auditLog.action, action)));

function openLimits() {
  const window = 15 * 60 * 1000;
  t.deps.limits.writesPerPerson = new RateLimiter(100_000, window);
  t.deps.limits.uploadsPerPerson = new RateLimiter(100_000, window);
  t.deps.limits.uploadBytesPerPerson = new Budget(Number.MAX_SAFE_INTEGER, window);
  t.deps.limits.storedBytesPerPerson = new Budget(Number.MAX_SAFE_INTEGER, window);
  t.deps.limits.linkPerIp = new RateLimiter(100_000, window);
}

beforeAll(async () => {
  dist = mkdtempSync(join(tmpdir(), "elochair-page-web-"));
  mkdirSync(join(dist, "assets"));
  writeFileSync(join(dist, "index.html"), SHELL);
  t = await makeTestApp({ WEB_DIST: dist });
  dir = mkdtempSync(join(tmpdir(), "elochair-page-files-"));
  store = openFileStore(dir, { minFreeMegabytes: 0 }).store;
  t.deps.files = store;
  openLimits();
  t.setNow(NOW);
  conferenceId = (await saveConference(t.db, theCall(K), "cfp_open")).id;
  const hidden = await saveConference(t.db, theCall(HIDDEN_K), "draft");
  const other = await saveConference(t.db, theCall("page-other"), "cfp_open");
  for (const who of WHO) {
    cookies[who] = await signIn(t, address(who));
    ids[who] = await personId(t, address(who));
  }
  for (const k of [conferenceId, hidden.id]) {
    await grantRole(t.db, { conferenceId: k, personId: ids.chair, role: "chair" });
    await grantRole(t.db, { conferenceId: k, personId: ids.second, role: "chair" });
    await grantRole(t.db, { conferenceId: k, personId: ids.admin, role: "admin" });
    await grantRole(t.db, { conferenceId: k, personId: ids.track, role: "track_chair" });
    await grantRole(t.db, {
      conferenceId: k,
      personId: ids.reviewer,
      role: "reviewer",
      scope: ["scientific"],
    });
  }
  await grantRole(t.db, { conferenceId: other.id, personId: ids.elsewhere, role: "chair" });
  const { people } = await import("./db/schema");
  await t.db.update(people).set({ siteAdmin: true }).where(eq(people.id, ids.site));
  // Sessions hold who a person was when they signed in: sign in again as who they are now.
  for (const who of WHO) cookies[who] = await signIn(t, address(who));
  tokenM = (await createApiToken(t.db, { personId: ids.chair, conferenceId, tier: "M", name: "m" }))
    .token;
  tokenC = (await createApiToken(t.db, { personId: ids.chair, conferenceId, tier: "C", name: "c" }))
    .token;
});
afterAll(async () => {
  await t.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(dist, { recursive: true, force: true });
});

describe("a conference without a page of its own", () => {
  it("says so to everyone, and gives its chairs an empty draft to begin from", async () => {
    for (const who of [{}, { cookie: cookies.stranger }, { token: tokenM }]) {
      const res = await shown(who);
      expect(res.status).toBe(200);
      expect(res.json).toEqual({ page: null, pictures: {} });
    }
    const draft = await draftOf();
    expect(draft).toMatchObject({
      version: 1,
      draft: { sections: [] },
      published: null,
      hasPrevious: false,
      draftIsPublished: false,
      images: [],
    });
    // Nothing was written by looking.
    expect(await t.db.select().from(pageTable)).toEqual([]);
  });
});

describe("who may read and change a conference's page, route by route", () => {
  it("lets its chairs, its admins and the site admins read the draft, in person, and nobody else", async () => {
    for (const who of ["chair", "second", "admin", "site"] as const) {
      expect((await api({ cookie: cookies[who] }, "GET", `${pageOf(K)}/draft`)).status, who).toBe(
        200,
      );
    }
    const refused: [string, Asker, number][] = [
      ["the public", {}, 403],
      ["a stranger", { cookie: cookies.stranger }, 403],
      ["a reviewer", { cookie: cookies.reviewer }, 403],
      ["a track chair", { cookie: cookies.track }, 403],
      ["a chair of another conference", { cookie: cookies.elsewhere }, 403],
      ["the chair's agent of tier M", { token: tokenM }, 403],
      ["the chair's agent of tier C", { token: tokenC, internal: true }, 403],
    ];
    for (const [name, who, status] of refused) {
      const res = await api(who, "GET", `${pageOf(K)}/draft`);
      expect(res.status, name).toBe(status);
      expect(JSON.stringify(res.json), name).not.toContain("sections");
    }
  });

  it("refuses every change from everyone but a chair in person, and changes nothing", async () => {
    const refused: [string, Asker][] = [
      ["the public", {}],
      ["a stranger", { cookie: cookies.stranger }],
      ["a reviewer", { cookie: cookies.reviewer }],
      ["a track chair", { cookie: cookies.track }],
      ["a chair of another conference", { cookie: cookies.elsewhere }],
      ["the chair's agent of tier M", { token: tokenM }],
      ["the chair's agent of tier C", { token: tokenC, internal: true }],
    ];
    const png = await plainPicture("png", { width: 8, height: 8 }, "#112233");
    for (const [name, who] of refused) {
      const saved = await api(who, "PUT", `${pageOf(K)}/draft`, {
        version: 1,
        page: pageWith("x"),
      });
      expect(saved.status, name).toBe(403);
      for (const step of ["publish", "restore", "reset"]) {
        expect((await api(who, "POST", `${pageOf(K)}/${step}`, { version: 1 })).status, name).toBe(
          403,
        );
      }
      expect((await upload(who, png)).status, name).toBe(403);
    }
    expect(await t.db.select().from(pageTable)).toEqual([]);
    expect(await t.db.select().from(pageImages)).toEqual([]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("does not have a draft conference's page for anyone who cannot see the conference", async () => {
    for (const who of [
      {},
      { cookie: cookies.stranger },
      { cookie: cookies.reviewer },
      { cookie: cookies.track },
    ]) {
      expect((await shown(who, HIDDEN_K)).status).toBe(404);
      expect((await api(who, "GET", `${pageOf(HIDDEN_K)}/draft`)).status).toBe(404);
    }
    expect((await shown({ cookie: cookies.chair }, HIDDEN_K)).status).toBe(200);
    expect((await shown({}, "no-such-conference")).status).toBe(404);
  });

  it("takes a write from the app's own origin only, as JSON; a picture as a file and nothing else", async () => {
    const elsewhere = await call(t.public, "PUT", `${pageOf(K)}/draft`, {
      cookie: cookies.chair,
      origin: "https://elsewhere.example",
      body: { version: 1, page: pageWith("x") },
    });
    expect(elsewhere.status).toBe(403);
    const form = await call(t.public, "POST", `${pageOf(K)}/publish`, {
      cookie: cookies.chair,
      contentType: "text/plain",
      body: JSON.stringify({ version: 1 }),
    });
    expect(form.status).toBe(415);
    const png = await plainPicture("png", { width: 8, height: 8 }, "#112233");
    const typed = await upload({ cookie: cookies.chair }, png, { contentType: "image/png" });
    expect(typed).toMatchObject({ status: 415, json: { error: "octet_stream_required" } });
  });
});

describe("the draft and the published page", () => {
  it("saves a draft that nobody else is shown, and audits the save in numbers", async () => {
    const saved = await save(pageWith("DRAFTED-WORDS-ONE"));
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect(saved.json).toMatchObject({ version: 2, published: null, draftIsPublished: false });
    expect(saved.json.draft.sections.map((s: { kind: string }) => s.kind)).toEqual([
      "hero",
      "text",
      "formats",
    ]);
    for (const who of [
      {},
      { cookie: cookies.stranger },
      { cookie: cookies.reviewer },
      { token: tokenM },
    ]) {
      expect((await shown(who)).json).toEqual({ page: null, pictures: {} });
    }
    const [row] = await auditOf("page.draft_saved");
    expect(row?.actorPersonId).toBe(ids.chair);
    expect(row?.details).toMatchObject({ version: 2, sections: 3, pictures: 0 });
    expect(JSON.stringify(row?.details)).not.toContain("DRAFTED");
  });

  it("refuses a page that is not one: markup's attributes, a link that is no https address, an anchor of the app's own, and a page that does not fit the conference", async () => {
    const bad = async (page: unknown) => (await save(page)).status;
    const text = (run: unknown) => ({
      sections: [{ kind: "text", anchor: "call", body: { en: [{ type: "p", runs: [run] }] } }],
    });
    expect(await bad(text({ text: "x", href: "javascript:alert(1)" }))).toBe(400);
    expect(await bad(text({ text: "x", href: "http://example.org" }))).toBe(400);
    expect(await bad(text({ text: "x", style: "color:red" }))).toBe(400);
    expect(await bad({ sections: [{ kind: "html", anchor: "a", html: "<script>" }] })).toBe(400);
    expect(await bad({ sections: [{ kind: "contact", anchor: "main" }] })).toBe(400);
    expect(await bad({ sections: [], script: "x" })).toBe(400);
    // Its shape is right, and it is not this conference's: no English, a format the call does
    // not take, a picture the conference does not hold.
    const unfit = await save({
      sections: [
        { kind: "text", anchor: "a", body: { es: [{ type: "p", runs: [{ text: "x" }] }] } },
        { kind: "button", anchor: "b", button: { to: "format", format: "no_such_format" } },
        {
          kind: "picture",
          anchor: "c",
          image: { id: "99999999-9999-4999-8999-999999999999", alt: line("x") },
        },
      ],
    });
    expect(unfit.status).toBe(422);
    expect(unfit.json.error).toBe("invalid_page");
    expect(unfit.json.problems.map((p: { code: string }) => p.code)).toEqual([
      "main_language",
      "format",
      "picture",
    ]);
    expect((await draftOf()).version).toBe(2);
  });

  it("does not let two chairs overwrite each other: a save names the version it was made on", async () => {
    const first = await draftOf(K, { cookie: cookies.chair });
    const second = await draftOf(K, { cookie: cookies.second });
    expect(second.version).toBe(first.version);
    const one = await api({ cookie: cookies.chair }, "PUT", `${pageOf(K)}/draft`, {
      version: first.version,
      page: pageWith("DRAFTED-WORDS-TWO"),
    });
    expect(one.status).toBe(200);
    const two = await api({ cookie: cookies.second }, "PUT", `${pageOf(K)}/draft`, {
      version: second.version,
      page: pageWith("THE-OTHER-CHAIRS-WORDS"),
    });
    expect(two).toMatchObject({
      status: 409,
      json: { error: "stale", version: first.version + 1 },
    });
    expect(JSON.stringify((await draftOf()).draft)).toContain("DRAFTED-WORDS-TWO");
    // Publishing names it too.
    const stale = await api({ cookie: cookies.second }, "POST", `${pageOf(K)}/publish`, {
      version: second.version,
    });
    expect(stale.status).toBe(409);
    expect((await shown()).json.page).toBeNull();
  });

  it("publishes the draft for everyone, keeps the page it replaces, and brings that one back", async () => {
    const first = await act("publish");
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.json).toMatchObject({ draftIsPublished: true, hasPrevious: false });
    for (const who of [
      {},
      { cookie: cookies.stranger },
      { token: tokenM },
      { token: tokenC, internal: true },
    ]) {
      expect(JSON.stringify((await shown(who)).json)).toContain("DRAFTED-WORDS-TWO");
    }
    // The same page again is not published again: it would replace the page to bring back.
    expect(await act("publish")).toMatchObject({ status: 409, json: { error: "unchanged" } });
    expect(await act("restore")).toMatchObject({ status: 409, json: { error: "no_previous" } });

    expect((await save(pageWith("DRAFTED-WORDS-THREE"))).status).toBe(200);
    // A saved draft is not public.
    expect(JSON.stringify((await shown()).json)).not.toContain("THREE");
    const second = await act("publish");
    expect(second.json).toMatchObject({ draftIsPublished: true, hasPrevious: true });
    expect(JSON.stringify((await shown()).json)).toContain("DRAFTED-WORDS-THREE");

    const back = await act("restore");
    expect(back.status).toBe(200);
    expect(JSON.stringify((await shown()).json)).toContain("DRAFTED-WORDS-TWO");
    // The draft is left as it was, and the page that was replaced can be brought back in turn.
    expect(back.json).toMatchObject({ draftIsPublished: false, hasPrevious: true });
    expect(JSON.stringify(back.json.draft)).toContain("DRAFTED-WORDS-THREE");
    expect((await act("restore")).status).toBe(200);
    expect(JSON.stringify((await shown()).json)).toContain("DRAFTED-WORDS-THREE");

    // Start the draft again from the public page.
    expect((await save(pageWith("ABANDONED-WORDS"))).status).toBe(200);
    const reset = await act("reset");
    expect(reset.json.draftIsPublished).toBe(true);
    expect(JSON.stringify(reset.json.draft)).not.toContain("ABANDONED");

    const published = await auditOf("page.published");
    expect(published).toHaveLength(2);
    expect(await auditOf("page.previous_restored")).toHaveLength(2);
    expect(await auditOf("page.draft_reset")).toHaveLength(1);
    for (const row of [...published, ...(await auditOf("page.%"))]) {
      expect(row.actorKind).toBe("human");
      expect(JSON.stringify(row.details)).not.toMatch(/WORDS|call/);
    }
    expect(published[1]?.details).toMatchObject({ sections: 3 });
    expect(published[1]?.details).toMatchObject({
      replaced: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it("publishes only a page that has its top and a way to start a proposal, says which is missing, and publishes one without the deadlines or the contact line", async () => {
    const before = JSON.stringify((await shown()).json);
    const text = { kind: "text", anchor: "call", body: body("ONLY-WORDS") };
    const hero = (buttons: unknown[]) => ({ kind: "hero", anchor: "top", buttons });
    const tried = async (sections: unknown[]) => {
      // A draft may be anything on the way: it is the publish that is held to this.
      const saved = await save({ sections });
      expect(saved.status, JSON.stringify(saved.json)).toBe(200);
      return act("publish");
    };
    const none = await tried([text]);
    expect(none).toMatchObject({
      status: 422,
      json: { error: "page_incomplete", missing: ["hero", "start"] },
    });
    const noStart = await tried([hero([]), text]);
    expect(noStart).toMatchObject({
      status: 422,
      json: { error: "page_incomplete", missing: ["start"] },
    });
    const noTop = await tried([text, { kind: "formats", anchor: "submit" }]);
    expect(noTop).toMatchObject({
      status: 422,
      json: { error: "page_incomplete", missing: ["hero"] },
    });
    // Nothing of the three was published.
    expect(JSON.stringify((await shown()).json)).toBe(before);
    expect(JSON.stringify((await shown()).json)).not.toContain("ONLY-WORDS");

    // A top and one button that starts a proposal: no formats, no dates, no contact line.
    const enough = await tried([hero([{ to: "start" }]), text]);
    expect(enough.status, JSON.stringify(enough.json)).toBe(200);
    expect(JSON.stringify((await shown()).json)).toContain("ONLY-WORDS");
    // And the page the other tests expect is public again.
    expect((await save(pageWith("DRAFTED-WORDS-THREE"))).status).toBe(200);
    expect((await act("publish")).status).toBe(200);
  });

  it("leaves a chair who was removed meanwhile with nothing changed", async () => {
    const { conferenceRoles } = await import("./db/schema");
    const before = await draftOf();
    await t.db
      .delete(conferenceRoles)
      .where(
        and(
          eq(conferenceRoles.conferenceId, conferenceId),
          eq(conferenceRoles.personId, ids.second),
        ),
      );
    const res = await api({ cookie: cookies.second }, "PUT", `${pageOf(K)}/draft`, {
      version: before.version,
      page: pageWith("A-REMOVED-CHAIRS-WORDS"),
    });
    expect(res.status).toBe(403);
    expect((await draftOf()).version).toBe(before.version);
  });
});

describe("the pictures of a conference's page", () => {
  let placed: string;

  it("takes a picture from a chair through the pipeline of every picture: found by its bytes, decoded and written again without what was hidden in it, with a small copy and a description", async () => {
    const jpeg = await jpegWithHiddenDetails();
    for (const marker of MARKERS) expect(jpeg.includes(Buffer.from(marker, "latin1"))).toBe(true);
    const res = await upload({ cookie: cookies.chair }, jpeg, {
      description: "A hall, seen from its door",
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    // Upright: the picture was stored 8 by 4, to be seen 4 by 8.
    expect(res.json).toMatchObject({
      kind: "jpeg",
      width: 4,
      height: 8,
      description: "A hall, seen from its door",
    });
    placed = res.json.id;
    const [row] = await t.db.select().from(pageImages).where(eq(pageImages.id, placed));
    expect(row).toMatchObject({ conferenceId, addedByPersonId: ids.chair });
    expect(row?.storageName).toMatch(/^[0-9a-f]{32}[.]jpg$/);
    expect(row?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.smallSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(existsSync(join(dir, row?.storageName ?? ""))).toBe(true);
    expect(existsSync(join(dir, smallNameOf(row?.storageName ?? "")))).toBe(true);
    const given = await picture({ cookie: cookies.chair }, placed);
    expect(given.status).toBe(200);
    for (const marker of MARKERS) {
      expect(given.bytes.includes(Buffer.from(marker, "latin1")), marker).toBe(false);
    }
    const [logged] = await auditOf("page.picture_added");
    expect(logged?.details).toMatchObject({ imageId: placed, kind: "jpeg", width: 4, height: 8 });
    expect(JSON.stringify(logged?.details)).not.toContain("hall");
  });

  it("refuses what is no picture, a picture with no description, a name in the address, and more than it may hold", async () => {
    const chair = { cookie: cookies.chair };
    const png = await plainPicture("png", { width: 8, height: 8 }, "#112233");
    expect(await upload(chair, Buffer.from("<svg onload=alert(1)>"))).toMatchObject({
      status: 422,
      json: { error: "not_an_image" },
    });
    expect((await upload(chair, png, { description: null })).status).toBe(400);
    expect((await upload(chair, png, { description: "   " })).status).toBe(400);
    expect((await upload(chair, png, { query: "?name=../../evil.png" })).status).toBe(400);
    const big = Buffer.alloc(PAGE.maxMegabytes * 1024 * 1024 + 1);
    expect((await upload(chair, big)).status).toBe(413);
    t.deps.files = null;
    expect((await upload(chair, png)).status).toBe(503);
    t.deps.files = store;
    expect(await t.db.select().from(pageImages)).toHaveLength(1);
  });

  it("gives a picture that no published page uses to a chair in person and to nobody else, and tells whoever is on the way to keep nothing of it", async () => {
    for (const who of ["chair", "admin", "site"] as const) {
      const given = await picture({ cookie: cookies[who] }, placed);
      expect(given.status, who).toBe(200);
      expect(given.headers.get("cache-control")).toBe("private, no-store");
      expect(given.headers.get("cross-origin-resource-policy")).toBe("same-origin");
      expect(given.headers.get("etag")).toBeNull();
    }
    const others: [string, Asker][] = [
      ["the public", {}],
      ["a stranger", { cookie: cookies.stranger }],
      ["a reviewer", { cookie: cookies.reviewer }],
      ["a track chair", { cookie: cookies.track }],
      ["a chair of another conference", { cookie: cookies.elsewhere }],
      ["the chair's agent of tier M", { token: tokenM }],
      ["the chair's agent of tier C", { token: tokenC, internal: true }],
    ];
    for (const [name, who] of others) {
      for (const query of ["", "?size=small"]) {
        const refused = await picture(who, placed, { query });
        expect(refused.status, name).toBe(404);
        expect(refused.headers.get("cache-control"), name).toBe("private, no-store");
        expect(refused.bytes.toString()).toBe('{"error":"not_found"}');
      }
    }
    // Saved in the draft, it is still nobody's but the chairs'.
    expect((await save(pageWith("WITH-A-PICTURE", placed, { preview: placed }))).status).toBe(200);
    expect((await picture({}, placed)).status).toBe(404);
    expect((await shown()).json.pictures).toEqual({});
  });

  it("gives a picture the published page uses to everyone, with no session, as a public picture that is never a page", async () => {
    expect((await act("publish")).status).toBe(200);
    expect((await shown()).json.pictures).toEqual({ [placed]: { width: 4, height: 8 } });
    const askers: Asker[] = [
      {},
      { cookie: cookies.stranger },
      { cookie: cookies.reviewer },
      { cookie: cookies.chair },
      { token: tokenM },
    ];
    for (const who of askers) {
      const given = await picture(who, placed);
      expect(given.status).toBe(200);
      expect(given.headers.get("content-type")).toBe("image/jpeg");
      expect(given.headers.get("cache-control")).toBe(`public, max-age=${PAGE.publicCacheSeconds}`);
      expect(given.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
      expect(given.headers.get("x-content-type-options")).toBe("nosniff");
      expect(given.headers.get("content-security-policy")).toContain("sandbox");
      expect(given.headers.get("content-disposition")).toMatch(
        /^inline; filename="picture-[0-9a-f]{8}[.]jpg"$/,
      );
      expect(given.headers.get("set-cookie")).toBeNull();
      expect(Number(given.headers.get("content-length"))).toBe(given.bytes.byteLength);
    }
    const [row] = await t.db.select().from(pageImages).where(eq(pageImages.id, placed));
    const whole = await picture({}, placed);
    expect(whole.headers.get("etag")).toBe(`"${row?.sha256}"`);
    const again = await picture({}, placed, { headers: { "if-none-match": `"${row?.sha256}"` } });
    expect(again.status).toBe(304);
    expect(again.bytes.byteLength).toBe(0);
    const small = await picture({}, placed, { query: "?size=small" });
    expect(small.status).toBe(200);
    expect(small.headers.get("content-type")).toBe("image/webp");
    expect(small.headers.get("etag")).toBe(`"${row?.smallSha256}"`);
    // By its own conference's address only, by its id only, and in no other size.
    expect((await picture({}, placed, { slug: "page-other" })).status).toBe(404);
    expect((await picture({}, placed, { query: "?size=large" })).status).toBe(404);
    expect((await picture({}, "not-an-id")).status).toBe(404);
    expect((await picture({}, placed.toUpperCase())).status).toBe(200);
  });

  it("keeps the pictures of a conference that is still a draft out of every cache: its chairs, and a chair acting as a test person, are given the page's pictures as their own answer, and someone with no session none", async () => {
    const png = await plainPicture("png", { width: 20, height: 10 }, "#445566");
    const up = await upload({ cookie: cookies.chair }, png, { slug: HIDDEN_K });
    expect(up.status, JSON.stringify(up.json)).toBe(201);
    const id = up.json.id as string;
    expect(
      (await save(pageWith("HIDDEN-WORDS", id), { cookie: cookies.chair }, HIDDEN_K)).status,
    ).toBe(200);
    const published = await api({ cookie: cookies.chair }, "POST", `${pageOf(HIDDEN_K)}/publish`, {
      version: (await draftOf(HIDDEN_K)).version,
    });
    expect(published.status, JSON.stringify(published.json)).toBe(200);

    // The page is published, and the conference is not public: nobody without a session is
    // given the picture, so no answer about it may be kept for anybody.
    for (const who of [
      {},
      { cookie: cookies.stranger },
      { cookie: cookies.reviewer },
      { cookie: cookies.track },
    ]) {
      expect((await picture(who, id, { slug: HIDDEN_K })).status).toBe(404);
    }
    const kept = (given: Awaited<ReturnType<typeof picture>>, name: string) => {
      expect(given.status, name).toBe(200);
      expect(given.headers.get("cache-control"), name).toBe("private, no-store");
      expect(given.headers.get("cross-origin-resource-policy"), name).toBe("same-origin");
      expect(given.headers.get("etag"), name).toBeNull();
    };
    for (const who of ["chair", "admin", "site"] as const) {
      kept(await picture({ cookie: cookies[who] }, id, { slug: HIDDEN_K }), who);
      kept(
        await picture({ cookie: cookies[who] }, id, { slug: HIDDEN_K, query: "?size=small" }),
        who,
      );
      // Asked "if changed", it is answered whole: nothing of it was to be kept.
      const again = await picture({ cookie: cookies[who] }, id, {
        slug: HIDDEN_K,
        headers: { "if-none-match": '"anything"' },
      });
      expect(again.status, who).toBe(200);
    }

    // A chair views the conference as one of its test people (spec 04): they are shown its
    // page, picture and all, and that answer is theirs alone too.
    const hidden = await getConference(t.db, HIDDEN_K);
    const acting = await findOrCreatePerson(t.db, address("acting"));
    await grantRole(t.db, { conferenceId: hidden?.id ?? "", personId: acting.id, role: "chair" });
    const cookie = await signIn(t, address("acting"));
    const people = await api({ cookie }, "GET", `/api/conferences/${HIDDEN_K}/test-people`);
    const author = (people.json.people as { id: string; kind: string }[]).find(
      (p) => p.kind === "author",
    );
    const began = await api(
      { cookie },
      "POST",
      `/api/conferences/${HIDDEN_K}/test-people/${author?.id}/act`,
      {},
    );
    expect(began.status, JSON.stringify(began.json)).toBe(200);
    expect((await api({ cookie }, "GET", `${pageOf(HIDDEN_K)}/draft`)).status).toBe(403);
    expect(JSON.stringify((await shown({ cookie }, HIDDEN_K)).json)).toContain("HIDDEN-WORDS");
    kept(await picture({ cookie }, id, { slug: HIDDEN_K }), "a chair acting as a test person");
    expect((await api({ cookie }, "POST", "/api/me/acting/end", {})).status).toBe(204);
  });

  it("stops giving a picture out when the published page no longer uses it, and lets it go a day after no page does", async () => {
    const unplaced = await added();
    expect((await save(pageWith("WITHOUT-THE-PICTURE"))).status).toBe(200);
    expect((await act("publish")).status).toBe(200);
    // The page before still uses it: it is kept for "bring back", and is nobody's but the chairs'.
    expect((await picture({}, placed)).status).toBe(404);
    expect((await picture({ cookie: cookies.chair }, placed)).status).toBe(200);
    const images = (await draftOf()).images;
    expect(images.find((i) => i.id === placed)).toMatchObject({
      draft: false,
      published: false,
      previous: true,
    });
    expect(images.find((i) => i.id === unplaced)).toMatchObject({
      draft: false,
      published: false,
      previous: false,
    });

    // A day on, a save lets go of what no page uses: the picture that was never placed.
    const [gone] = await t.db.select().from(pageImages).where(eq(pageImages.id, unplaced));
    t.setNow(new Date(NOW.getTime() + 25 * HOUR));
    expect((await save(pageWith("A-DAY-LATER"))).status).toBe(200);
    expect(await t.db.select().from(pageImages).where(eq(pageImages.id, unplaced))).toEqual([]);
    expect(await t.db.select().from(pageImages).where(eq(pageImages.id, placed))).toHaveLength(1);
    // Its file stays a day more, for the backup that named it, and then the sweep takes it;
    // the file of a picture whose row stands is never taken.
    const [kept] = await t.db.select().from(pageImages).where(eq(pageImages.id, placed));
    await store.sweep(t.db, new Date(NOW.getTime() + 26 * HOUR));
    expect(existsSync(join(dir, gone?.storageName ?? ""))).toBe(true);
    await store.sweep(t.db, new Date(NOW.getTime() + 60 * HOUR));
    expect(existsSync(join(dir, gone?.storageName ?? ""))).toBe(false);
    expect(existsSync(join(dir, smallNameOf(gone?.storageName ?? "")))).toBe(false);
    expect(existsSync(join(dir, kept?.storageName ?? ""))).toBe(true);
    expect(existsSync(join(dir, smallNameOf(kept?.storageName ?? "")))).toBe(true);
    t.setNow(NOW);
  });

  it("lets go of no picture while a stored page of the conference cannot be read: one a newer version wrote, after going back to this one", async () => {
    // A conference of its own, with a published page that shows a picture.
    const slug = "page-newer";
    const k = await saveConference(t.db, theCall(slug), "cfp_open");
    await grantRole(t.db, { conferenceId: k.id, personId: ids.chair, role: "chair" });
    const chair = { cookie: await signIn(t, address("chair")) };
    const up = await upload(
      chair,
      await plainPicture("png", { width: 12, height: 12 }, "#335577"),
      { slug },
    );
    const id = up.json.id as string;
    expect((await save(pageWith("NEWER-WORDS", id), chair, slug)).status).toBe(200);
    const first = await api(chair, "POST", `${pageOf(slug)}/publish`, {
      version: (await draftOf(slug, chair)).version,
    });
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const rowOf = async () =>
      (await t.db.select().from(pageImages).where(eq(pageImages.id, id)))[0];
    // What a later version of the app might have stored: a kind of section this version
    // does not know, which uses the picture.
    const newer = {
      sections: [{ kind: "carousel", anchor: "moving", pictures: [{ id, alt: { en: "x" } }] }],
    };

    for (const column of ["published", "previous"] as const) {
      await t.db
        .update(pageTable)
        .set({
          published: column === "published" ? newer : null,
          previous: column === "previous" ? newer : null,
        })
        .where(eq(pageTable.conferenceId, k.id));
      // This version shows the conference as one without a page of its own, and fails nothing.
      if (column === "published")
        expect((await shown({}, slug)).json).toEqual({ page: null, pictures: {} });
      // Days later a chair saves a draft that does not use the picture. No page that can be
      // read uses it; one that cannot be read may: nothing is let go.
      t.setNow(new Date(NOW.getTime() + 72 * HOUR));
      expect(
        (await save(pageWith(`A-DRAFT-WITHOUT-IT-${column}`), chair, slug)).status,
        column,
      ).toBe(200);
      t.setNow(NOW);
      expect(await rowOf(), column).toBeDefined();
      // And what was stored is still stored, to the letter, for the version that can read it.
      const [row] = await t.db.select().from(pageTable).where(eq(pageTable.conferenceId, k.id));
      expect(row?.[column], column).toEqual(newer);
    }
    // Once every stored page can be read again, a picture nothing uses goes as before.
    await t.db
      .update(pageTable)
      .set({ published: null, previous: null })
      .where(eq(pageTable.conferenceId, k.id));
    t.setNow(new Date(NOW.getTime() + 72 * HOUR));
    expect((await save(pageWith("ALL-READABLE-AGAIN"), chair, slug)).status).toBe(200);
    t.setNow(NOW);
    expect(await rowOf()).toBeUndefined();
  });

  it("is read back by check-files like every stored file", async () => {
    const [row] = await t.db.select().from(pageImages).where(eq(pageImages.id, placed));
    expect((await checkFiles(t.db, store)).wrong).toEqual([]);
    writeFileSync(join(dir, row?.storageName ?? ""), "not the picture that was stored");
    expect((await checkFiles(t.db, store)).wrong).toEqual([
      { name: row?.storageName, why: "changed" },
    ]);
  });
});

describe("the front address and what a shared link is told", () => {
  const html = async (path: string, headers: Record<string, string> = {}) => {
    const res = await t.public.request(path, { headers });
    return { status: res.status, headers: res.headers, text: await res.text() };
  };

  it("says in the list of conferences that the site is about no single conference while two are public", async () => {
    const res = await api({}, "GET", "/api/conferences");
    expect(res.json.single).toBeNull();
    // (The conference of the pictures' test above is public too.)
    expect(res.json.conferences.map((k: { slug: string }) => k.slug).sort()).toEqual([
      K,
      "page-newer",
      "page-other",
    ]);
  });

  it("writes a conference's page into the document for whoever runs no script: its title, one sentence, its own address and the picture the chairs chose, from the published page and never the draft", async () => {
    const id = await added();
    const description = line(
      "PUBLISHED-SENTENCE for a shared link.",
      "FRASE-PUBLICADA para un enlace.",
    );
    expect((await save(pageWith("PUBLISHED-BODY", id, { preview: id, description }))).status).toBe(
      200,
    );
    expect((await act("publish")).status).toBe(200);
    expect(
      (await save(pageWith("DRAFT-BODY", id, { description: line("DRAFT-SENTENCE") }))).status,
    ).toBe(200);

    const en = await html(`/en/c/${K}`);
    expect(en.status).toBe(200);
    expect(en.headers.get("cache-control")).toBe("no-cache");
    expect(en.text).toContain('<html lang="en"');
    expect(en.text).toContain("<title>Test call: ");
    expect(en.text).toContain(
      '<meta name="description" content="PUBLISHED-SENTENCE for a shared link." />',
    );
    expect(en.text).toContain(`<link rel="canonical" href="${ORIGIN}/en/c/${K}" />`);
    expect(en.text).toContain(`<link rel="alternate" hreflang="es" href="${ORIGIN}/es/c/${K}" />`);
    expect(en.text).toContain(
      `<link rel="alternate" hreflang="x-default" href="${ORIGIN}/c/${K}" />`,
    );
    expect(en.text).toContain(
      '<meta property="og:description" content="PUBLISHED-SENTENCE for a shared link." />',
    );
    expect(en.text).toContain(
      `<meta property="og:image" content="${ORIGIN}/api/conferences/${K}/page/images/${id}" />`,
    );
    expect(en.text).toContain('<meta property="og:image:width" content="40" />');
    expect(en.text).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(en.text).toContain("<noscript><h1>Test call: ");
    expect(en.text).toContain('<div id="root"></div>');
    expect(en.text).not.toMatch(/DRAFT-SENTENCE|DRAFT-BODY/);
    // The picture a shared link names is one that anyone is given.
    expect((await picture({}, id)).status).toBe(200);

    const es = await html(`/es/c/${K}/`);
    expect(es.text).toContain('<html lang="es"');
    expect(es.text).toContain('content="FRASE-PUBLICADA para un enlace." />');
    expect(es.text).toContain(`<link rel="canonical" href="${ORIGIN}/es/c/${K}" />`);
    // Without a language in the address, the visitor's own, and the answer says it depends on it.
    const any = await html(`/c/${K}`, { "accept-language": "pt-BR,pt;q=0.9,en;q=0.5" });
    expect(any.text).toContain('<html lang="pt"');
    expect(any.headers.get("vary")).toContain("Accept-Language");
  });

  it("writes nothing of a draft conference, of an address that is no conference's page, or of the front address while the site is about more than one conference", async () => {
    for (const path of [
      "/",
      "/en/",
      `/en/c/${HIDDEN_K}`,
      "/en/c/no-such-conference",
      `/en/c/${K}/manage`,
      "/en/me",
    ]) {
      const plain = await html(path);
      expect(plain.status, path).toBe(200);
      expect(plain.text, path).toBe(SHELL);
      expect(plain.headers.get("cache-control"), path).toBe("no-cache");
    }
  });

  it("lets the app frame the preview of a conference's page, and nothing else of the app be framed by anything", async () => {
    const policy = async (path: string) =>
      (await t.public.request(path)).headers.get("content-security-policy") ?? "";
    for (const lang of ["en", "es", "pt"]) {
      expect(await policy(`/${lang}/c/${K}/page/preview`)).toContain("frame-ancestors 'self'");
    }
    for (const path of [
      "/",
      "/en/",
      `/en/c/${K}`,
      `/en/c/${K}/page`,
      `/en/c/${K}/page/preview/more`,
      `/xx/c/${K}/page/preview`,
      `/api/conferences/${K}/page`,
      "/api/me/menu",
    ]) {
      expect(await policy(path), path).toContain("frame-ancestors 'none'");
    }
    // A write to the same address is no document, and is framed by nothing.
    const posted = await t.public.request(`/en/c/${K}/page/preview`, { method: "POST" });
    expect(posted.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });

  it("escapes whatever the chairs typed", async () => {
    const typed = `</title><script>alert("x")</script> & 'quotes' $& $1`;
    expect((await save(pageWith("x", undefined, { description: line(typed) }))).status).toBe(200);
    expect((await act("publish")).status).toBe(200);
    const doc = await html(`/en/c/${K}`);
    expect(doc.text).not.toContain("<script>alert");
    expect(doc.text).toContain(`<meta name="description" content="${escapeHtml(typed)}" />`);
    expect(escapeHtml(typed)).toBe(
      "&lt;/title&gt;&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;quotes&#39; $&amp; $1",
    );
    // With no picture chosen, a shared link shows none.
    expect(doc.text).not.toContain("og:image");
    expect(doc.text).toContain('<meta name="twitter:card" content="summary" />');
  });
});

describe("a site that is about one conference", () => {
  let one: TestApp;
  beforeAll(async () => {
    const web = mkdtempSync(join(tmpdir(), "elochair-page-single-"));
    writeFileSync(join(web, "index.html"), SHELL);
    one = await makeTestApp({ WEB_DIST: web });
    await saveConference(one.db, theCall("only-one"), "cfp_open");
    await saveConference(one.db, theCall("long-ago"), "archived");
    await saveConference(one.db, theCall("not-yet"), "draft");
  });
  afterAll(() => one.close());

  it("names that conference in the list for everyone, a chair of the others too, and stops naming it when a second is public", async () => {
    const list = await call(one.public, "GET", "/api/conferences");
    expect(list.json.single).toBe("only-one");
    const chair = await findOrCreatePerson(one.db, "cp-one-chair@example.org");
    const draft = await getConference(one.db, "not-yet");
    await grantRole(one.db, { conferenceId: draft?.id ?? "", personId: chair.id, role: "chair" });
    const cookie = await signIn(one, "cp-one-chair@example.org");
    const theirs = await call(one.public, "GET", "/api/conferences", { cookie });
    // Their own draft is in their list, and the site is still about the one everyone sees.
    expect(theirs.json.conferences.map((k: { slug: string }) => k.slug)).toContain("not-yet");
    expect(theirs.json.single).toBe("only-one");
  });

  it("gives the front address and the conference's own address one canonical address: the front one", async () => {
    for (const path of ["/en/", "/en", "/en/c/only-one"]) {
      const res = await one.public.request(path);
      const text = await res.text();
      expect(text, path).toContain(`<link rel="canonical" href="${ORIGIN}/en/" />`);
      expect(text, path).toContain(
        `<link rel="alternate" hreflang="x-default" href="${ORIGIN}/" />`,
      );
      expect(text, path).toContain("<title>Test call: ");
    }
    const front = await one.public.request("/", { headers: { "accept-language": "es" } });
    const text = await front.text();
    expect(text).toContain('<html lang="es"');
    expect(text).toContain(`<link rel="canonical" href="${ORIGIN}/es/" />`);
    expect(front.headers.get("vary")).toContain("Accept-Language");
    // An archived conference keeps its own address.
    const old = await (await one.public.request("/en/c/long-ago")).text();
    expect(old).toContain(`<link rel="canonical" href="${ORIGIN}/en/c/long-ago" />`);
    await saveConference(one.db, theCall("a-second"), "published");
    expect((await call(one.public, "GET", "/api/conferences")).json.single).toBeNull();
    expect(await (await one.public.request("/en/")).text()).toBe(SHELL);
  });
});

describe("loading the page the repository holds into a conference that exists", () => {
  let cli: TestApp;
  let files: string;
  const out: string[] = [];
  const run = (args: string[], env: { FILES_DIR?: string } = { FILES_DIR: files }) => {
    out.length = 0;
    return runCli(["load-page", ...args], {
      db: cli.db,
      env: { NODE_ENV: "test", ...env },
      migrate: async () => {},
      user: "an-operator",
      now: () => NOW,
      out: { log: (x: string) => out.push(x), error: (x: string) => out.push(x), table: () => {} },
    });
  };
  const rowOf = async (slug: string) => {
    const k = await getConference(cli.db, slug);
    const [row] = await cli.db
      .select()
      .from(pageTable)
      .where(eq(pageTable.conferenceId, k?.id ?? ""));
    return row;
  };
  const sectionsOf = (page: unknown) => (page as { sections?: unknown[] } | null)?.sections?.length;
  const conferenceRow = async (slug: string) =>
    (await cli.db.select().from(conferenceTable).where(eq(conferenceTable.slug, slug)))[0];

  beforeAll(async () => {
    cli = await makeTestApp();
    files = mkdtempSync(join(tmpdir(), "elochair-page-cli-"));
    cli.deps.files = openFileStore(files, { minFreeMegabytes: 0 }).store;
    cli.setNow(NOW);
    await saveConference(cli.db, conferences.elo2027, "cfp_open");
  });
  afterAll(async () => {
    await cli.close();
    rmSync(files, { recursive: true, force: true });
  });

  it("holds ELO 2027's page with its four pictures", () => {
    for (const { file } of conferencePages.elo2027?.pictures ?? []) {
      expect(existsSync(join(PAGE_ASSETS_DIR, "elo2027", file)), file).toBe(true);
    }
  });

  it("needs a conference, a page of that name and somewhere to keep pictures", async () => {
    expect(await run(["no-such-conference"])).toBe(1);
    expect(out.join("\n")).toContain('no conference "no-such-conference"');
    expect(await run(["elo2027", "--page", "no-such-page"])).toBe(1);
    expect(out.join("\n")).toContain('no page named "no-such-page"');
    expect(await run(["elo2027"], {})).toBe(1);
    expect(out.join("\n")).toContain("FILES_DIR is not set");
    expect(await rowOf("elo2027")).toBeUndefined();
  });

  it("writes the draft and nothing else of the conference; with --publish the public page too; and a second run changes nothing", async () => {
    const before = await conferenceRow("elo2027");
    expect(await run(["elo2027"])).toBe(0);
    expect(out.join("\n")).toContain("16 sections; 4 pictures stored, 0 already there");
    expect(out.join("\n")).toContain("nothing is public until a chair publishes it");
    expect(await conferenceRow("elo2027")).toEqual(before);
    const drafted = await rowOf("elo2027");
    expect(drafted?.published).toBeNull();
    expect((await call(cli.public, "GET", "/api/conferences/elo2027/page")).json.page).toBeNull();

    expect(await run(["elo2027", "--publish"])).toBe(0);
    expect(out.join("\n")).toContain("0 pictures stored, 4 already there");
    const shownNow = await call(cli.public, "GET", "/api/conferences/elo2027/page");
    expect(shownNow.json.page.sections).toHaveLength(16);
    expect(Object.keys(shownNow.json.pictures)).toHaveLength(4);
    // Every picture of the page is one anyone is given, cleaned like every picture.
    for (const id of Object.keys(shownNow.json.pictures)) {
      const res = await cli.public.request(`/api/conferences/elo2027/page/images/${id}`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
    }
    const loaded = await rowOf("elo2027");
    expect(await run(["elo2027", "--publish"])).toBe(0);
    expect(out.join("\n")).toContain("nothing was changed");
    expect(await rowOf("elo2027")).toEqual(loaded);
    expect(await cli.db.select().from(pageImages)).toHaveLength(4);
    expect(await conferenceRow("elo2027")).toEqual(before);
    const logged = await cli.db.select().from(auditLog).where(eq(auditLog.action, "page.loaded"));
    expect(logged).toHaveLength(2);
    expect(logged[1]?.details).toMatchObject({ by: "an-operator", published: true, sections: 16 });
    expect(logged[1]?.actorKind).toBe("system");
  });

  it("holds a page it would make public to what a chair's publish is held to: its top, and a way to start a proposal", async () => {
    const k = await getConference(cli.db, "elo2027");
    const store = cli.deps.files;
    if (!k || !store) throw new Error("the conference and its files are there");
    const before = await rowOf("elo2027");
    const seed: PageSeed = {
      page: {
        sections: [
          {
            kind: "text",
            anchor: "call",
            body: { en: [{ type: "p", runs: [{ text: "ONLY-WORDS" }] }] },
          },
        ],
      },
      pictures: [],
    };
    const opts = { assets: files, overwrite: true, now: NOW, by: "a-test" };
    await expect(loadPageSeed(cli.db, store, k, seed, { ...opts, publish: true })).rejects.toThrow(
      /cannot be published as it is: it has no top of the page \(its first section\) and no way to start a proposal/,
    );
    expect(await rowOf("elo2027")).toEqual(before);
  });

  it("takes a stored page it cannot read for the chairs' own: it stops and says so, and with --overwrite keeps what was public, as it is stored, as the page before", async () => {
    await saveConference(
      cli.db,
      { ...conferences.elo2027, slug: "elo2027-newer", aliases: [] },
      "cfp_open",
    );
    const k = await getConference(cli.db, "elo2027-newer");
    // What a later version of the app stored, and this one cannot read.
    const newerDraft = {
      sections: [{ kind: "carousel", anchor: "moving", speed: 3 }],
      note: "THE-CHAIRS-DRAFT",
    };
    const newerPublic = {
      sections: [{ kind: "carousel", anchor: "moving", speed: 2 }],
      note: "THE-CHAIRS-PUBLIC-PAGE",
    };
    await cli.db.insert(pageTable).values({
      conferenceId: k?.id ?? "",
      version: 5,
      draft: newerDraft,
      published: newerPublic,
      publishedAt: NOW,
    });
    const before = await rowOf("elo2027-newer");

    for (const flags of [[], ["--publish"]]) {
      expect(await run(["elo2027-newer", "--page", "elo2027", ...flags]), flags.join(" ")).toBe(1);
      expect(out.join("\n")).toContain("its draft and its public page");
      expect(out.join("\n")).toContain("cannot be read by this version of the app");
      expect(out.join("\n")).toContain("--overwrite");
      expect(await rowOf("elo2027-newer")).toEqual(before);
    }
    expect(
      await cli.db
        .select()
        .from(pageImages)
        .where(eq(pageImages.conferenceId, k?.id ?? "")),
    ).toEqual([]);

    expect(await run(["elo2027-newer", "--page", "elo2027", "--publish", "--overwrite"])).toBe(0);
    const row = await rowOf("elo2027-newer");
    expect(sectionsOf(row?.published)).toBe(16);
    // What the chairs had published is the page before, exactly as it was stored: the
    // version that can read it brings it back.
    expect(row?.previous).toEqual(newerPublic);
    expect(row?.previousPublishedAt).toEqual(before?.publishedAt);
  });

  it("never replaces a page the chairs have changed since without being told to, and keeps what was public when it is", async () => {
    const chair = await findOrCreatePerson(cli.db, "cp-cli-chair@example.org");
    const k = await getConference(cli.db, "elo2027");
    await grantRole(cli.db, { conferenceId: k?.id ?? "", personId: chair.id, role: "chair" });
    const cookie = await signIn(cli, "cp-cli-chair@example.org");
    const draft = (await call(cli.public, "GET", "/api/conferences/elo2027/page/draft", { cookie }))
      .json;
    const theirs = { ...draft.draft, sections: draft.draft.sections.slice(0, 5) };
    const saved = await call(cli.public, "PUT", "/api/conferences/elo2027/page/draft", {
      cookie,
      body: { version: draft.version, page: theirs },
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    const changed = await rowOf("elo2027");

    expect(await run(["elo2027", "--publish"])).toBe(1);
    expect(out.join("\n")).toContain(
      "has a page that is not the one this command loaded last: its draft",
    );
    expect(out.join("\n")).toContain("--overwrite");
    expect(await rowOf("elo2027")).toEqual(changed);

    // The chairs publish theirs: the public page is theirs too.
    const published = await call(cli.public, "POST", "/api/conferences/elo2027/page/publish", {
      cookie,
      body: { version: saved.json.version },
    });
    expect(published.status).toBe(200);
    expect(await run(["elo2027"])).toBe(1);
    expect(out.join("\n")).toContain("its draft and its public page");

    expect(await run(["elo2027", "--publish", "--overwrite"])).toBe(0);
    const row = await rowOf("elo2027");
    expect(sectionsOf(row?.published)).toBe(16);
    // What the chairs had published is the page before, which they can bring back.
    expect(sectionsOf(row?.previous)).toBe(5);
    const back = await call(cli.public, "POST", "/api/conferences/elo2027/page/restore", {
      cookie,
      body: { version: row?.version },
    });
    expect(back.status).toBe(200);
    expect(
      (await call(cli.public, "GET", "/api/conferences/elo2027/page")).json.page.sections,
    ).toHaveLength(5);
  });
});

describe("a conference's look", () => {
  const lookOf = (slug: string) => `/api/conferences/${slug}/look`;
  const GOOD = { accent: { light: "#7a1f5c", dark: "#f2b8dc" }, fonts: "serif" };
  type Look = { base: string; version: number; look: Record<string, unknown>; logo: unknown };
  const now = async (who: Asker = {}) => (await api(who, "GET", lookOf(K))).json as Look;
  const put = async (look: unknown, who: Asker = { cookie: cookies.chair }) =>
    api(who, "PUT", lookOf(K), { version: (await now()).version, look });

  it("is the look the conference always had until its chairs choose one, and everyone is told so", async () => {
    for (const who of [{}, { cookie: cookies.stranger }, { token: tokenM }]) {
      const res = await api(who, "GET", lookOf(K));
      expect(res.status).toBe(200);
      expect(res.json).toEqual({ base: "plain", version: 1, look: {}, logo: null });
    }
    expect((await api({}, "GET", lookOf(HIDDEN_K))).status).toBe(404);
    expect((await api({ cookie: cookies.chair }, "GET", lookOf(HIDDEN_K))).status).toBe(200);
    expect((await api({}, "GET", lookOf("no-such-conference"))).status).toBe(404);
  });

  it("is changed by a chair in person and by nobody else", async () => {
    const refused: [string, Asker][] = [
      ["the public", {}],
      ["a stranger", { cookie: cookies.stranger }],
      ["a reviewer", { cookie: cookies.reviewer }],
      ["a track chair", { cookie: cookies.track }],
      ["a chair of another conference", { cookie: cookies.elsewhere }],
      ["the chair's agent of tier M", { token: tokenM }],
      ["the chair's agent of tier C", { token: tokenC, internal: true }],
    ];
    for (const [name, who] of refused) {
      expect((await api(who, "PUT", lookOf(K), { version: 1, look: GOOD })).status, name).toBe(403);
    }
    expect((await now()).look).toEqual({});
    for (const who of ["chair", "admin", "site"] as const) {
      const saved = await put(
        { ...GOOD, fonts: who === "chair" ? "serif" : "grotesque" },
        { cookie: cookies[who] },
      );
      expect(saved.status, who).toBe(200);
    }
    const shown = await now();
    expect(shown).toMatchObject({ version: 4, look: { ...GOOD, fonts: "grotesque" } });
    const logged = await auditOf("look.saved");
    expect(logged).toHaveLength(3);
    expect(logged[0]?.details).toMatchObject({
      version: 2,
      accent: GOOD.accent,
      fonts: "serif",
      logo: null,
    });
  });

  it("refuses a colour that would make text or a button fail WCAG 2.1 AA, and says which pair fails, in which theme, and by how much", async () => {
    const pale = await put({ accent: { light: "#ffe98a", dark: "#f2b8dc" } });
    expect(pale.status).toBe(422);
    expect(pale.json.error).toBe("look_contrast");
    expect(
      pale.json.problems.map((p: { theme: string; pair: string }) => `${p.theme} ${p.pair}`),
    ).toEqual(["light background", "light surface", "light sunken"]);
    for (const p of pale.json.problems as { ratio: number; needed: number }[]) {
      expect(p.needed).toBe(4.5);
      expect(p.ratio).toBeLessThan(4.5);
    }
    // A colour for the dark theme that is lost on its dark grounds.
    const lost = await put({ accent: { light: "#7a1f5c", dark: "#2a1040" } });
    expect(lost.status).toBe(422);
    expect(lost.json.problems.every((p: { theme: string }) => p.theme === "dark")).toBe(true);
    // Nothing of either was saved.
    expect((await now()).look).toEqual({ ...GOOD, fonts: "grotesque" });
  });

  it("takes a few choices and nothing else, on the version they were chosen on", async () => {
    for (const bad of [
      { css: "body{display:none}" },
      { fonts: "Comic Sans MS" },
      { accent: { light: "red", dark: "#ffffff" } },
      { logo: "https://elsewhere.example/logo.png" },
    ]) {
      expect((await put(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    const stale = await api({ cookie: cookies.second }, "PUT", lookOf(K), { version: 1, look: {} });
    // (The second chair was removed above: a chair removed meanwhile changes nothing.)
    expect(stale.status).toBe(403);
    const old = await api({ cookie: cookies.admin }, "PUT", lookOf(K), { version: 1, look: {} });
    expect(old).toMatchObject({ status: 409, json: { error: "stale", version: 4 } });
  });

  it("takes for its logo a picture the conference added, which is then one everyone is given and one that is kept", async () => {
    expect((await put({ ...GOOD, logo: "99999999-9999-4999-8999-999999999999" })).json.error).toBe(
      "look_logo_unknown",
    );
    const logo = await added(await plainPicture("png", { width: 64, height: 24 }, "#7a1f5c"));
    // Added, and on no page: nobody's but the chairs'.
    expect((await picture({}, logo)).status).toBe(404);
    const saved = await put({ ...GOOD, logo });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect(saved.json.logo).toEqual({
      id: logo,
      width: 64,
      height: 24,
      description: "A made-up picture",
    });
    const given = await picture({}, logo);
    expect(given.status).toBe(200);
    expect(given.headers.get("cache-control")).toBe(`public, max-age=${PAGE.publicCacheSeconds}`);
    // A day on, a save of the page lets go of what nothing uses: the logo is used.
    t.setNow(new Date(NOW.getTime() + 49 * HOUR));
    expect((await save(pageWith("AFTER-THE-LOGO"))).status).toBe(200);
    expect(await t.db.select().from(pageImages).where(eq(pageImages.id, logo))).toHaveLength(1);
    t.setNow(NOW);
    // Taken out of the look, it is nobody's but the chairs' again.
    expect((await put(GOOD)).status).toBe(200);
    expect((await picture({}, logo)).status).toBe(404);
    expect((await now()).logo).toBeNull();
    // And the conference can go back to the look it always had.
    expect((await put({})).status).toBe(200);
    expect((await now()).look).toEqual({});
  });

  it("lets go of no picture while the conference's look cannot be read: one a newer version stored, after going back to this one", async () => {
    const k = await getConference(t.db, K);
    const mine = eq(conferenceLooks.conferenceId, k?.id ?? "");
    const banner = await added(await plainPicture("png", { width: 30, height: 10 }, "#225577"));
    const held = () => t.db.select().from(pageImages).where(eq(pageImages.id, banner));
    // What a later version of the app might store: a use of a picture this one does not know.
    const newer = { fonts: "serif", banner: { image: banner, height: 3 } };
    await t.db
      .insert(conferenceLooks)
      .values({ conferenceId: k?.id ?? "", look: newer, version: 7, savedAt: NOW })
      .onConflictDoUpdate({ target: conferenceLooks.conferenceId, set: { look: newer } });
    // This version shows the conference with the look it always had, and fails nothing.
    expect((await now()).look).toEqual({});
    // Days later a chair saves a draft that does not use the picture. No page uses it, and
    // the look this version cannot read may: nothing is let go.
    t.setNow(new Date(NOW.getTime() + 96 * HOUR));
    expect((await save(pageWith("WITHOUT-THE-BANNER"))).status).toBe(200);
    expect(await held()).toHaveLength(1);
    // What was stored is still stored, to the letter, for the version that can read it.
    expect((await t.db.select().from(conferenceLooks).where(mine))[0]?.look).toEqual(newer);
    // Once the look can be read again, a picture nothing uses goes as before.
    await t.db.update(conferenceLooks).set({ look: {} }).where(mine);
    expect((await save(pageWith("THE-LOOK-IS-READABLE-AGAIN"))).status).toBe(200);
    expect(await held()).toHaveLength(0);
    t.setNow(NOW);
  });
});

/*
 * The in-memory database runs one statement at a time, so nothing above can show what happens
 * when two changes meet, and it is not the Postgres the app runs on. On Postgres
 * (TEST_DATABASE_URL, as for settings-locks.test.ts and people.test.ts) they do run at once.
 * Run this before a release that touches the page's writes:
 *   docker run --rm -d -e POSTGRES_PASSWORD=page -p 127.0.0.1:55481:5432 postgres:16
 *   TEST_DATABASE_URL=postgres://postgres:page@127.0.0.1:55481/postgres \
 *     npx vitest run apps/server/src/conference-page.test.ts
 */
describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "on Postgres, changes to a conference's page made at the same moment",
  () => {
    let pg: TestApp;
    let files: string;
    const run = Date.now();
    const mail = (who: string) => `cp-pg-${run}-${who}@example.org`;
    const chairs = {} as Record<"one" | "two", string>;
    let n = 0;
    /** A conference of its own for each test, chaired by both. */
    async function conference(): Promise<{ slug: string; id: string }> {
      n += 1;
      const slug = `page-pg-${run}-${n}`;
      const k = await saveConference(pg.db, theCall(slug), "cfp_open");
      for (const who of ["one", "two"] as const) {
        await grantRole(pg.db, {
          conferenceId: k.id,
          personId: await personId(pg, mail(who)),
          role: "chair",
        });
      }
      return { slug, id: k.id };
    }
    const put = (cookie: string, slug: string, version: number, words: string) =>
      call(pg.public, "PUT", `${pageOf(slug)}/draft`, {
        cookie,
        body: { version, page: pageWith(words) },
      });
    const post = (cookie: string, slug: string, step: string, version: number) =>
      call(pg.public, "POST", `${pageOf(slug)}/${step}`, { cookie, body: { version } });
    const rowsOf = (id: string) =>
      pg.db.select().from(pageTable).where(eq(pageTable.conferenceId, id));

    beforeAll(async () => {
      pg = await makeTestApp({}, { databaseUrl: process.env.TEST_DATABASE_URL });
      files = mkdtempSync(join(tmpdir(), "elochair-page-pg-"));
      pg.deps.files = openFileStore(files, { minFreeMegabytes: 0 }).store;
      pg.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
      pg.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
      pg.deps.limits.uploadsPerPerson = new RateLimiter(100_000, 60_000);
      pg.setNow(NOW);
      for (const who of ["one", "two"] as const) chairs[who] = await signIn(pg, mail(who));
    }, 120_000);
    afterAll(async () => {
      await pg?.close();
      if (files) rmSync(files, { recursive: true, force: true });
    });

    it("two chairs save a conference's first draft at once: one row is made, one save stands, and the other is told the page has moved on", async () => {
      for (let round = 0; round < 5; round++) {
        const k = await conference();
        const [a, b] = await Promise.all([
          put(chairs.one, k.slug, 1, "THE-FIRST-CHAIRS-WORDS"),
          put(chairs.two, k.slug, 1, "THE-SECOND-CHAIRS-WORDS"),
        ]);
        expect([a.status, b.status].sort(), `round ${round}`).toEqual([200, 409]);
        const stale = a.status === 409 ? a : b;
        expect(stale.json).toEqual({ error: "stale", version: 2 });
        const rows = await rowsOf(k.id);
        expect(rows).toHaveLength(1);
        expect(rows[0]?.version).toBe(2);
        // What stands is the whole of one of the two.
        expect(JSON.stringify(rows[0]?.draft)).toContain(
          a.status === 200 ? "THE-FIRST-CHAIRS-WORDS" : "THE-SECOND-CHAIRS-WORDS",
        );
      }
    });

    it("a save and a publish on the same version at once: one of them stands, and what is public is a page that was saved whole", async () => {
      for (let round = 0; round < 5; round++) {
        const k = await conference();
        expect((await put(chairs.one, k.slug, 1, "SAVED-BEFORE")).status).toBe(200);
        const [saved, published] = await Promise.all([
          put(chairs.one, k.slug, 2, "SAVED-MEANWHILE"),
          post(chairs.two, k.slug, "publish", 2),
        ]);
        expect([saved.status, published.status].sort(), `round ${round}`).toEqual([200, 409]);
        const [row] = await rowsOf(k.id);
        expect(row?.version).toBe(3);
        if (published.status === 200) {
          expect(JSON.stringify(row?.published)).toContain("SAVED-BEFORE");
          expect(JSON.stringify(row?.draft)).toContain("SAVED-BEFORE");
        } else {
          // The save came first: nothing was published, and the draft is the newer one.
          expect(row?.published).toBeNull();
          expect(JSON.stringify(row?.draft)).toContain("SAVED-MEANWHILE");
        }
      }
    });

    it("two chairs publish the same draft at once: it is published once, and the page before is not lost to a second publish", async () => {
      const k = await conference();
      expect((await put(chairs.one, k.slug, 1, "FIRST-PUBLIC")).status).toBe(200);
      expect((await post(chairs.one, k.slug, "publish", 2)).status).toBe(200);
      expect((await put(chairs.one, k.slug, 3, "SECOND-PUBLIC")).status).toBe(200);
      const both = await Promise.all([
        post(chairs.one, k.slug, "publish", 4),
        post(chairs.two, k.slug, "publish", 4),
      ]);
      expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
      const [row] = await rowsOf(k.id);
      expect(JSON.stringify(row?.published)).toContain("SECOND-PUBLIC");
      expect(JSON.stringify(row?.previous)).toContain("FIRST-PUBLIC");
      const logged = await pg.db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.conferenceId, k.id), eq(auditLog.action, "page.published")));
      expect(logged).toHaveLength(2);
    });

    it("a chair is removed while they save: the save changes nothing once the role is gone", async () => {
      const { conferenceRoles } = await import("./db/schema");
      const k = await conference();
      const two = await personId(pg, mail("two"));
      const [saved] = await Promise.all([
        put(chairs.two, k.slug, 1, "A-REMOVED-CHAIRS-WORDS"),
        pg.db
          .delete(conferenceRoles)
          .where(and(eq(conferenceRoles.conferenceId, k.id), eq(conferenceRoles.personId, two))),
      ]);
      // Whichever came first, the two agree: a save that was let through was made by a chair.
      const rows = await rowsOf(k.id);
      if (saved.status === 200) expect(JSON.stringify(rows[0]?.draft)).toContain("A-REMOVED");
      else {
        expect(saved.status).toBe(403);
        expect(rows.every((r) => !JSON.stringify(r.draft).includes("A-REMOVED"))).toBe(true);
      }
      expect((await put(chairs.two, k.slug, rows[0]?.version ?? 1, "AFTERWARDS")).status).toBe(403);
    });

    it("two chairs each add a picture when the conference holds one fewer than it may: one is taken, and the other is told that the page holds all it can", async () => {
      const k = await conference();
      // All but one of the pictures a conference's page may hold: rows are enough here.
      await pg.db.insert(pageImages).values(
        Array.from({ length: PAGE.maxImages - 1 }, (_, i) => ({
          conferenceId: k.id,
          kind: "png",
          bytes: 1,
          width: 1,
          height: 1,
          description: "One of many",
          storageName: `${(BigInt(run) * 1000n + BigInt(n) * 100n + BigInt(i)).toString(16).padStart(32, "0")}.png`,
          sha256: "a".repeat(64),
        })),
      );
      const png = await plainPicture("png", { width: 8, height: 8 }, "#123456");
      const both = await Promise.all([
        upload({ cookie: chairs.one }, png, { slug: k.slug, app: pg }),
        upload({ cookie: chairs.two }, png, { slug: k.slug, app: pg }),
      ]);
      expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(both.find((r) => r.status === 409)?.json).toEqual({
        error: "too_many_pictures",
        max: PAGE.maxImages,
      });
      const held = await pg.db.select().from(pageImages).where(eq(pageImages.conferenceId, k.id));
      expect(held).toHaveLength(PAGE.maxImages);
      // The picture that was not taken left no file behind.
      expect(readdirSync(files).filter((name) => !name.includes("-small"))).toHaveLength(1);
    });

    /*
     * A look's logo and the cleanup of pictures nothing uses (spec 06, §8): a save of the look
     * that names a picture, and a save of the page that would let that picture go, wait for
     * each other under the page's row. Each test holds one of the two at the statement where
     * it would otherwise slip past the other, from a connection of its own.
     */
    const lookOf = (slug: string) => `/api/conferences/${slug}/look`;
    /** Hold some rows for update, on a connection of its own, until told to let go. */
    function hold(rows: SQL) {
      let release = () => {};
      const gate = new Promise<void>((done) => {
        release = done;
      });
      let got = () => {};
      const locked = new Promise<void>((done) => {
        got = done;
      });
      const ended = pg.db.transaction(async (tx) => {
        await tx.execute(rows);
        got();
        await gate;
      });
      return {
        locked,
        async letGo() {
          release();
          await ended;
        },
      };
    }
    /** Once a statement like this one waits for a lock. Throws if none comes to. */
    async function waits(statement: string): Promise<void> {
      for (let tries = 0; tries < 400; tries++) {
        const found = (await pg.db.execute(
          sql`select count(*)::int as n from pg_stat_activity
              where datname = current_database() and wait_event_type = 'Lock'
                and query ~* ${statement}`,
        )) as unknown as { n: number }[];
        if (Number(found[0]?.n) > 0) return;
        await new Promise((done) => setTimeout(done, 25));
      }
      // What was busy instead, for whoever reads the failure.
      const busy = (await pg.db.execute(
        sql`select wait_event_type as waits, wait_event as for, left(query, 120) as query
            from pg_stat_activity where datname = current_database() and state <> 'idle'`,
      )) as unknown as Record<string, string>[];
      throw new Error(
        `no statement like ${statement} came to wait for a lock; busy: ${JSON.stringify(busy)}`,
      );
    }
    /** A conference with a picture that was added two days ago and that nothing uses. */
    async function withOldPicture() {
      const k = await conference();
      const up = await upload(
        { cookie: chairs.one },
        await plainPicture("png", { width: 64, height: 24 }, "#7a1f5c"),
        { slug: k.slug, app: pg },
      );
      expect(up.status, JSON.stringify(up.json)).toBe(201);
      const id = up.json.id as string;
      await pg.db
        .update(pageImages)
        .set({ addedAt: new Date(NOW.getTime() - 48 * HOUR) })
        .where(eq(pageImages.id, id));
      const pictures = () => pg.db.select().from(pageImages).where(eq(pageImages.id, id));
      const look = async () =>
        (await call(pg.public, "GET", lookOf(k.slug), { cookie: chairs.one })).json as {
          version: number;
          look: { logo?: string };
          logo: unknown;
        };
      const saveLook = async () =>
        call(pg.public, "PUT", lookOf(k.slug), {
          cookie: chairs.one,
          body: { version: (await look()).version, look: { logo: id } },
        });
      // A save of the draft, by the other chair, of a page that does not use the picture.
      const savePage = async () =>
        put(
          chairs.two,
          k.slug,
          (await rowsOf(k.id))[0]?.version ?? 0,
          "A-PAGE-WITHOUT-THE-PICTURE",
        );
      return { k, id, pictures, look, saveLook, savePage };
    }

    it("a save of the page that lets an old picture go, and a save of the look that names it as the logo just after: the picture goes, and the look is told it is not there", async () => {
      const { id, pictures, look, saveLook, savePage } = await withOldPicture();
      // The page's save is held where it lets the picture go: it has the page's row by then.
      const held = hold(sql`select id from page_images where id = ${id} for update`);
      await held.locked;
      const page = savePage();
      let logo: ReturnType<typeof saveLook> | undefined;
      try {
        await waits('delete from "page_images"');
        // The look's save comes now. It waits for the page's row (or, where it does not
        // wait, it is over before anything else here happens: the race ends either way).
        logo = saveLook();
        await Promise.race([logo, waits('"conference_pages"')]);
      } finally {
        await held.letGo();
      }
      const [pageSaved, lookSaved] = await Promise.all([page, logo]);
      expect(pageSaved.status, JSON.stringify(pageSaved.json)).toBe(200);
      // Never a logo that is not there: the look is refused, and nothing of it is saved.
      expect(lookSaved.status, JSON.stringify(lookSaved.json)).toBe(422);
      expect(lookSaved.json.error).toBe("look_logo_unknown");
      expect(await pictures()).toHaveLength(0);
      expect(await look()).toMatchObject({ look: {}, logo: null });
    });

    it("a save of the look that names an old picture as the logo, and a save of the page that would let it go just after: the picture is kept, and is the logo", async () => {
      const { id, pictures, look, saveLook, savePage } = await withOldPicture();
      // The look's save is held where it writes its row (the row names who saved it, and
      // that person's row is held here): it has seen the picture by then.
      const one = await personId(pg, mail("one"));
      const held = hold(sql`select id from ${people} where id = ${one} for update`);
      await held.locked;
      const logo = saveLook();
      let page: ReturnType<typeof savePage> | undefined;
      try {
        await waits('update "conference_looks"');
        // The page's save comes now, and would let the picture go: nothing uses it yet that
        // anyone else can see. It waits for the look's save (or is over at once, as above).
        page = savePage();
        await Promise.race([page, waits('"conference_pages"')]);
      } finally {
        await held.letGo();
      }
      const [lookSaved, pageSaved] = await Promise.all([logo, page]);
      expect(lookSaved.status, JSON.stringify(lookSaved.json)).toBe(200);
      expect(pageSaved.status, JSON.stringify(pageSaved.json)).toBe(200);
      // Never a logo that is not there: the picture is kept, because the look has it.
      expect(await pictures()).toHaveLength(1);
      expect(await look()).toMatchObject({ look: { logo: id }, logo: { id } });
    });

    it("the migration's tables hold their own rules on Postgres: a picture's name is the app's own, and a page's version begins at one", async () => {
      const k = await conference();
      const bad = pg.db.insert(pageImages).values({
        conferenceId: k.id,
        kind: "png",
        bytes: 1,
        width: 1,
        height: 1,
        description: "x",
        storageName: "../../etc/passwd",
        sha256: "a".repeat(64),
      });
      await expect(bad).rejects.toThrow();
      await expect(
        pg.db.insert(pageTable).values({ conferenceId: k.id, draft: { sections: [] }, version: 0 }),
      ).rejects.toThrow();
    });
  },
);
