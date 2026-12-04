import { findLeaks } from "@elochair/policy/testing";
import { type ConferenceConfig, isTestAddress, TEST_PEOPLE_DOMAIN } from "@elochair/schema";
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCli } from "./cli";
import {
  assignmentReleases,
  assignments,
  auditLog,
  conferenceRoles,
  conferences,
  conflicts,
  notificationChoices,
  notifications,
  outbox,
  people,
  reviews,
  submissions,
} from "./db/schema";
import { fixtureCall, seedTestCall } from "./fixtures";
import { deliverPending, enqueueMail, type MemoryTransport } from "./mail";
import { RateLimiter } from "./ratelimit";
import { getConference, grantRole, loadSentReviews } from "./repo";
import { everAssigned, loadReviewersRecord } from "./services/assignments";
import { runNotifications } from "./services/notifications";
import { call, makeTestApp, personId, signIn, type TestApp } from "./testkit";

/*
 * Test reviewers (spec 04, step 2): two for each review committee, a chair's to act as; test
 * proposals take them and nobody else, and they take nothing else; a test proposal is reviewed
 * whatever the phase; nothing of it is in a count, a list, a guard or a real person's mail; and
 * the reset removes all of it. Each rule of the spec has a test here that fails without it.
 *
 * The tests run in order and share one conference: each begins where the one before ended.
 */

const NOW = new Date("2027-02-01T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const K = "tr-call";
const AGREEMENTS = fixtureCall.agreements?.map((a) => ({ key: a.key, version: a.version })) ?? [];
const words = (n: number, w = "verse") => Array.from({ length: n }, () => w).join(" ");
const TITLE = "MARK-reviewed-test-proposal-KRAM";
const REAL_TITLE = "MARK-real-proposal-KRAM";
const ABSTRACT_MARK = "MARK-test-abstract-KRAM";
const REVIEW_MARK = "MARK-test-review-words-KRAM";
/** The committee that reviews a talk, anonymized, and the other one. */
const SCIENTIFIC = "scientific";
const ARTISTIC = "artistic";
const CRITERIA = (fixtureCall.reviewPools.find((p) => p.key === SCIENTIFIC)?.criteria ?? []).map(
  (c) => c.key,
);

type TestPerson = {
  id: string;
  key: string;
  kind: "author" | "reviewer";
  committee: { key: string; name: Record<string, string> } | null;
  name: string;
  email: string;
};
type Who = "chair" | "admin" | "reviewer" | "author";

/** Everything a run of these tests needs of one app: the PGlite one above, a Postgres one below. */
function world(app: () => TestApp, slug: string) {
  const api = (rest: string) => `/api/conferences/${slug}${rest}`;
  const w = {
    slug,
    page: async (cookie: string) =>
      (await call(app().public, "GET", api("/test-people"), { cookie })).json,
    act: (cookie: string, id: string) =>
      call(app().public, "POST", api(`/test-people/${id}/act`), { cookie, body: {} }),
    back: (cookie: string) =>
      call(app().public, "POST", "/api/me/acting/end", { cookie, body: {} }),
    reset: (cookie: string) =>
      call(app().public, "POST", api("/test-people/reset"), { cookie, body: {} }),
    /** Start, fill and send in a talk as whoever the cookie is. */
    submitted: async (cookie: string, title: string) => {
      const made = await call(app().public, "POST", api("/submissions"), {
        cookie,
        body: { typeKey: "talk", language: "en", participationMode: "in_person" },
      });
      expect(made.status, JSON.stringify(made.json)).toBe(201);
      const filled = await call(app().public, "PATCH", `/api/submissions/${made.json.id}`, {
        cookie,
        body: { version: made.json.version, title, abstract: `${ABSTRACT_MARK} ${words(260)}` },
      });
      expect(filled.status, JSON.stringify(filled.json)).toBe(200);
      const sent = await call(app().public, "POST", `/api/submissions/${made.json.id}/submit`, {
        cookie,
        body: { version: filled.json.version, acceptedAgreements: AGREEMENTS },
      });
      expect(sent.status, JSON.stringify(sent.json)).toBe(200);
      return { id: made.json.id as string };
    },
    reviewersOf: (cookie: string, id: string) =>
      call(app().public, "GET", api(`/assignments/submissions/${id}`), { cookie }),
    assign: (cookie: string, id: string, reviewerId: string) =>
      call(app().public, "POST", api(`/assignments/submissions/${id}/reviewers`), {
        cookie,
        body: { reviewerId },
      }),
    review: (cookie: string, id: string) =>
      call(app().public, "GET", `/api/submissions/${id}/review`, { cookie }),
    /** Save a review that can be sent: every criterion scored, comments, a recommendation. */
    saveReview: (
      cookie: string,
      id: string,
      version: number,
      send: boolean,
      comments = REVIEW_MARK,
    ) =>
      call(app().public, "PUT", `/api/submissions/${id}/review`, {
        cookie,
        body: {
          version,
          send,
          scores: Object.fromEntries(CRITERIA.map((key) => [key, 4])),
          comments: `${comments} ${words(40, "sound")}`,
          chairNote: "",
          recommendation: "accept",
        },
      }),
    setPhase: (phase: string) =>
      app().db.update(conferences).set({ phase }).where(eq(conferences.slug, slug)),
    /** Change the stored configuration, as a settings save that passed its checks would. */
    setConfig: async (change: (config: ConferenceConfig) => void) => {
      const [row] = await app().db.select().from(conferences).where(eq(conferences.slug, slug));
      const config = structuredClone(row?.config) as ConferenceConfig;
      change(config);
      await app().db.update(conferences).set({ config }).where(eq(conferences.slug, slug));
    },
    /** What a settings save of this change would be told, without saving. */
    preview: async (cookie: string, change: (config: ConferenceConfig) => void) => {
      const got = await call(app().public, "GET", api("/settings"), { cookie });
      const config = structuredClone(got.json.config) as ConferenceConfig;
      change(config);
      const out = await call(app().public, "POST", api("/config/preview"), {
        cookie,
        ifMatch: got.json.token,
        body: config,
      });
      expect(out.status, JSON.stringify(out.json)).toBe(200);
      return (out.json.issues as { path: string; code: string }[]).map((i) => i.code);
    },
  };
  return w;
}

let t: TestApp;
const w = world(() => t, K);
let conferenceId: string;
const cookies = {} as Record<Who, string>;
const real = {} as Record<Who, string>;
let testPeople: TestPerson[];
const tp = (key: string) => testPeople.find((p) => p.key === key) as TestPerson;
/** The test proposal (a talk, by test author 1) and the real one (a talk, by a real author). */
let T: string;
let R: string;
/** The kinds of mail written to an address, the sign-in link aside. */
const mailTo = async (email: string) =>
  (await t.db.select().from(outbox).where(eq(outbox.toEmail, email)))
    .map((m) => m.kind)
    .filter((kind) => kind !== "magic_link");
const audits = async (action: string) =>
  t.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.action, action), eq(auditLog.conferenceId, conferenceId)));
const noticesOf = async (kind: string) =>
  t.db
    .select()
    .from(notifications)
    .where(and(eq(notifications.conferenceId, conferenceId), eq(notifications.kind, kind)));

beforeAll(async () => {
  t = await makeTestApp();
  t.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
  t.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
  conferenceId = (await seedTestCall(t.db, { slug: K, now: NOW })).conferenceId;
  for (const who of ["chair", "admin", "reviewer", "author"] as Who[]) {
    cookies[who] = await signIn(t, `tr-${who}@example.org`);
    real[who] = await personId(t, `tr-${who}@example.org`);
    await call(t.public, "PUT", "/api/me/profile", {
      cookie: cookies[who],
      body: {
        displayName: `Real ${who}`,
        affiliation: null,
        country: null,
        languages: ["en"],
        pronouns: null,
        orcid: null,
        bios: {},
      },
    });
  }
  await grantRole(t.db, { conferenceId, personId: real.chair, role: "chair" });
  await grantRole(t.db, { conferenceId, personId: real.admin, role: "admin" });
  await grantRole(t.db, {
    conferenceId,
    personId: real.reviewer,
    role: "reviewer",
    scope: [SCIENTIFIC],
  });
  testPeople = (await w.page(cookies.chair)).people;
}, 120_000);
afterAll(() => t.close());

describe("test reviewers", () => {
  it("are two for each committee, named for it, tied to it by their key alone, and on no real list", async () => {
    expect(testPeople.map((p) => [p.key, p.kind, p.committee?.key ?? null, p.name])).toEqual([
      ["author1", "author", null, "Test author 1"],
      ["author2", "author", null, "Test author 2"],
      ["reviewer1.scientific", "reviewer", SCIENTIFIC, "Test reviewer 1 (Scientific committee)"],
      ["reviewer2.scientific", "reviewer", SCIENTIFIC, "Test reviewer 2 (Scientific committee)"],
      ["reviewer1.artistic", "reviewer", ARTISTIC, "Test reviewer 1 (Artistic committee)"],
      ["reviewer2.artistic", "reviewer", ARTISTIC, "Test reviewer 2 (Artistic committee)"],
    ]);
    expect(tp("reviewer1.scientific").email).toBe(
      `${K}.reviewer1.scientific@${TEST_PEOPLE_DOMAIN}`,
    );
    expect(testPeople.every((p) => isTestAddress(p.email))).toBe(true);
    // No row of roles is written for one: the key is the tie.
    const rows = await t.db
      .select()
      .from(conferenceRoles)
      .where(
        inArray(
          conferenceRoles.personId,
          testPeople.map((p) => p.id),
        ),
      );
    expect(rows).toEqual([]);
    // Acting as one: a reviewer for its committee at this conference, and nothing else.
    expect((await w.act(cookies.chair, tp("reviewer1.scientific").id)).status).toBe(200);
    const me = (await call(t.public, "GET", "/api/me", { cookie: cookies.chair })).json;
    expect(me).toMatchObject({
      siteAdmin: false,
      roles: [{ conference: K, role: "reviewer", scope: [SCIENTIFIC] }],
      testOf: K,
      acting: { conference: K },
    });
    const menu = (await call(t.public, "GET", "/api/me/menu", { cookie: cookies.chair })).json;
    expect(menu).toMatchObject({ reviews: true, manages: { count: 0 } });
    // Its list is there at once, in a phase in which no real reviewer has one, and empty.
    const mine = (await call(t.public, "GET", "/api/me/reviews", { cookie: cookies.chair })).json;
    expect(mine.conferences).toHaveLength(1);
    expect(mine.conferences[0]).toMatchObject({
      open: true,
      proposals: [],
      committees: [{ key: SCIENTIFIC }],
    });
    expect((await w.back(cookies.chair)).status).toBe(204);
    // A row of roles that existed all the same would give a test person nothing: not a chair's
    // role, and no other committee.
    await grantRole(t.db, { conferenceId, personId: tp("author1").id, role: "chair" });
    await grantRole(t.db, {
      conferenceId,
      personId: tp("reviewer1.artistic").id,
      role: "reviewer",
      scope: [],
    });
    await w.act(cookies.chair, tp("author1").id);
    expect((await call(t.public, "GET", "/api/me", { cookie: cookies.chair })).json.roles).toEqual(
      [],
    );
    await w.back(cookies.chair);
    await w.act(cookies.chair, tp("reviewer1.artistic").id);
    expect(
      (await call(t.public, "GET", "/api/me", { cookie: cookies.chair })).json.roles,
    ).toMatchObject([{ conference: K, role: "reviewer", scope: [ARTISTIC] }]);
    expect(
      (await call(t.public, "GET", "/api/me", { cookie: cookies.chair })).json.roles,
    ).toHaveLength(1);
    await w.back(cookies.chair);
    // The People page lists the conference's people, and none of them: not even with those
    // rows, which the app never writes, is a test person one of the people the chairs manage.
    const peoplePage = await call(t.public, "GET", `/api/conferences/${K}/people`, {
      cookie: cookies.chair,
    });
    expect(peoplePage.status).toBe(200);
    expect(
      findLeaks(peoplePage.json, [TEST_PEOPLE_DOMAIN, "Test reviewer", "Test author"]),
    ).toEqual([]);
    await t.db.delete(conferenceRoles).where(
      inArray(
        conferenceRoles.personId,
        testPeople.map((p) => p.id),
      ),
    );
  });

  it("are made for a committee that is added later, at the next visit, on record", async () => {
    await w.setConfig((c) => {
      const artistic = c.reviewPools.find((p) => p.key === ARTISTIC);
      if (artistic) {
        c.reviewPools.push({
          ...structuredClone(artistic),
          key: "extra",
          name: { en: "Extra committee", es: "Comité extra", pt: "Comissão extra" },
        });
      }
    });
    const later = (await w.page(cookies.admin)).people as TestPerson[];
    expect(later.slice(6).map((p) => [p.key, p.name])).toEqual([
      ["reviewer1.extra", "Test reviewer 1 (Extra committee)"],
      ["reviewer2.extra", "Test reviewer 2 (Extra committee)"],
    ]);
    const made = await audits("test_people.created");
    expect(made).toHaveLength(2);
    expect(made.find((row) => row.actorPersonId === real.admin)?.details).toEqual({
      count: 2,
      keys: ["reviewer1.extra", "reviewer2.extra"],
    });
    // A committee the conference no longer has: its test reviewers are not listed, cannot be
    // acted as, and review for nobody.
    await w.setConfig((c) => {
      c.reviewPools = c.reviewPools.filter((p) => p.key !== "extra");
    });
    expect(((await w.page(cookies.chair)).people as TestPerson[]).map((p) => p.key)).toEqual(
      testPeople.map((p) => p.key),
    );
    expect((await w.act(cookies.chair, later[6]?.id ?? "")).status).toBe(404);
    // Mail that was kept for one of them is still shown and counted: what the page says will
    // go is what the reset removes.
    await enqueueMail(
      t.db,
      "review_reminder",
      { to: later[6]?.email ?? "", subject: "MARK-orphan-mail-KRAM", text: "kept" },
      NOW,
    );
    const withMail = await w.page(cookies.chair);
    expect(withMail.counts).toEqual({ proposals: 0, mail: 1 });
    expect(withMail.mail.items).toEqual([
      expect.objectContaining({
        to: later[6]?.email,
        toName: "Test reviewer 1 (Extra committee)",
        subject: "MARK-orphan-mail-KRAM",
      }),
    ]);
    expect((await w.reset(cookies.chair)).json).toMatchObject({ proposals: 0, mail: 1 });
    expect((await w.page(cookies.chair)).counts).toEqual({ proposals: 0, mail: 0 });
  });

  it("a test proposal takes test reviewers of its committee and nobody else, at once; a real one takes none of them", async () => {
    // The call is open: nothing real takes a reviewer yet.
    R = (await w.submitted(cookies.author, REAL_TITLE)).id;
    await w.act(cookies.chair, tp("author1").id);
    T = (await w.submitted(cookies.chair, TITLE)).id;
    await w.back(cookies.chair);

    const ofT = (await w.reviewersOf(cookies.chair, T)).json;
    expect(ofT).toMatchObject({ pool: SCIENTIFIC, needed: 3, takes: "yes", assigned: [] });
    expect(ofT.candidates.map((c: { personId: string }) => c.personId).sort()).toEqual(
      [tp("reviewer1.scientific").id, tp("reviewer2.scientific").id].sort(),
    );
    expect((await w.reviewersOf(cookies.chair, R)).json).toMatchObject({
      takes: "call_not_closed",
      candidates: [],
    });
    // Refused in the service, whatever the request says: a real reviewer of that committee,
    // the other committee's test reviewer, a test author. One answer for all.
    for (const id of [real.reviewer, tp("reviewer1.artistic").id, tp("author2").id, real.chair]) {
      const refused = await w.assign(cookies.chair, T, id);
      expect([refused.status, refused.json.error]).toEqual([409, "not_offered"]);
    }
    expect((await w.assign(cookies.chair, T, tp("reviewer1.scientific").id)).status).toBe(204);
    expect((await w.assign(cookies.chair, T, tp("reviewer1.scientific").id)).json.error).toBe(
      "already_assigned",
    );
    // Not an acting session's to do, nor a real reviewer's.
    await w.act(cookies.admin, tp("reviewer2.scientific").id);
    expect((await w.assign(cookies.admin, T, tp("reviewer2.scientific").id)).status).toBe(403);
    await w.back(cookies.admin);

    // The guard on anonymity reads no test assignment: the committee can still be opened.
    const opened = (c: ConferenceConfig) => {
      const pool = c.reviewPools.find((p) => p.key === SCIENTIFIC);
      if (pool) pool.blindMode = "open";
    };
    expect(await w.preview(cookies.chair, opened)).not.toContain("reviewers_assigned");

    // Once the call is closed the real proposal takes reviewers: real ones only.
    await w.setPhase("reviewing");
    const ofR = (await w.reviewersOf(cookies.chair, R)).json;
    expect(ofR.takes).toBe("yes");
    expect(ofR.candidates.map((c: { personId: string }) => c.personId)).toEqual([real.reviewer]);
    for (const p of testPeople) {
      const refused = await w.assign(cookies.chair, R, p.id);
      expect([p.key, refused.status, refused.json.error]).toEqual([p.key, 409, "not_offered"]);
    }
    expect((await w.assign(cookies.chair, R, real.reviewer)).status).toBe(204);
    // And with a real assignment, the same guard holds as it always did.
    expect(await w.preview(cookies.chair, opened)).toContain("reviewers_assigned");

    // The Assignments page and the People page count the real one, and know nothing of T.
    const assignmentsPage = (
      await call(t.public, "GET", `/api/conferences/${K}/assignments`, { cookie: cookies.chair })
    ).json;
    const scientific = assignmentsPage.pools.find((p: { key: string }) => p.key === SCIENTIFIC);
    expect(scientific).toMatchObject({ proposals: 1, short: 1 });
    expect(scientific.items.map((i: { id: string }) => i.id)).toEqual([R]);
    expect(findLeaks(assignmentsPage, [T, TITLE, "Test reviewer"])).toEqual([]);
    const peoplePage = (
      await call(t.public, "GET", `/api/conferences/${K}/people`, { cookie: cookies.chair })
    ).json;
    expect(findLeaks(peoplePage, [TEST_PEOPLE_DOMAIN, "Test reviewer"])).toEqual([]);
    // On record, under the chair.
    expect((await audits("assignment.made")).map((a) => [a.targetId, a.actorPersonId])).toEqual(
      expect.arrayContaining([
        [T, real.chair],
        [R, real.chair],
      ]),
    );
    await w.setPhase("cfp_open");
  });

  it("viewing as a test reviewer: the list, the proposal as the committee reads it, a draft, a sent review and a change, whatever the phase", async () => {
    // A committee that asks for one review: for a real proposal the first sent review would
    // then be told to the chairs.
    await w.setConfig((c) => {
      const pool = c.reviewPools.find((p) => p.key === SCIENTIFIC);
      if (pool) pool.reviewsPerSubmission = 1;
    });
    const chair = cookies.chair;
    await w.act(chair, tp("reviewer1.scientific").id);
    const mine = (await call(t.public, "GET", "/api/me/reviews", { cookie: chair })).json;
    expect(mine.conferences[0]).toMatchObject({
      open: true,
      counts: { sent: 0, draft: 0, notStarted: 1 },
      proposals: [{ submissionId: T, title: TITLE, status: "not_started" }],
    });
    // Anonymized, as the scientific committee reads: no name, no address, nobody's id.
    const read = await call(t.public, "GET", `/api/submissions/${T}`, { cookie: chair });
    expect(read.json).toMatchObject({ view: "reviewer", blindMode: "double", title: TITLE });
    expect(read.json.contributors).toBeUndefined();
    expect(
      findLeaks(read.json, ["Test author", TEST_PEOPLE_DOMAIN, tp("author1").id, "Real chair"]),
    ).toEqual([]);
    expect(findLeaks(read.json, [ABSTRACT_MARK])).toEqual([ABSTRACT_MARK]);
    // Nothing real is theirs: not the real proposal, though its reviewers can read by now.
    await w.setPhase("reviewing");
    expect((await call(t.public, "GET", `/api/submissions/${R}`, { cookie: chair })).status).toBe(
      404,
    );
    expect((await w.review(chair, R)).status).toBe(404);
    expect((await w.saveReview(chair, R, 0, true)).status).toBe(404);
    await w.setPhase("cfp_open");

    expect((await w.review(chair, T)).json).toMatchObject({
      status: "not_started",
      open: true,
      canDecline: true,
    });
    const draft = await w.saveReview(chair, T, 0, false);
    expect([draft.status, draft.json.status]).toEqual([200, "draft"]);
    const sent = await w.saveReview(chair, T, 1, true);
    expect([sent.status, sent.json.status]).toEqual([200, "sent"]);
    // In a phase after review, too: a test review is changed whenever the chair likes.
    await w.setPhase("deciding");
    const changed = await w.saveReview(chair, T, 2, true, `${REVIEW_MARK} changed`);
    expect([changed.status, changed.json.version]).toEqual([200, 3]);
    await w.back(chair);

    // Real reviewers are bound as before: the real one writes in `reviewing` only.
    expect((await w.saveReview(cookies.reviewer, R, 0, false)).json.error).toBe("not_reviewing");
    await w.setPhase("cfp_open");
    expect((await w.saveReview(cookies.reviewer, R, 0, false)).status).toBe(404);
    const realList = (await call(t.public, "GET", "/api/me/reviews", { cookie: cookies.reviewer }))
      .json;
    expect(realList.conferences).toEqual([]);
    // And a real reviewer has nothing of the test proposal, in any phase.
    for (const phase of ["reviewing", "cfp_open"]) {
      await w.setPhase(phase);
      const cookie = cookies.reviewer;
      expect((await call(t.public, "GET", `/api/submissions/${T}`, { cookie })).status).toBe(404);
      expect((await w.review(cookie, T)).status).toBe(404);
      expect((await w.saveReview(cookie, T, 0, true)).status).toBe(404);
    }

    // The chair reads the review on the test proposal's page, with who wrote it.
    const ofT = (await w.reviewersOf(chair, T)).json;
    expect(ofT.assigned).toHaveLength(1);
    expect(ofT.assigned[0]).toMatchObject({
      personId: tp("reviewer1.scientific").id,
      displayName: "Test reviewer 1 (Scientific committee)",
      review: { recommendation: "accept" },
    });
    expect(findLeaks(ofT, [`${REVIEW_MARK} changed`])).toEqual([`${REVIEW_MARK} changed`]);
    // A sent review keeps its reviewer, as for a real proposal.
    const removed = await call(
      t.public,
      "DELETE",
      `/api/conferences/${K}/assignments/submissions/${T}/reviewers/${tp("reviewer1.scientific").id}`,
      { cookie: chair, body: {} },
    );
    expect([removed.status, removed.json.error]).toEqual([409, "review_sent"]);
    // Its decision is recorded on this page too (step 3, test-decisions.test.ts), whatever
    // the phase, with this review beside it.
    const decision = await call(
      t.public,
      "GET",
      `/api/conferences/${K}/decisions/submissions/${T}`,
      { cookie: chair },
    );
    expect(decision.json).toMatchObject({ takes: "yes", reviews: { sent: 1 } });
    // Each write names the chair as the actor, and the test reviewer it acted as.
    const logged = await audits("review.sent");
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      actorKind: "human",
      actorPersonId: real.chair,
      targetId: T,
      details: { actingAs: tp("reviewer1.scientific").id },
    });
    // Nothing is to be told to a chair: the proposal has all the reviews its committee asks
    // for, and no notice of it was recorded.
    expect(await noticesOf("reviews_complete")).toEqual([]);
  });

  it("the guard on the review form reads no test review, and the format lock is the test proposal's own", async () => {
    // Narrowing the form: a criterion that the sent test review scored is taken away.
    const narrowed = (c: ConferenceConfig) => {
      c.reviewPools.find((p) => p.key === SCIENTIFIC)?.criteria.pop();
    };
    await w.setPhase("reviewing");
    const before = await w.preview(cookies.chair, narrowed);
    expect(before.filter((code) => code.startsWith("reviews_"))).toEqual([]);
    // A real review that was sent is what the guard is for, and still stops the change.
    const realSent = await w.saveReview(cookies.reviewer, R, 0, true);
    expect(realSent.status, JSON.stringify(realSent.json)).toBe(200);
    expect(await w.preview(cookies.chair, narrowed)).toContain("reviews_have_scores");
    // That real review completed a real proposal: the chairs are to be told of that one.
    expect((await noticesOf("reviews_complete")).map((n) => n.submissionId)).toEqual(
      expect.arrayContaining([R]),
    );
    expect((await noticesOf("reviews_complete")).every((n) => n.submissionId === R)).toBe(true);
    await w.setPhase("cfp_open");
    // A test proposal that has had a reviewer keeps its format, as a real one does: the rule
    // reads the proposal's own assignments, test data about test data.
    await w.act(cookies.chair, tp("author1").id);
    const own = await call(t.public, "GET", `/api/submissions/${T}`, { cookie: cookies.chair });
    const moved = await call(t.public, "PATCH", `/api/submissions/${T}`, {
      cookie: cookies.chair,
      body: { version: own.json.version, typeKey: "panel" },
    });
    expect(moved.status).toBe(422);
    expect(JSON.stringify(moved.json)).toContain("locked");
    // And its author is shown nothing of who reviews it, or of the review.
    expect(
      findLeaks(own.json, [tp("reviewer1.scientific").id, "Test reviewer", REVIEW_MARK]),
    ).toEqual([]);
    expect((await w.review(cookies.chair, T)).status).toBe(404);
    await w.back(cookies.chair);
  });

  it('"I cannot review this proposal": released, kept off it for a conflict, shown to the chair, and told to nobody', async () => {
    const second = tp("reviewer2.scientific");
    expect((await w.assign(cookies.chair, T, second.id)).status).toBe(204);
    await w.act(cookies.chair, second.id);
    const declined = await call(t.public, "POST", `/api/submissions/${T}/review/decline`, {
      cookie: cookies.chair,
      body: { reason: "conflict", note: "MARK-note-KRAM" },
    });
    expect(declined.status).toBe(204);
    // From then on they get of it what a stranger gets.
    expect(
      (await call(t.public, "GET", `/api/submissions/${T}`, { cookie: cookies.chair })).status,
    ).toBe(404);
    await w.back(cookies.chair);
    const ofT = (await w.reviewersOf(cookies.chair, T)).json;
    expect(ofT.declined).toHaveLength(1);
    expect(ofT.declined[0]).toMatchObject({
      personId: second.id,
      reason: "conflict",
      note: "MARK-note-KRAM",
    });
    // Never offered for it again, and refused if asked for all the same.
    expect(ofT.candidates).toEqual([]);
    expect((await w.assign(cookies.chair, T, second.id)).json.error).toBe("not_offered");
    // The chairs of a real proposal would be told; of this one, nobody is.
    expect(await noticesOf("declined")).toEqual([]);
    // The real proposal's page knows nothing of it.
    await w.setPhase("reviewing");
    expect((await w.reviewersOf(cookies.chair, R)).json.declined).toEqual([]);
    await w.setPhase("cfp_open");
  });

  it("in an archived conference a test reviewer has its reviews and its choices about emails, as in any phase; real people have no choices there, as before", async () => {
    await w.setPhase("archived");
    const chair = cookies.chair;
    const first = tp("reviewer1.scientific");
    const choicesOf = async (cookie: string) =>
      (await call(t.public, "GET", "/api/me/notifications", { cookie })).json.conferences;
    const choose = (cookie: string, body: Record<string, unknown>) =>
      call(t.public, "PUT", `/api/me/notifications/${K}`, { cookie, body });

    expect((await w.act(chair, first.id)).status).toBe(200);
    // The reviews are there, and can be changed: a test proposal is reviewed in any phase.
    const mine = (await call(t.public, "GET", "/api/me/reviews", { cookie: chair })).json;
    expect(mine.conferences).toHaveLength(1);
    expect(mine.conferences[0]).toMatchObject({
      open: true,
      proposals: [{ submissionId: T, status: "sent" }],
    });
    const own = (await w.review(chair, T)).json;
    expect(own).toMatchObject({ status: "sent", open: true });
    const changed = await w.saveReview(chair, T, own.version, true, `${REVIEW_MARK} changed`);
    expect(changed.status, JSON.stringify(changed.json)).toBe(200);
    // And so are the choices about the emails of those reviews: listed, and theirs to set.
    const listed = await choicesOf(chair);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      conference: { slug: K },
      reviewer: { assignments: "daily", reminder: true },
      chair: null,
    });
    const off = await choose(chair, { reminder: false });
    expect([off.status, off.json.reviewer]).toEqual([
      200,
      expect.objectContaining({ assignments: "daily", reminder: false }),
    ]);
    expect((await choicesOf(chair))[0].reviewer).toMatchObject({ reminder: false });
    // Put back as it began, for what follows.
    expect((await choose(chair, { reminder: true })).status).toBe(200);
    // A chair's choice is still not a test reviewer's to make.
    expect((await choose(chair, { chairNotices: "each" })).status).toBe(403);
    expect((await w.back(chair)).status).toBe(204);
    // A test author has no such choices, in this phase or any.
    await w.act(chair, tp("author1").id);
    expect(await choicesOf(chair)).toEqual([]);
    expect((await choose(chair, { reminder: false })).status).toBe(404);
    await w.back(chair);

    // Real people are held to the archived rule exactly as before: the real reviewer and both
    // chairs are listed nothing for this conference, and cannot set a choice there.
    for (const who of ["reviewer", "chair", "admin"] as const) {
      expect(await choicesOf(cookies[who]), who).toEqual([]);
      const refused = await choose(
        cookies[who],
        who === "reviewer" ? { reminder: false } : { chairNotices: "each" },
      );
      expect([who, refused.status, refused.json.error]).toEqual([who, 404, "not_found"]);
    }
    // And once it is no longer archived, they have their choices again.
    await w.setPhase("cfp_open");
    expect(await choicesOf(cookies.reviewer)).toHaveLength(1);
    expect((await choicesOf(cookies.chair))[0]).toMatchObject({ chair: { notices: "daily" } });
  });

  it("what is loaded for the real world holds nothing of the test one, and the other way round", async () => {
    const conference = await getConference(t.db, K);
    if (!conference) throw new Error("no conference");
    const testIds = testPeople.map((p) => p.id);
    const realWorld = await loadReviewersRecord(t.db, conference);
    const testWorld = await loadReviewersRecord(t.db, conference, "test");
    const ids = (rec: typeof realWorld) => ({
      proposals: rec.submissions.map((r) => r.submission.id),
      reviewers: rec.reviewers.map((r) => r.personId).sort(),
      reviews: rec.reviews.map((r) => r.submissionId),
      declines: rec.declines.map((d) => d.submissionId),
      profiles: rec.reviewerProfiles.length,
    });
    expect(ids(realWorld)).toEqual({
      proposals: [R],
      reviewers: [real.reviewer],
      reviews: [R],
      declines: [],
      profiles: 0,
    });
    expect(ids(testWorld)).toEqual({
      proposals: [T],
      reviewers: testPeople
        .filter((p) => p.kind === "reviewer")
        .map((p) => p.id)
        .sort(),
      reviews: [T],
      declines: [T],
      profiles: 0,
    });
    expect(findLeaks([...realWorld.people.keys()], testIds)).toEqual([]);
    // The two loaders the guards and the counts are given.
    expect((await loadSentReviews(t.db, conferenceId)).map((r) => r.submissionId)).toEqual([R]);
    expect((await loadSentReviews(t.db, conferenceId, "test")).map((r) => r.submissionId)).toEqual([
      T,
    ]);
    expect([...(await everAssigned(t.db, conferenceId))]).toEqual([R]);
  });

  it("what a test reviewer would be sent is kept, by their own choices; nothing about a test proposal is written to a chair", async () => {
    const first = tp("reviewer1.scientific");
    const second = tp("reviewer2.scientific");
    // Their own choices, set while acting: an email for each new assignment.
    await w.act(cookies.chair, first.id);
    const choices = (
      await call(t.public, "GET", "/api/me/notifications", { cookie: cookies.chair })
    ).json;
    expect(choices.conferences).toHaveLength(1);
    expect(choices.conferences[0]).toMatchObject({
      conference: { slug: K },
      reviewer: { assignments: "daily", reminder: true },
      chair: null,
    });
    const chosen = await call(t.public, "PUT", `/api/me/notifications/${K}`, {
      cookie: cookies.chair,
      body: { assignments: "each" },
    });
    expect(chosen.status).toBe(200);
    // A chair's choice is not theirs to make.
    const notTheirs = await call(t.public, "PUT", `/api/me/notifications/${K}`, {
      cookie: cookies.chair,
      body: { chairNotices: "each" },
    });
    expect(notTheirs.status).toBe(403);
    await w.back(cookies.chair);
    expect((await audits("person.email_choices_changed")).at(-1)).toMatchObject({
      actorPersonId: real.chair,
      targetId: first.id,
      details: { assignments: "each", actingAs: first.id },
    });

    // The job, while the call is still open: the test reviewer's new assignment is answered
    // at once, the real reviewer's waits for the conference to be in review as it always did.
    await runNotifications(t.deps);
    expect(await mailTo(first.email)).toEqual(["new_assignments"]);
    expect(await mailTo("tr-reviewer@example.org")).toEqual([]);
    // The one who gave the proposal back is told of nothing: it no longer holds for them.
    expect(await mailTo(second.email)).toEqual([]);
    // Kept, never sent.
    await deliverPending(t.db, t.deps.mail as MemoryTransport, { now: () => NOW });
    const sentTo = (t.deps.mail as MemoryTransport).sent.map((m) => m.to);
    expect(sentTo.filter((to) => isTestAddress(to))).toEqual([]);
    const kept = (await w.page(cookies.chair)).mail.items as {
      to: string;
      toName: string;
      kind: string;
    }[];
    expect(kept.filter((m) => m.kind === "new_assignments")).toEqual([
      expect.objectContaining({
        to: first.email,
        toName: "Test reviewer 1 (Scientific committee)",
      }),
    ]);

    // The reminder. Another test proposal, with a review still to send; the real reviewer's
    // review of R is sent, so only the test reviewer has one outstanding.
    await w.act(cookies.chair, tp("author2").id);
    const T2 = (await w.submitted(cookies.chair, `${TITLE} two`)).id;
    await w.back(cookies.chair);
    expect((await w.assign(cookies.chair, T2, second.id)).status).toBe(204);
    await w.setPhase("reviewing");
    const due = new Date(NOW.getTime() + 45 * DAY);
    await w.setConfig((c) => {
      c.deadlines.reviewsDue = due.toISOString();
    });
    t.setNow(new Date(due.getTime() - DAY));
    await runNotifications(t.deps);
    expect(await mailTo(second.email)).toContain("review_reminder");
    expect((await mailTo(first.email)).filter((kind) => kind === "review_reminder")).toEqual([]);
    expect(await mailTo("tr-reviewer@example.org")).not.toContain("review_reminder");
    expect((await audits("review_reminder.sent")).at(-1)?.details).toMatchObject({
      reminded: 0,
      test: 1,
    });
    // No chair was written to about either test proposal: what the chairs got is about R.
    const toChairs = await t.db
      .select()
      .from(outbox)
      .where(inArray(outbox.toEmail, ["tr-chair@example.org", "tr-admin@example.org"]));
    expect(toChairs.map((m) => m.kind).filter((kind) => kind === "reviewer_declined")).toEqual([]);
    expect(findLeaks(toChairs, [TITLE, T, T2, "Test reviewer"])).toEqual([]);
    const pending = await t.db
      .select()
      .from(notifications)
      .where(inArray(notifications.submissionId, [T, T2]));
    expect(pending.every((n) => n.kind === "assigned")).toBe(true);
    expect(pending.every((n) => [first.id, second.id].includes(n.personId))).toBe(true);
    await deliverPending(t.db, t.deps.mail as MemoryTransport, { now: () => NOW });
    expect(
      (t.deps.mail as MemoryTransport).sent.map((m) => m.to).filter((to) => isTestAddress(to)),
    ).toEqual([]);
    t.setNow(NOW);
    await w.setPhase("cfp_open");
  });

  it("the reset removes the assignments, releases, reviews, conflicts, notices and choices, and nothing real", async () => {
    const testIds = testPeople.map((p) => p.id);
    const proposals = (
      await t.db.select({ id: submissions.id }).from(submissions).where(eq(submissions.test, true))
    ).map((r) => r.id);
    expect(proposals.length).toBe(2);
    // Every table that names a proposal: the database is asked which, so one added later is
    // looked at too.
    const tables = (
      (await t.db.execute(
        sql`select table_name from information_schema.columns where table_schema = 'public' and column_name = 'submission_id' order by table_name`,
      )) as unknown as { rows: { table_name: string }[] }
    ).rows.map((r) => r.table_name);
    expect(tables).toEqual(
      expect.arrayContaining([
        "assignments",
        "assignment_releases",
        "reviews",
        "notifications",
        "conflicts",
      ]),
    );
    const naming = async () => {
      const found: Record<string, number> = {};
      for (const table of tables) {
        const res = (await t.db.execute(
          sql`select count(*)::int as n from ${sql.identifier(table)} where submission_id in (${sql.join(
            proposals.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})`,
        )) as unknown as { rows: { n: number }[] };
        if (res.rows[0]?.n) found[table] = res.rows[0].n;
      }
      return found;
    };
    // Before: each of them holds something of the test proposals.
    expect(Object.keys(await naming()).sort()).toEqual(
      [
        "assignment_releases",
        "assignments",
        "conflicts",
        "contribution_entries",
        "contributions",
        "invitation_sends",
        "notifications",
        "reviews",
      ]
        .filter((name) => name !== "invitation_sends")
        .sort(),
    );
    expect(
      (
        await t.db
          .select()
          .from(notificationChoices)
          .where(inArray(notificationChoices.personId, testIds))
      ).length,
    ).toBe(1);
    const realBefore = {
      assignments: (await t.db.select().from(assignments).where(eq(assignments.submissionId, R)))
        .length,
      reviews: (await t.db.select().from(reviews).where(eq(reviews.submissionId, R))).length,
    };
    expect(realBefore).toEqual({ assignments: 1, reviews: 1 });
    // A reviewer who gave their test reviewer another name while acting.
    await t.db
      .update(people)
      .set({ displayName: "Renamed" })
      .where(eq(people.id, tp("reviewer1.scientific").id));

    const done = await w.reset(cookies.chair);
    expect(done.status).toBe(200);
    expect(done.json).toMatchObject({ proposals: 2, people: 0 });

    expect(await naming()).toEqual({});
    for (const table of [assignments, reviews] as const) {
      expect(
        (await t.db.select().from(table).where(inArray(table.reviewerId, testIds))).length,
      ).toBe(0);
    }
    expect(
      (
        await t.db
          .select()
          .from(assignmentReleases)
          .where(inArray(assignmentReleases.reviewerId, testIds))
      ).length,
    ).toBe(0);
    expect(
      (await t.db.select().from(conflicts).where(inArray(conflicts.personId, testIds))).length,
    ).toBe(0);
    expect(
      (await t.db.select().from(notifications).where(inArray(notifications.personId, testIds)))
        .length,
    ).toBe(0);
    // Their choices are the defaults again, and their names what they began with.
    expect(
      (
        await t.db
          .select()
          .from(notificationChoices)
          .where(inArray(notificationChoices.personId, testIds))
      ).length,
    ).toBe(0);
    const after = await w.page(cookies.chair);
    expect(after.counts).toEqual({ proposals: 0, mail: 0 });
    expect((after.people as TestPerson[]).map((p) => [p.id, p.name])).toEqual(
      testPeople.map((p) => [p.id, p.name]),
    );
    // Nothing real went with it.
    expect({
      assignments: (await t.db.select().from(assignments).where(eq(assignments.submissionId, R)))
        .length,
      reviews: (await t.db.select().from(reviews).where(eq(reviews.submissionId, R))).length,
    }).toEqual(realBefore);
    expect((await t.db.select().from(submissions).where(eq(submissions.id, R))).length).toBe(1);
  });

  it("the command line's reset removes the test reviewers too, with what they reviewed", async () => {
    await w.act(cookies.chair, tp("author1").id);
    const again = (await w.submitted(cookies.chair, `${TITLE} three`)).id;
    await w.back(cookies.chair);
    const first = tp("reviewer1.scientific");
    expect((await w.assign(cookies.chair, again, first.id)).status).toBe(204);
    expect((await w.assign(cookies.chair, again, tp("reviewer2.scientific").id)).status).toBe(204);
    await w.act(cookies.chair, first.id);
    expect((await w.saveReview(cookies.chair, again, 0, true)).status).toBe(200);
    await w.back(cookies.chair);
    await w.act(cookies.chair, tp("reviewer2.scientific").id);
    expect(
      (
        await call(t.public, "POST", `/api/submissions/${again}/review/decline`, {
          cookie: cookies.chair,
          body: { reason: "time" },
        })
      ).status,
    ).toBe(204);
    const lines: string[] = [];
    const done = await runCli(["reset-test-data", K], {
      db: t.db,
      env: { NODE_ENV: "development" },
      migrate: async () => {},
      user: "tester",
      out: {
        log: (...a) => lines.push(a.join(" ")),
        error: (...a) => lines.push(a.join(" ")),
        table: () => {},
      },
    });
    expect(done, lines.join("\n")).toBe(0);
    // Six that are listed, and the two of the committee that was removed again.
    expect(lines.join("\n")).toMatch(/removed 1 test proposals, \d+ kept emails and 8 test people/);
    expect(
      (
        await t.db
          .select()
          .from(people)
          .where(like(people.email, `%@${TEST_PEOPLE_DOMAIN}`))
      ).length,
    ).toBe(0);
    expect((await t.db.select().from(reviews).where(eq(reviews.submissionId, again))).length).toBe(
      0,
    );
    // The session that was acting is the chair's own again.
    const me = (await call(t.public, "GET", "/api/me", { cookie: cookies.chair })).json;
    expect(me).toMatchObject({ acting: null, roles: [{ conference: K, role: "chair" }] });
    // The real review and its assignment are as they were.
    expect((await t.db.select().from(reviews).where(eq(reviews.submissionId, R))).length).toBe(1);
  });
});

/*
 * PGlite runs one statement at a time, so nothing above can show what happens when two requests
 * meet. On Postgres (TEST_DATABASE_URL, as for test-people.test.ts) they really do run at once:
 *   docker run --rm -d --name elochair-test-reviewers -e POSTGRES_PASSWORD=people \
 *     -p 127.0.0.1:8296:5432 postgres:16
 *   TEST_DATABASE_URL=postgres://postgres:people@127.0.0.1:8296/postgres \
 *     npx vitest run apps/server/src/test-reviewers.test.ts
 */
describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "on Postgres, test reviews and requests made at the same moment",
  () => {
    let pg: TestApp;
    const run = Date.now();
    const slug = `tr-pg-${run}`;
    const p = world(() => pg, slug);
    let pgConference: string;
    let chair: string;
    let other: string;
    let pgPeople: TestPerson[];
    const one = (key: string) => pgPeople.find((x) => x.key === key) as TestPerson;

    beforeAll(async () => {
      pg = await makeTestApp({}, { databaseUrl: process.env.TEST_DATABASE_URL });
      pg.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
      pg.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
      pgConference = (await seedTestCall(pg.db, { slug, now: NOW })).conferenceId;
      const cookiesOf = async (who: string) => {
        const email = `tr-pg-${run}-${who}@example.org`;
        const cookie = await signIn(pg, email);
        await grantRole(pg.db, {
          conferenceId: pgConference,
          personId: await personId(pg, email),
          role: "chair",
        });
        return cookie;
      };
      chair = await cookiesOf("chair");
      other = await cookiesOf("other");
      pgPeople = (await p.page(chair)).people;
    }, 120_000);
    afterAll(() => pg.close());

    it("a reset while a test review is being sent: the review is sent and removed, or finds no proposal", async () => {
      const reviewer = one("reviewer1.scientific");
      const outcomes = new Set<number>();
      for (let i = 0; i < 6; i++) {
        await p.act(chair, one("author1").id);
        const { id } = await p.submitted(chair, `${TITLE} race ${i}`);
        await p.back(chair);
        expect((await p.assign(other, id, reviewer.id)).status).toBe(204);
        await p.act(chair, reviewer.id);
        const [sent, reset] = await Promise.all([p.saveReview(chair, id, 0, true), p.reset(other)]);
        await p.back(chair);
        expect(reset.status, JSON.stringify(reset.json)).toBe(200);
        // Wholly before the reset (sent, then removed with the proposal) or wholly after it.
        expect([200, 404]).toContain(sent.status);
        outcomes.add(sent.status);
        const left = await pg.db
          .select({ id: submissions.id })
          .from(submissions)
          .where(and(eq(submissions.conferenceId, pgConference), eq(submissions.test, true)));
        expect(left).toEqual([]);
        expect(
          (await pg.db.select().from(reviews).where(eq(reviews.conferenceId, pgConference))).length,
        ).toBe(0);
        expect(
          (await pg.db.select().from(assignments).where(eq(assignments.conferenceId, pgConference)))
            .length,
        ).toBe(0);
      }
      expect(outcomes.size).toBeGreaterThan(0);
    }, 120_000);

    it("an assignment while the test proposal is withdrawn: made before it, or refused after it", async () => {
      const reviewer = one("reviewer2.scientific");
      for (let i = 0; i < 6; i++) {
        await p.act(chair, one("author2").id);
        const made = await p.submitted(chair, `${TITLE} withdrawn ${i}`);
        const own = await call(pg.public, "GET", `/api/submissions/${made.id}`, { cookie: chair });
        const [assigned, withdrawn] = await Promise.all([
          p.assign(other, made.id, reviewer.id),
          call(pg.public, "POST", `/api/submissions/${made.id}/withdraw`, {
            cookie: chair,
            body: { version: own.json.version },
          }),
        ]);
        await p.back(chair);
        expect(withdrawn.status, JSON.stringify(withdrawn.json)).toBe(200);
        // One wholly before the other: an assignment to a proposal still under consideration,
        // or the refusal a withdrawn proposal gives. Never a reviewer who reads it afterwards.
        if (assigned.status !== 204) {
          expect([assigned.status, assigned.json.error]).toEqual([409, "not_under_consideration"]);
        }
        await p.act(chair, reviewer.id);
        expect(
          (await call(pg.public, "GET", `/api/submissions/${made.id}`, { cookie: chair })).status,
        ).toBe(404);
        const mine = (await call(pg.public, "GET", "/api/me/reviews", { cookie: chair })).json;
        expect(mine.conferences[0]?.proposals ?? []).toEqual([]);
        await p.back(chair);
      }
      expect((await p.reset(chair)).status).toBe(200);
    }, 120_000);
  },
);
