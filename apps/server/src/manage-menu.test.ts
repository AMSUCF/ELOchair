import { findLeaks } from "@elochair/policy/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conferences, people } from "./db/schema";
import { seedTestCall } from "./fixtures";
import { RateLimiter } from "./ratelimit";
import { createApiToken, grantRole } from "./repo";
import { call, makeTestApp, personId, signIn, type TestApp } from "./testkit";

/*
 * "Manage conference" (spec 03, §1.9): what the frame of every page is told about the
 * conferences a person manages (GET /api/me/menu), and the list that the entry leads to when
 * there is more than one to choose from (GET /api/me/conferences). It is the way in and nothing
 * else: who may do what on a page is tested with that page.
 */

const NOW = new Date("2027-02-01T12:00:00Z");
/** Four made-up conferences: one in each state that matters here. */
const OPEN = "menu-open";
const REVIEW = "menu-review";
const DRAFT = "menu-draft";
const OLD = "menu-old";
const NOTHING = { count: 0, open: null };

let t: TestApp;
const ids = {} as Record<string, string>;
const cookies = {} as Record<
  "nobody" | "reviewer" | "track" | "chair" | "admin" | "site" | "early",
  string
>;
let agentM: string;
let agentC: string;

const menu = async (who: { cookie?: string; token?: string }, app = t.public) =>
  (await call(app, "GET", "/api/me/menu", who)).json;
const list = (who: { cookie?: string; token?: string }, app = t.public) =>
  call(app, "GET", "/api/me/conferences", who);
const listed = async (cookie: string) =>
  ((await list({ cookie })).json.conferences as { slug: string; phase: string }[]).map(
    (k) => `${k.slug}, ${k.phase}`,
  );

beforeAll(async () => {
  t = await makeTestApp();
  t.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
  for (const [slug, phase, start] of [
    // (Each begins on or after the day the made-up call does: a conference's dates are held
    // to its deadlines, so the archived one is the earliest of these and not a past one.)
    [OPEN, "cfp_open", "2027-09-01"],
    [REVIEW, "reviewing", "2027-10-01"],
    [DRAFT, "draft", "2028-05-01"],
    [OLD, "archived", "2027-08-03"],
  ] as const) {
    const { conferenceId } = await seedTestCall(t.db, { slug, now: NOW });
    ids[slug] = conferenceId;
    const [row] = await t.db.select().from(conferences).where(eq(conferences.id, conferenceId));
    const config = row?.config as { dates: { start: string; end: string } };
    await t.db
      .update(conferences)
      .set({ phase, config: { ...config, dates: { start, end: start } } })
      .where(eq(conferences.id, conferenceId));
  }
  for (const who of Object.keys({
    nobody: 1,
    reviewer: 1,
    track: 1,
    chair: 1,
    admin: 1,
    site: 1,
    early: 1,
  }) as (keyof typeof cookies)[]) {
    cookies[who] = await signIn(t, `menu-${who}@example.org`);
  }
  const grant = async (who: string, slug: string, role: string, scope: string[] = []) =>
    grantRole(t.db, {
      conferenceId: ids[slug] as string,
      personId: await personId(t, `menu-${who}@example.org`),
      role: role as "chair",
      scope,
    });
  await grant("reviewer", OPEN, "reviewer", ["a_pool"]);
  await grant("track", REVIEW, "track_chair", ["a_track"]);
  await grant("chair", OPEN, "chair");
  await grant("admin", REVIEW, "admin");
  await grant("admin", OLD, "admin");
  // A track chair of a conference that is still a draft, which only its chairs can see.
  await grant("early", DRAFT, "track_chair", ["a_track"]);
  await t.db
    .update(people)
    .set({ siteAdmin: true })
    .where(eq(people.email, "menu-site@example.org"));
  const chairId = await personId(t, "menu-chair@example.org");
  const token = (tier: "M" | "C") =>
    createApiToken(t.db, {
      personId: chairId,
      conferenceId: ids[OPEN] as string,
      tier,
      name: tier,
    });
  agentM = (await token("M")).token;
  agentC = (await token("C")).token;
}, 120_000);
afterAll(() => t.close());

describe("what the frame is told about the conferences a person manages", () => {
  it("is nothing for the public, an agent of either tier, someone with no role and a reviewer", async () => {
    expect((await menu({})).manages).toEqual(NOTHING);
    // An agent of a chair is no person: the frame is told what the public is told.
    for (const [app, token, tier] of [
      [t.public, agentM, "M"],
      [t.internal, agentC, "C"],
    ] as const) {
      expect(await menu({ token }, app), tier).toEqual({
        view: "menu",
        account: null,
        submissions: false,
        reviews: false,
        manages: NOTHING,
        acting: null,
      });
      expect((await list({ token }, app)).status, tier).toBe(401);
    }
    expect((await list({})).status).toBe(401);
    expect((await menu({ cookie: cookies.nobody })).manages).toEqual(NOTHING);
    expect((await menu({ cookie: cookies.reviewer })).manages).toEqual(NOTHING);
    expect(await listed(cookies.nobody)).toEqual([]);
    expect(await listed(cookies.reviewer)).toEqual([]);
  });

  it("opens a chair's one conference, and a track chair's", async () => {
    expect((await menu({ cookie: cookies.chair })).manages).toEqual({ count: 1, open: OPEN });
    expect(await listed(cookies.chair)).toEqual([`${OPEN}, cfp_open`]);
    expect((await menu({ cookie: cookies.track })).manages).toEqual({ count: 1, open: REVIEW });
    expect(await listed(cookies.track)).toEqual([`${REVIEW}, reviewing`]);
    // A draft is hidden from everyone but its chairs: its track chair has no way in yet.
    expect((await menu({ cookie: cookies.early })).manages).toEqual(NOTHING);
    expect(await listed(cookies.early)).toEqual([]);
    expect(
      (await call(t.public, "GET", `/api/conferences/${DRAFT}/overview`, { cookie: cookies.early }))
        .status,
    ).toBe(404);
  });

  it("opens a conference admin's current conference, and lists the archived one with it", async () => {
    expect((await menu({ cookie: cookies.admin })).manages).toEqual({ count: 2, open: REVIEW });
    expect(await listed(cookies.admin)).toEqual([`${REVIEW}, reviewing`, `${OLD}, archived`]);
  });

  it("gives a site admin every conference, newest first, the draft and the archived among them", async () => {
    expect((await menu({ cookie: cookies.site })).manages).toEqual({ count: 4, open: null });
    expect(await listed(cookies.site)).toEqual([
      `${DRAFT}, draft`,
      `${REVIEW}, reviewing`,
      `${OPEN}, cfp_open`,
      `${OLD}, archived`,
    ]);
    // And each of them opens for them, as it does for one of its chairs.
    for (const slug of [DRAFT, REVIEW, OPEN, OLD]) {
      const overview = await call(t.public, "GET", `/api/conferences/${slug}/overview`, {
        cookie: cookies.site,
      });
      expect(overview.status, slug).toBe(200);
    }
  });

  it("holds a conference's address, name and phase, and nothing else of it or of any other", async () => {
    const asChair = await list({ cookie: cookies.chair });
    expect(asChair.headers.get("cache-control")).toBe("no-store");
    expect(Object.keys(asChair.json.conferences[0]).sort()).toEqual([
      "defaultLanguage",
      "phase",
      "slug",
      "title",
    ]);
    const told = [asChair.json, await menu({ cookie: cookies.chair })];
    expect(findLeaks(told, [REVIEW, DRAFT, OLD, "menu-admin", "menu-site"])).toEqual([]);
    expect(
      (await call(t.public, "GET", "/api/me/menu", { cookie: cookies.chair })).headers.get(
        "cache-control",
      ),
    ).toBe("no-store");
  });

  it("no longer offers a conference to a chair who was removed from it", async () => {
    // A second chair, so that the first can be removed (a conference keeps one).
    await grantRole(t.db, {
      conferenceId: ids[OPEN] as string,
      personId: await personId(t, "menu-admin@example.org"),
      role: "chair",
    });
    expect((await menu({ cookie: cookies.admin })).manages).toEqual({ count: 3, open: null });
    const removed = await call(
      t.public,
      "DELETE",
      `/api/conferences/${OPEN}/people/${await personId(t, "menu-chair@example.org")}/roles/chair`,
      { cookie: cookies.admin, body: {} },
    );
    expect(removed.status, JSON.stringify(removed.json)).toBe(204);
    expect((await menu({ cookie: cookies.chair })).manages).toEqual(NOTHING);
    expect(await listed(cookies.chair)).toEqual([]);
    expect(
      (await call(t.public, "GET", `/api/conferences/${OPEN}/overview`, { cookie: cookies.chair }))
        .status,
    ).toBe(403);
  });
});
