import { findLeaks } from "@elochair/policy/testing";
import { isTestAddress, TEST_PEOPLE_DOMAIN } from "@elochair/schema";
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCli } from "./cli";
import {
  auditLog,
  conferences,
  contributions,
  decisions,
  outbox,
  people,
  submissions,
} from "./db/schema";
import { fixtureCall, seedTestCall } from "./fixtures";
import { deliverPending, type MemoryTransport } from "./mail";
import { RateLimiter } from "./ratelimit";
import { getConference, grantRole, loadDecisions } from "./repo";
import { loadDecisionsRecord } from "./services/decisions";
import { call, makeTestApp, personId, signIn, type TestApp } from "./testkit";

/*
 * Decisions on test proposals (spec 04, step 3): recorded on the test proposal's page whatever
 * the phase; sent in a step of their own, from "Test users", by the real send's code with the
 * test world as its input; what the test authors are told is kept and shown, and nothing real
 * is touched or told. Each rule of the spec has a test here that fails without it.
 *
 * The tests run in order and share one conference: each begins where the one before ended.
 */

const NOW = new Date("2027-02-01T12:00:00Z");
const AGREEMENTS = fixtureCall.agreements?.map((a) => ({ key: a.key, version: a.version })) ?? [];
const words = (n: number, w = "verse") => Array.from({ length: n }, () => w).join(" ");
const TITLE = "MARK-decided-test-proposal-KRAM";
const REAL_TITLE = "MARK-real-proposal-KRAM";
const REVIEW_MARK = "MARK-test-review-words-KRAM";
const REAL_REVIEW = "MARK-real-review-words-KRAM";
const SCIENTIFIC = "scientific";
const CRITERIA = (fixtureCall.reviewPools.find((p) => p.key === SCIENTIFIC)?.criteria ?? []).map(
  (c) => c.key,
);
const KINDS = ["decision_accepted", "decision_waitlisted", "decision_rejected"];

type TestPerson = { id: string; key: string; kind: string; name: string; email: string };
type Summary = {
  canSend: boolean;
  accepted: number;
  waitlisted: number;
  rejected: number;
  people: number;
  undecided: number;
  dropped: number;
  token: string;
};

/** Everything a run of these tests needs of one app: the PGlite one above, a Postgres one below. */
function world(app: () => TestApp, slug: string) {
  const api = (rest: string) => `/api/conferences/${slug}${rest}`;
  const get = (cookie: string, path: string) => call(app().public, "GET", path, { cookie });
  const post = (cookie: string, path: string, body: unknown = {}) =>
    call(app().public, "POST", path, { cookie, body });
  const w = {
    get,
    post,
    page: async (cookie: string) => (await get(cookie, api("/test-people"))).json,
    act: (cookie: string, id: string) => post(cookie, api(`/test-people/${id}/act`)),
    back: (cookie: string) => post(cookie, "/api/me/acting/end"),
    reset: (cookie: string) => post(cookie, api("/test-people/reset")),
    /** Start and fill a talk as whoever the cookie is; returns its id. */
    drafted: async (cookie: string, title: string) => {
      const made = await post(cookie, api("/submissions"), {
        typeKey: "talk",
        language: "en",
        participationMode: "in_person",
      });
      expect(made.status, JSON.stringify(made.json)).toBe(201);
      const filled = await call(app().public, "PATCH", `/api/submissions/${made.json.id}`, {
        cookie,
        body: { version: made.json.version, title, abstract: words(260) },
      });
      expect(filled.status, JSON.stringify(filled.json)).toBe(200);
      return made.json.id as string;
    },
    versionOf: async (cookie: string, id: string) =>
      (await get(cookie, `/api/submissions/${id}`)).json.version as number,
    sendIn: async (cookie: string, id: string) => {
      const sent = await post(cookie, `/api/submissions/${id}/submit`, {
        version: await w.versionOf(cookie, id),
        acceptedAgreements: AGREEMENTS,
      });
      expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    },
    submitted: async (cookie: string, title: string) => {
      const id = await w.drafted(cookie, title);
      await w.sendIn(cookie, id);
      return id;
    },
    assign: (cookie: string, id: string, reviewerId: string) =>
      post(cookie, api(`/assignments/submissions/${id}/reviewers`), { reviewerId }),
    sendReview: (cookie: string, id: string, comments: string) =>
      call(app().public, "PUT", `/api/submissions/${id}/review`, {
        cookie,
        body: {
          version: 0,
          send: true,
          scores: Object.fromEntries(CRITERIA.map((key) => [key, 4])),
          comments: `${comments} ${words(40, "sound")}`,
          chairNote: "MARK-note-for-the-chairs-KRAM",
          recommendation: "accept",
        },
      }),
    /** The Decision section of a proposal's page. */
    decision: (cookie: string, id: string) => get(cookie, api(`/decisions/submissions/${id}`)),
    record: (cookie: string, id: string, outcome: string) =>
      call(app().public, "PUT", api(`/decisions/submissions/${id}`), { cookie, body: { outcome } }),
    takeBack: (cookie: string, id: string) =>
      call(app().public, "DELETE", api(`/decisions/submissions/${id}`), { cookie, body: {} }),
    /** The real send (the Decisions page) and the test send ("Test users"). */
    realConfirmation: async (cookie: string) =>
      (await get(cookie, api("/decisions/send"))).json as Summary,
    realSend: (cookie: string, token: string) => post(cookie, api("/decisions/send"), { token }),
    testConfirmation: async (cookie: string) =>
      (await get(cookie, api("/test-people/decisions"))).json as Summary,
    testSend: (cookie: string, token: string) =>
      post(cookie, api("/test-people/decisions/send"), { token }),
    /** What the proposal's own people read of its decision. */
    told: (cookie: string, id: string) => get(cookie, `/api/submissions/${id}/decision`),
    setPhase: (phase: string) =>
      app().db.update(conferences).set({ phase }).where(eq(conferences.slug, slug)),
    statusOf: async (id: string) =>
      (await app().db.select().from(submissions).where(eq(submissions.id, id)))[0]?.status,
    decisionsOf: (id: string) =>
      app().db.select().from(decisions).where(eq(decisions.submissionId, id)),
    /** Mail about a decision, by address: what kind, in the order it was written. */
    decisionMail: async () =>
      (await app().db.select().from(outbox).where(inArray(outbox.kind, KINDS))).map((m) => ({
        to: m.toEmail,
        kind: m.kind,
        text: m.bodyText,
      })),
  };
  return w;
}

const K = "td-call";
let t: TestApp;
const w = world(() => t, K);
let conferenceId: string;
type Who = "chair" | "admin" | "reviewer" | "author";
const cookies = {} as Record<Who, string>;
const real = {} as Record<Who, string>;
let testPeople: TestPerson[];
const tp = (key: string) => testPeople.find((p) => p.key === key) as TestPerson;
/** T: by test author 1 with test author 2 as a confirmed co-author, reviewed. T2: by test author 1. R: real. */
let T: string;
let T2: string;
let R: string;
const audits = async (action: string) =>
  t.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.action, action), eq(auditLog.conferenceId, conferenceId)));

beforeAll(async () => {
  t = await makeTestApp();
  t.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
  t.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
  conferenceId = (await seedTestCall(t.db, { slug: K, now: NOW })).conferenceId;
  for (const who of ["chair", "admin", "reviewer", "author"] as Who[]) {
    cookies[who] = await signIn(t, `td-${who}@example.org`);
    real[who] = await personId(t, `td-${who}@example.org`);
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
  const chair = cookies.chair;
  // The real proposal, while the call is open.
  R = await w.submitted(cookies.author, REAL_TITLE);
  // The test proposal: test author 1's, with test author 2 invited and confirmed, sent in.
  await w.act(chair, tp("author1").id);
  T = await w.drafted(chair, TITLE);
  const invited = await w.post(chair, `/api/submissions/${T}/contributors`, {
    version: await w.versionOf(chair, T),
    email: tp("author2").email,
    role: "coauthor",
    lang: "en",
  });
  expect(invited.status, JSON.stringify(invited.json)).toBe(201);
  await w.back(chair);
  await w.act(chair, tp("author2").id);
  const yes = await w.post(chair, `/api/me/invitations/${T}/answer`, {
    answer: "confirm",
    acceptedAgreements: AGREEMENTS,
  });
  expect(yes.status, JSON.stringify(yes.json)).toBe(200);
  await w.back(chair);
  await w.act(chair, tp("author1").id);
  await w.sendIn(chair, T);
  T2 = await w.submitted(chair, `${TITLE} two`);
  await w.back(chair);
  // One test review of T, sent, with comments for the authors.
  expect((await w.assign(chair, T, tp("reviewer1.scientific").id)).status).toBe(204);
  await w.act(chair, tp("reviewer1.scientific").id);
  expect((await w.sendReview(chair, T, REVIEW_MARK)).status).toBe(200);
  await w.back(chair);
}, 120_000);
afterAll(() => t.close());

describe("decisions on test proposals", () => {
  it("are recorded, changed and taken back on the test proposal's page, whatever the phase, and tell nobody", async () => {
    const chair = cookies.chair;
    const mailBefore = (await t.db.select().from(outbox)).length;
    // The call is open: no real proposal takes a decision, and none can be sent.
    expect((await w.decision(chair, R)).json).toMatchObject({
      takes: "not_in_review",
      canSend: false,
    });
    expect((await w.record(chair, R, "accepted")).json.error).toBe("not_in_review");
    // The test proposal takes one now, with its test reviews beside it.
    expect((await w.decision(chair, T)).json).toMatchObject({
      takes: "yes",
      outcomes: ["accepted", "waitlisted", "rejected"],
      recorded: null,
      told: null,
      reviews: { sent: 1, recommendations: { accept: 1 } },
      canSend: true,
    });
    expect((await w.record(chair, T, "waitlisted")).status).toBe(204);
    expect((await w.record(chair, T, "rejected")).status).toBe(204);
    expect((await w.decision(chair, T)).json.recorded).toMatchObject({ outcome: "rejected" });
    expect((await w.takeBack(chair, T)).status).toBe(204);
    expect((await w.takeBack(chair, T)).json.error).toBe("no_decision");
    expect((await w.record(chair, T, "accepted")).status).toBe(204);
    // In every phase, an archived one too.
    for (const phase of ["draft", "reviewing", "confirming", "archived", "cfp_open"]) {
      await w.setPhase(phase);
      expect((await w.decision(chair, T)).json, phase).toMatchObject({
        takes: "yes",
        canSend: true,
      });
      expect((await w.record(chair, T, "accepted")).status, phase).toBe(204);
    }
    // On record, under the chair; and nobody was told: no email, and the proposal is as it was.
    expect((await audits("decision.recorded")).map((a) => [a.targetId, a.actorPersonId])).toEqual([
      [T, real.chair],
      [T, real.chair],
    ]);
    expect((await t.db.select().from(outbox)).length).toBe(mailBefore);
    expect(await w.statusOf(T)).toBe("submitted");
    // Not an acting session's to do: it is the test person, who chairs nothing.
    await w.act(cookies.admin, tp("author1").id);
    expect((await w.decision(cookies.admin, T)).status).toBe(403);
    expect((await w.record(cookies.admin, T, "rejected")).status).toBe(403);
    expect((await w.get(cookies.admin, `/api/conferences/${K}/test-people/decisions`)).status).toBe(
      403,
    );
    await w.back(cookies.admin);
    // Nor a real reviewer's, a real author's, or a draft's: one answer for all.
    for (const who of ["reviewer", "author"] as const) {
      expect((await w.decision(cookies[who], T)).status).toBe(403);
    }
    await w.act(chair, tp("author2").id);
    const draft = await w.drafted(chair, `${TITLE} draft`);
    await w.back(chair);
    expect((await w.record(chair, draft, "accepted")).status).toBe(404);
    await w.act(chair, tp("author2").id);
    expect(
      (
        await call(t.public, "DELETE", `/api/submissions/${draft}`, {
          cookie: chair,
          body: { version: await w.versionOf(chair, draft) },
        })
      ).status,
    ).toBeLessThan(300);
    await w.back(chair);
  });

  it("the real send never counts, lists, drops or sends a test decision, and neither send takes the other's token", async () => {
    const chair = cookies.chair;
    // T's "accepted" is waiting. In review, a real reviewer reviews R and a chair decides it.
    await w.setPhase("reviewing");
    expect((await w.assign(chair, R, real.reviewer)).status).toBe(204);
    expect((await w.sendReview(cookies.reviewer, R, REAL_REVIEW)).status).toBe(200);
    await w.setPhase("deciding");
    // Before anything real is recorded: the real confirmation has nothing to send.
    const empty = await w.realConfirmation(chair);
    expect(empty).toMatchObject({
      canSend: true,
      accepted: 0,
      waitlisted: 0,
      rejected: 0,
      people: 0,
      undecided: 1,
      dropped: 0,
    });
    const test = await w.testConfirmation(chair);
    expect(test).toMatchObject({
      canSend: true,
      accepted: 1,
      waitlisted: 0,
      rejected: 0,
      // Test author 1 and the confirmed test author 2.
      people: 2,
      // T2 was sent in and has no decision.
      undecided: 1,
      dropped: 0,
    });
    expect(test.token).not.toBe(empty.token);
    // The real send with nothing real to send: nothing, whichever token it is given. The test
    // decision is neither sent nor dropped by it: it is still waiting.
    expect((await w.realSend(chair, empty.token)).json.error).toBe("nothing_to_send");
    const crossed = await w.realSend(chair, test.token);
    expect([crossed.status, crossed.json.error]).toEqual([409, "stale"]);
    expect(crossed.json.summary).toMatchObject({ accepted: 0, people: 0, dropped: 0 });
    expect((await w.decisionsOf(T)).map((d) => [d.outcome, d.sentAt])).toEqual([
      ["accepted", null],
    ]);
    expect(await w.statusOf(T)).toBe("submitted");
    // And the test send refuses the real send's token.
    const back = await w.testSend(chair, empty.token);
    expect([back.status, back.json.error]).toEqual([409, "stale"]);
    expect(await w.statusOf(T)).toBe("submitted");

    // The Decisions page, the export and the loaders hold the real proposal and nothing of T.
    const page = (await w.get(chair, `/api/conferences/${K}/decisions`)).json;
    const pool = page.pools.find((p: { key: string }) => p.key === SCIENTIFIC);
    expect(pool).toMatchObject({ proposals: 1, undecided: 1 });
    expect(pool.items.map((i: { id: string }) => i.id)).toEqual([R]);
    expect(findLeaks(page, [T, T2, TITLE])).toEqual([]);
    const csv = await w.get(chair, `/api/conferences/${K}/submissions.csv`);
    expect(findLeaks(String(csv.json), [TITLE, T])).toEqual([]);
    const conference = await getConference(t.db, K);
    if (!conference) throw new Error("no conference");
    expect((await loadDecisions(t.db, conferenceId)).map((d) => d.submissionId)).toEqual([]);
    expect(
      (await loadDecisions(t.db, conferenceId, undefined, "test")).map((d) => d.submissionId),
    ).toEqual([T]);
    const ids = (rec: Awaited<ReturnType<typeof loadDecisionsRecord>>) => ({
      proposals: rec.submissions.map((s) => s.submission.id).sort(),
      decisions: rec.decisions.map((d) => d.submissionId),
      reviews: rec.reviews.map((r) => r.submissionId),
    });
    expect(ids(await loadDecisionsRecord(t.db, conference))).toEqual({
      proposals: [R],
      decisions: [],
      reviews: [R],
    });
    expect(ids(await loadDecisionsRecord(t.db, conference, undefined, "test"))).toEqual({
      proposals: [T, T2].sort(),
      decisions: [T],
      reviews: [T],
    });

    // Now a real decision is recorded and sent: the real send sends that one, and only that.
    expect((await w.record(chair, R, "rejected")).status).toBe(204);
    const one = await w.realConfirmation(chair);
    expect(one).toMatchObject({ accepted: 0, rejected: 1, people: 1, undecided: 0, dropped: 0 });
    // The test confirmation is as it was: its numbers and its token do not move with it.
    expect(await w.testConfirmation(chair)).toMatchObject({
      accepted: 1,
      people: 2,
      token: test.token,
    });
    const sent = await w.realSend(chair, one.token);
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    expect(await w.statusOf(R)).toBe("rejected");
    expect(await w.statusOf(T)).toBe("submitted");
    expect((await w.decisionsOf(T)).map((d) => d.sentAt)).toEqual([null]);
    const mail = await w.decisionMail();
    expect(mail.map((m) => [m.to, m.kind])).toEqual([
      ["td-author@example.org", "decision_rejected"],
    ]);
    expect(findLeaks(mail, [TITLE, REVIEW_MARK])).toEqual([]);
    await w.setPhase("cfp_open");
  });

  it('"Send the test decisions" sends them once, whatever the phase, to the test people and to nobody real', async () => {
    const chair = cookies.chair;
    // A decision whose test proposal was withdrawn since is not sent, and said so.
    expect((await w.record(chair, T2, "rejected")).status).toBe(204);
    await w.act(chair, tp("author1").id);
    const withdrawn = await w.post(chair, `/api/submissions/${T2}/withdraw`, {
      version: await w.versionOf(chair, T2),
    });
    expect(withdrawn.status, JSON.stringify(withdrawn.json)).toBe(200);
    await w.back(chair);
    const realMail = (await t.db.select().from(outbox)).filter(
      (m) => !isTestAddress(m.toEmail),
    ).length;
    const before = await w.testConfirmation(chair);
    expect(before).toMatchObject({
      canSend: true,
      accepted: 1,
      rejected: 0,
      people: 2,
      undecided: 0,
      dropped: 1,
    });
    // What was confirmed is what is sent: a decision changed since is another plan.
    expect((await w.record(chair, T, "waitlisted")).status).toBe(204);
    const stale = await w.testSend(chair, before.token);
    expect([stale.status, stale.json.error]).toEqual([409, "stale"]);
    expect(stale.json.summary).toMatchObject({ accepted: 0, waitlisted: 1, dropped: 1 });
    expect((await w.record(chair, T, "accepted")).status).toBe(204);
    const confirmed = await w.testConfirmation(chair);
    expect(confirmed.token).toBe(before.token);
    // Two chairs press: it is sent once.
    const first = await w.testSend(chair, confirmed.token);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.json).toMatchObject({ accepted: 1, people: 2, dropped: 1 });
    const second = await w.testSend(cookies.admin, confirmed.token);
    expect([second.status, second.json.error]).toEqual([409, "stale"]);

    // The proposal is what was decided, and its decision is sent with the reviewers' comments.
    expect(await w.statusOf(T)).toBe("accepted");
    const [row] = await w.decisionsOf(T);
    expect(row).toMatchObject({ outcome: "accepted", sentByPersonId: real.chair });
    expect(row?.sentAt).not.toBeNull();
    expect(row?.comments).toEqual([expect.stringContaining(REVIEW_MARK)]);
    // The withdrawn one's was dropped, on record, and its proposal is as it was.
    expect(await w.decisionsOf(T2)).toEqual([]);
    expect(await w.statusOf(T2)).toBe("withdrawn");
    expect((await audits("decision.dropped")).map((a) => a.targetId)).toEqual([T2]);
    expect((await audits("decision.sent")).map((a) => [a.targetId, a.actorPersonId])).toEqual(
      expect.arrayContaining([[T, real.chair]]),
    );

    // One email for each of its confirmed people, with the comments quoted as real ones are:
    // under a number, with no name, no score, no note for the chairs and no recommendation.
    const mail = (await w.decisionMail()).filter((m) => isTestAddress(m.to));
    expect(mail.map((m) => [m.to, m.kind]).sort()).toEqual(
      [
        [tp("author1").email, "decision_accepted"],
        [tp("author2").email, "decision_accepted"],
      ].sort(),
    );
    for (const m of mail) {
      expect(findLeaks(m.text, [TITLE, REVIEW_MARK, "Reviewer 1"])).toEqual([
        TITLE,
        REVIEW_MARK,
        "Reviewer 1",
      ]);
      expect(
        findLeaks(m.text, ["Test reviewer", "MARK-note-for-the-chairs-KRAM", TEST_PEOPLE_DOMAIN]),
      ).toEqual([]);
    }
    // Kept, never handed to the mail system; and nothing was written to a real address.
    await deliverPending(t.db, t.deps.mail as MemoryTransport, { now: () => NOW });
    expect((t.deps.mail as MemoryTransport).sent.filter((m) => isTestAddress(m.to))).toEqual([]);
    expect((await t.db.select().from(outbox)).filter((m) => !isTestAddress(m.toEmail)).length).toBe(
      realMail,
    );
    const kept = (await w.page(chair)).mail.items as { to: string; kind: string; toName: string }[];
    expect(
      kept
        .filter((m) => m.kind === "decision_accepted")
        .map((m) => m.toName)
        .sort(),
    ).toEqual(["Test author 1", "Test author 2"]);
    // Nothing real moved: the real proposal, its decision, and the real confirmation.
    expect(await w.statusOf(R)).toBe("rejected");
    expect((await w.decisionsOf(R)).length).toBe(1);
    // Accept is final in the app, for a test proposal as for a real one.
    expect((await w.record(chair, T, "rejected")).json.error).toBe("decided");
    expect((await w.decision(chair, T)).json).toMatchObject({
      takes: "decided",
      told: { outcome: "accepted" },
    });
    // Nothing is left to send.
    const after = await w.testConfirmation(chair);
    expect(after).toMatchObject({ accepted: 0, people: 0, dropped: 0 });
    expect((await w.testSend(chair, after.token)).json.error).toBe("nothing_to_send");
  });

  it("the test authors read the decision and the comments; a test reviewer, the chair as themselves and every real person read nothing of it", async () => {
    const chair = cookies.chair;
    for (const key of ["author1", "author2"]) {
      await w.act(chair, tp(key).id);
      const own = (await w.get(chair, `/api/submissions/${T}`)).json;
      expect(own.status, key).toBe("accepted");
      const told = await w.told(chair, T);
      expect(told.status, key).toBe(200);
      expect(told.json).toMatchObject({ view: "author_decision", outcome: "accepted" });
      expect(told.json.comments).toEqual([expect.stringContaining(REVIEW_MARK)]);
      // No name, no score, no note for the chairs, no recommendation, nobody's id.
      expect(
        findLeaks(told.json, [
          "Test reviewer",
          tp("reviewer1.scientific").id,
          "MARK-note-for-the-chairs-KRAM",
          "recommendation",
          "scores",
        ]),
      ).toEqual([]);
      await w.back(chair);
    }
    // Its reviewer still reads the proposal as a reviewer does, and learns nothing of the outcome.
    await w.act(chair, tp("reviewer1.scientific").id);
    expect((await w.told(chair, T)).status).toBe(404);
    const read = (await w.get(chair, `/api/submissions/${T}`)).json;
    expect(read.view).toBe("reviewer");
    expect(findLeaks(read, ["accepted", "status"])).toEqual([]);
    await w.back(chair);
    // The chair reads it where chairs do, and not as an author; nobody real reads it at all.
    expect((await w.told(chair, T)).status).toBe(404);
    for (const who of ["admin", "reviewer", "author"] as const) {
      expect((await w.told(cookies[who], T)).status, who).toBe(404);
    }
    expect(
      (await call(t.public, "GET", `/api/submissions/${T}/decision`)).status,
    ).toBeGreaterThanOrEqual(401);
    // A real author reads their own, as before.
    expect((await w.told(cookies.author, R)).json).toMatchObject({ outcome: "rejected" });
  });

  it("a waitlisted test proposal can be decided again, and not waitlisted twice", async () => {
    const chair = cookies.chair;
    await w.act(chair, tp("author2").id);
    const later = await w.submitted(chair, `${TITLE} later`);
    await w.back(chair);
    expect((await w.record(chair, later, "waitlisted")).status).toBe(204);
    // A real person on a test proposal's row, which the app never writes: counted nowhere and
    // told nothing, whatever the row says.
    await t.db.insert(contributions).values({
      submissionId: later,
      personId: real.author,
      role: "coauthor",
      position: 1,
      status: "confirmed",
    });
    const one = await w.testConfirmation(chair);
    expect(one).toMatchObject({ waitlisted: 1, people: 1 });
    expect((await w.testSend(chair, one.token)).json).toMatchObject({ waitlisted: 1, people: 1 });
    expect(await w.statusOf(later)).toBe("waitlisted");
    expect(
      (await w.decisionMail()).filter((m) => m.to === "td-author@example.org").map((m) => m.kind),
    ).toEqual(["decision_rejected"]);
    expect((await w.told(cookies.author, later)).status).toBe(404);
    await t.db
      .delete(contributions)
      .where(and(eq(contributions.submissionId, later), eq(contributions.personId, real.author)));
    expect((await w.decision(chair, later)).json).toMatchObject({
      takes: "yes",
      outcomes: ["accepted", "rejected"],
      told: { outcome: "waitlisted" },
    });
    expect((await w.record(chair, later, "waitlisted")).json.error).toBe("already_waitlisted");
    expect((await w.record(chair, later, "rejected")).status).toBe(204);
    const two = await w.testConfirmation(chair);
    expect((await w.testSend(chair, two.token)).status).toBe(200);
    expect(await w.statusOf(later)).toBe("rejected");
    await w.act(chair, tp("author2").id);
    expect((await w.told(chair, later)).json).toMatchObject({ outcome: "rejected", comments: [] });
    await w.back(chair);
  });

  it("the reset removes the test decisions, sent and waiting, and the kept decision mail; nothing real", async () => {
    const chair = cookies.chair;
    // One more that is waiting when the reset comes.
    await w.act(chair, tp("author1").id);
    const waiting = await w.submitted(chair, `${TITLE} waiting`);
    await w.back(chair);
    expect((await w.record(chair, waiting, "accepted")).status).toBe(204);
    const proposals = (
      await t.db.select({ id: submissions.id }).from(submissions).where(eq(submissions.test, true))
    ).map((r) => r.id);
    const tables = (
      (await t.db.execute(
        sql`select table_name from information_schema.columns where table_schema = 'public' and column_name = 'submission_id' order by table_name`,
      )) as unknown as { rows: { table_name: string }[] }
    ).rows.map((r) => r.table_name);
    expect(tables).toContain("decisions");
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
    // Sent ones (T, and the two of the proposal decided twice) and the one that waits.
    expect((await naming()).decisions).toBe(4);
    expect((await w.decisionMail()).filter((m) => isTestAddress(m.to)).length).toBe(4);
    const done = await w.reset(chair);
    expect(done.status).toBe(200);
    expect(await naming()).toEqual({});
    expect((await w.decisionMail()).filter((m) => isTestAddress(m.to))).toEqual([]);
    expect(await w.testConfirmation(chair)).toMatchObject({ accepted: 0, people: 0, undecided: 0 });
    // Nothing real went with it.
    expect(await w.statusOf(R)).toBe("rejected");
    expect((await w.decisionsOf(R)).map((d) => d.outcome)).toEqual(["rejected"]);
    expect((await w.decisionMail()).map((m) => m.to)).toEqual(["td-author@example.org"]);
    expect((await w.told(cookies.author, R)).json).toMatchObject({ outcome: "rejected" });
    // With nothing waiting in either world, the two confirmations still name their own send:
    // the token of one is not the other's, and is refused as one that is not its own.
    await w.setPhase("deciding");
    const nothingReal = await w.realConfirmation(chair);
    const nothingTest = await w.testConfirmation(chair);
    expect(nothingTest.token).not.toBe(nothingReal.token);
    expect((await w.realSend(chair, nothingTest.token)).json.error).toBe("stale");
    expect((await w.testSend(chair, nothingReal.token)).json.error).toBe("stale");
    expect((await w.realSend(chair, nothingReal.token)).json.error).toBe("nothing_to_send");
    expect((await w.testSend(chair, nothingTest.token)).json.error).toBe("nothing_to_send");
    await w.setPhase("cfp_open");
  });

  it("the command line's reset removes them too, with the test people", async () => {
    const chair = cookies.chair;
    await w.act(chair, tp("author1").id);
    const again = await w.submitted(chair, `${TITLE} again`);
    await w.back(chair);
    expect((await w.record(chair, again, "accepted")).status).toBe(204);
    const one = await w.testConfirmation(chair);
    expect((await w.testSend(chair, one.token)).status).toBe(200);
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
    expect((await w.decisionsOf(again)).length).toBe(0);
    expect(
      (
        await t.db
          .select()
          .from(people)
          .where(like(people.email, `%@${TEST_PEOPLE_DOMAIN}`))
      ).length,
    ).toBe(0);
    expect((await w.decisionsOf(R)).length).toBe(1);
  });
});

/*
 * PGlite runs one statement at a time, so nothing above can show what happens when two requests
 * meet. On Postgres (TEST_DATABASE_URL, as for test-people.test.ts) they really do run at once:
 *   docker run --rm -d --name elochair-test-decisions -e POSTGRES_PASSWORD=people \
 *     -p 127.0.0.1:8296:5432 postgres:16
 *   TEST_DATABASE_URL=postgres://postgres:people@127.0.0.1:8296/postgres \
 *     npx vitest run apps/server/src/test-decisions.test.ts
 */
describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "on Postgres, a test send and other requests made at the same moment",
  () => {
    let pg: TestApp;
    const run = Date.now();
    const slug = `td-pg-${run}`;
    const p = world(() => pg, slug);
    let pgConference: string;
    let chair: string;
    let other: string;
    let author: string;
    let pgPeople: TestPerson[];
    const one = (key: string) => pgPeople.find((x) => x.key === key) as TestPerson;
    const testProposal = async (title: string) => {
      await p.act(chair, one("author1").id);
      const id = await p.submitted(chair, title);
      await p.back(chair);
      return id;
    };
    const testMail = async () =>
      (await p.decisionMail()).filter((m) => m.to === one("author1").email);

    beforeAll(async () => {
      pg = await makeTestApp({}, { databaseUrl: process.env.TEST_DATABASE_URL });
      pg.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
      pg.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
      pgConference = (await seedTestCall(pg.db, { slug, now: NOW })).conferenceId;
      const signed = async (who: string, role?: "chair") => {
        const email = `td-pg-${run}-${who}@example.org`;
        const cookie = await signIn(pg, email);
        if (role) {
          await grantRole(pg.db, {
            conferenceId: pgConference,
            personId: await personId(pg, email),
            role,
          });
        }
        await call(pg.public, "PUT", "/api/me/profile", {
          cookie,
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
        return cookie;
      };
      chair = await signed("chair", "chair");
      other = await signed("other", "chair");
      author = await signed("author");
      pgPeople = (await p.page(chair)).people;
    }, 120_000);
    afterAll(() => pg.close());

    it("a real send and a test send at once: each sends its own, and neither the other's", async () => {
      for (let i = 0; i < 4; i++) {
        await p.setPhase("cfp_open");
        const realId = await p.submitted(author, `${REAL_TITLE} ${i}`);
        const testId = await testProposal(`${TITLE} both ${i}`);
        await p.setPhase("deciding");
        expect((await p.record(chair, realId, "accepted")).status).toBe(204);
        expect((await p.record(chair, testId, "rejected")).status).toBe(204);
        const realPlan = await p.realConfirmation(chair);
        const testPlan = await p.testConfirmation(other);
        expect(realPlan).toMatchObject({ accepted: 1, rejected: 0, people: 1 });
        expect(testPlan).toMatchObject({ accepted: 0, rejected: 1, people: 1 });
        const [realSent, testSent] = await Promise.all([
          p.realSend(chair, realPlan.token),
          p.testSend(other, testPlan.token),
        ]);
        expect(realSent.status, JSON.stringify(realSent.json)).toBe(200);
        expect(testSent.status, JSON.stringify(testSent.json)).toBe(200);
        expect(realSent.json).toMatchObject({ accepted: 1, rejected: 0, people: 1 });
        expect(testSent.json).toMatchObject({ accepted: 0, rejected: 1, people: 1 });
        expect(await p.statusOf(realId)).toBe("accepted");
        expect(await p.statusOf(testId)).toBe("rejected");
      }
      // Each email went to its own world's address, once for each decision. (The database is
      // shared with the other files' tests here: only this conference's people are looked at.)
      const mail = await p.decisionMail();
      const kindsTo = (to: string) => mail.filter((m) => m.to === to).map((m) => m.kind);
      expect(kindsTo(`td-pg-${run}-author@example.org`)).toEqual(
        Array(4).fill("decision_accepted"),
      );
      expect(kindsTo(one("author1").email)).toEqual(Array(4).fill("decision_rejected"));
      expect(
        findLeaks(
          mail.filter((m) => !isTestAddress(m.to)),
          [TITLE],
        ),
      ).toEqual([]);
      expect((await p.reset(chair)).status).toBe(200);
    }, 180_000);

    it("two test sends at once send once", async () => {
      for (let i = 0; i < 4; i++) {
        const id = await testProposal(`${TITLE} twice ${i}`);
        expect((await p.record(chair, id, "accepted")).status).toBe(204);
        const plan = await p.testConfirmation(chair);
        const sends = await Promise.all([
          p.testSend(chair, plan.token),
          p.testSend(other, plan.token),
        ]);
        expect(sends.map((s) => s.status).sort()).toEqual([200, 409]);
        expect(sends.find((s) => s.status === 409)?.json.error).toBe("stale");
        expect(await p.statusOf(id)).toBe("accepted");
        expect((await p.decisionsOf(id)).length).toBe(1);
      }
      expect((await testMail()).length).toBe(4);
      expect((await p.reset(chair)).status).toBe(200);
    }, 180_000);

    it("a reset during a test send: sent and then removed, or nothing to send; never half of it", async () => {
      for (let i = 0; i < 6; i++) {
        const id = await testProposal(`${TITLE} reset ${i}`);
        expect((await p.record(chair, id, "accepted")).status).toBe(204);
        const plan = await p.testConfirmation(chair);
        const [sent, reset] = await Promise.all([p.testSend(chair, plan.token), p.reset(other)]);
        expect(reset.status, JSON.stringify(reset.json)).toBe(200);
        // Wholly before the reset (sent, then removed with its proposal and its mail) or
        // wholly after it (the plan is no longer the one that was confirmed).
        if (sent.status !== 200) expect([sent.status, sent.json.error]).toEqual([409, "stale"]);
        expect(await p.statusOf(id)).toBeUndefined();
        expect((await p.decisionsOf(id)).length).toBe(0);
        expect(await testMail()).toEqual([]);
      }
    }, 180_000);
  },
);
