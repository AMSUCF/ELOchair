import {
  CONFERENCE_PHASES,
  type ConferenceConfig,
  type Decision,
  decisionsCanBeRecorded,
  decisionsCanBeSent,
  type Submission,
} from "@elochair/schema";
import { describe, expect, it } from "vitest";
import { isAssignedReviewer, type SubmissionContext, submissionAccess } from "./access";
import { ACTION_TIMING, type SubmissionAction, timingAllows } from "./actions";
import {
  couldReview,
  projectAssignments,
  projectProposalReviewers,
  type ReviewersRecord,
  reviewerOffer,
  takesReviewers,
} from "./assignments";
import {
  type DecisionsRecord,
  decisionsSendable,
  projectAuthorDecision,
  projectDecisions,
  projectProposalDecision,
  projectSendSummary,
  sendPlan,
  takesDecision,
} from "./decisions";
import { emailRoles, noticesWait, notificationHolds, projectEmailChoices } from "./notifications";
import type { SubmissionRecord } from "./projections";
import {
  canWriteReview,
  isReviewerOf,
  projectMyReviews,
  projectOwnReview,
  reviewOpenFor,
} from "./reviews";
import {
  type AgentViewer,
  isConferenceChair,
  managesConference,
  mayActAsTestPerson,
  type PersonViewer,
  type Viewer,
} from "./viewer";

/*
 * Test people (spec 04): who may act as one, what a test person is, who is given a test
 * proposal, and that the call binds a real proposal and not a test one.
 */

const K = "conference-k";
const person = (personId: string, more: Partial<PersonViewer> = {}): PersonViewer => ({
  kind: "person",
  personId,
  siteAdmin: false,
  grants: [],
  ...more,
});
const chair = person("chair", { grants: [{ conferenceId: K, role: "chair", scope: [] }] });
const admin = person("admin", { grants: [{ conferenceId: K, role: "admin", scope: [] }] });
const site = person("site", { siteAdmin: true });
const track = person("track", { grants: [{ conferenceId: K, role: "track_chair", scope: [] }] });
const reviewer = person("rev", { grants: [{ conferenceId: K, role: "reviewer", scope: ["p"] }] });
const elsewhere = person("far", { grants: [{ conferenceId: "other", role: "chair", scope: [] }] });
const testAuthor = person("test-author", { testOf: K });
const agent = (tier: "M" | "C", owner = chair): AgentViewer => ({
  kind: "agent",
  tokenId: "token",
  tier,
  conferenceId: K,
  owner,
});

const proposal = (status: Submission["status"], test: boolean): SubmissionContext => ({
  config: { reviewPools: [], submissionTypes: [] } as unknown as ConferenceConfig,
  phase: "reviewing",
  submission: {
    id: "s",
    conferenceId: K,
    ownerPersonId: "test-author",
    status,
    submittedAt: status === "draft" ? null : "2027-01-01T00:00:00Z",
    typeKey: "talk",
    trackKey: null,
    ...(test ? { test: true } : {}),
  } as unknown as Submission,
  contributions: [
    { submissionId: "s", personId: "test-author", role: "lead", position: 0, status: "confirmed" },
    { submissionId: "s", personId: "test-two", role: "coauthor", position: 1, status: "invited" },
  ] as SubmissionContext["contributions"],
  assignments: [{ submissionId: "s", reviewerId: "rev", poolKey: "p" }] as never,
  conflicts: [],
});

describe("who may act as a test person", () => {
  it("is a chair, an admin or a site admin of its conference, in person", () => {
    for (const who of [chair, admin, site]) expect(mayActAsTestPerson(who, K)).toBe(true);
    for (const who of [track, reviewer, elsewhere, person("nobody")]) {
      expect(mayActAsTestPerson(who, K), who.personId).toBe(false);
    }
    expect(mayActAsTestPerson({ kind: "public" }, K)).toBe(false);
    expect(mayActAsTestPerson(agent("M"), K)).toBe(false);
    expect(mayActAsTestPerson(agent("C"), K)).toBe(false);
    // Someone who is acting is the test person, and a test person acts as nobody.
    expect(mayActAsTestPerson(testAuthor, K)).toBe(false);
    expect(mayActAsTestPerson({ ...chair, acting: { by: "chair", conferenceId: K } }, K)).toBe(
      false,
    );
  });

  it("a test person runs nothing, whatever a row says", () => {
    const dressedUp = person("test-author", {
      testOf: K,
      siteAdmin: true,
      grants: [
        { conferenceId: K, role: "chair", scope: [] },
        { conferenceId: K, role: "track_chair", scope: [] },
      ],
    });
    expect(isConferenceChair(dressedUp, K)).toBe(false);
    expect(isConferenceChair(dressedUp, "other")).toBe(false);
    expect(managesConference(dressedUp, { id: K, phase: "reviewing" })).toBe(false);
    expect(mayActAsTestPerson(dressedUp, K)).toBe(false);
  });
});

describe("who is given a test proposal", () => {
  const access = (viewer: Viewer, status: Submission["status"] = "submitted") =>
    submissionAccess(viewer, proposal(status, true));

  it("is its people, and the conference's chairs once it was sent in", () => {
    expect(access(testAuthor)).toBe("submitter");
    expect(access(person("test-two", { testOf: K }))).toBe("invitee");
    for (const who of [chair, admin, site]) expect(access(who), who.personId).toBe("chair");
    // A draft is its people's alone, as a real one is.
    expect(access(testAuthor, "draft")).toBe("submitter");
    for (const who of [chair, admin, site]) expect(access(who, "draft"), who.personId).toBe("none");
  });

  it("is nobody else: not the public, an agent, a track chair, its assigned reviewer, or another chair", () => {
    for (const status of ["submitted", "accepted", "published", "withdrawn"] as const) {
      const none: Viewer[] = [
        { kind: "public" },
        agent("M"),
        agent("C"),
        agent("C", site),
        track,
        reviewer,
        elsewhere,
        person("nobody"),
      ];
      for (const who of none) expect(access(who, status), `${who.kind} ${status}`).toBe("none");
    }
    // The same proposal, were it real: public once published, a chair's agent's, a track
    // chair's. The mark is what keeps each of them out.
    const real = (viewer: Viewer, status: Submission["status"] = "submitted") =>
      submissionAccess(viewer, proposal(status, false));
    expect(real({ kind: "public" }, "published")).toBe("public");
    expect(real(agent("C"))).toBe("chair");
    expect(real(agent("M"))).toBe("metadata");
    expect(real(track)).toBe("chair");
  });
});

describe("the call binds a real proposal, and not a test one", () => {
  const actions = [
    ...(Object.keys(ACTION_TIMING) as SubmissionAction[]),
    "start",
    "confirm_invitation",
  ] as const;

  it("lets a test proposal's people act whatever the call and the phase", () => {
    for (const action of actions) {
      for (const phase of ["draft", "cfp_open", "reviewing", "confirming", "archived"]) {
        for (const callOpen of [true, false]) {
          expect(timingAllows(action, { test: true, callOpen, phase }), `${action} ${phase}`).toBe(
            true,
          );
        }
      }
    }
  });

  it("holds a real proposal to the open call, or to the phases in which it can be withdrawn", () => {
    for (const action of [
      "start",
      "edit",
      "submit",
      "unsubmit",
      "delete_draft",
      "manage_contributors",
      "confirm_invitation",
    ] as const) {
      expect(timingAllows(action, { test: false, callOpen: true, phase: "cfp_open" }), action).toBe(
        true,
      );
      expect(
        timingAllows(action, { test: false, callOpen: false, phase: "cfp_open" }),
        action,
      ).toBe(false);
      expect(
        timingAllows(action, { test: false, callOpen: false, phase: "reviewing" }),
        action,
      ).toBe(false);
    }
    expect(timingAllows("withdraw", { test: false, callOpen: false, phase: "reviewing" })).toBe(
      true,
    );
    expect(timingAllows("withdraw", { test: false, callOpen: false, phase: "confirming" })).toBe(
      false,
    );
    // Declining an invitation and leaving are always possible, for anyone.
    for (const action of ["answer_invitation", "leave"] as const) {
      expect(
        timingAllows(action, { test: false, callOpen: false, phase: "archived" }),
        action,
      ).toBe(true);
    }
  });
});

/*
 * Test reviewers (spec 04, step 2): a test proposal is reviewed by test reviewers of its
 * conference and by nobody real, whatever the phase; a test reviewer reviews nothing real; and
 * nothing about a test proposal is a chair's to be mailed.
 */
describe("test reviewers", () => {
  const NOW = new Date("2027-02-01T12:00:00Z");
  const config = {
    title: { en: "K" },
    timezone: "UTC",
    defaultLanguage: "en",
    rules: {},
    // The call is open at NOW: nothing real takes a reviewer yet.
    deadlines: {
      submissionsOpen: "2027-01-01T00:00:00Z",
      submissionsClose: "2027-03-01T00:00:00Z",
    },
    reviewPools: [
      { key: "p", name: { en: "P" }, blindMode: "double", reviewsPerSubmission: 1, criteria: [] },
      { key: "q", name: { en: "Q" }, blindMode: "open", reviewsPerSubmission: 1, criteria: [] },
    ],
    submissionTypes: [{ key: "talk", name: { en: "Talk" }, reviewPool: "p", fields: [] }],
  } as unknown as ConferenceConfig;
  const testReviewer = person("test-rev", {
    testOf: K,
    grants: [{ conferenceId: K, role: "reviewer", scope: ["p"] }],
  });
  const otherCommittee = person("test-rev-q", {
    testOf: K,
    grants: [{ conferenceId: K, role: "reviewer", scope: ["q"] }],
  });
  const ofAnotherConference = person("test-rev", {
    testOf: "other",
    grants: [{ conferenceId: K, role: "reviewer", scope: ["p"] }],
  });
  /** A reviewer of the same committee, with the same assignments: a real person. */
  const realReviewer = person("test-rev", {
    grants: [{ conferenceId: K, role: "reviewer", scope: ["p"] }],
  });
  const ctx = (
    test: boolean,
    phase = "cfp_open",
    status: Submission["status"] = "submitted",
  ): SubmissionRecord => ({
    config,
    phase,
    submission: {
      id: test ? "t" : "r",
      conferenceId: K,
      ownerPersonId: "test-author",
      status,
      submittedAt: status === "draft" ? null : "2027-01-15T00:00:00Z",
      createdAt: "2027-01-10T00:00:00Z",
      typeKey: "talk",
      trackKey: null,
      topicKeys: [],
      language: "en",
      title: "T",
      abstract: "A",
      fields: {},
      ...(test ? { test: true } : {}),
    } as unknown as Submission,
    contributions: [
      {
        submissionId: test ? "t" : "r",
        personId: "test-author",
        role: "lead",
        position: 0,
        status: "confirmed",
      },
    ] as SubmissionContext["contributions"],
    assignments: [
      { id: "a", conferenceId: K, submissionId: test ? "t" : "r", reviewerId: "test-rev" },
    ] as never,
    conflicts: [],
    people: new Map(),
  });

  it("an assigned test reviewer reads a test proposal as its committee reads, in every phase", () => {
    for (const phase of CONFERENCE_PHASES) {
      const rec = ctx(true, phase);
      expect(submissionAccess(testReviewer, rec), phase).toBe("reviewer_double");
      expect(isReviewerOf(testReviewer, rec), phase).toBe(true);
      expect(canWriteReview(testReviewer, rec), phase).toBe(true);
      expect(reviewOpenFor(rec), phase).toBe(true);
      expect(projectOwnReview(testReviewer, rec, null), phase).toMatchObject({
        open: true,
        canDecline: true,
      });
      // Nobody real, with that very assignment and committee; no other committee's test
      // reviewer; no test reviewer of another conference.
      for (const who of [realReviewer, otherCommittee, ofAnotherConference]) {
        expect(submissionAccess(who, rec), `${phase} ${who.testOf}`).toBe("none");
        expect(isAssignedReviewer(who, rec)).toBe(false);
        expect(canWriteReview(who, rec)).toBe(false);
        expect(projectOwnReview(who, rec, null)).toBeNull();
      }
      // A chair who reviews too is given it as a chair, and writes no review of it.
      const chairToo = person("test-rev", {
        grants: [
          { conferenceId: K, role: "chair", scope: [] },
          { conferenceId: K, role: "reviewer", scope: [] },
        ],
      });
      expect(submissionAccess(chairToo, rec)).toBe("chair");
      expect(isReviewerOf(chairToo, rec)).toBe(false);
    }
    // Released, or with a conflict on record, or once it is no longer something reviewers read.
    expect(submissionAccess(testReviewer, { ...ctx(true), assignments: [] })).toBe("none");
    const conflicted = {
      ...ctx(true),
      conflicts: [{ personId: "test-rev", submissionId: "t", otherPersonId: null }] as never,
    };
    expect(submissionAccess(testReviewer, conflicted)).toBe("none");
    for (const status of ["draft", "withdrawn", "published"] as const) {
      expect(submissionAccess(testReviewer, ctx(true, "reviewing", status)), status).toBe("none");
    }
  });

  it("a test reviewer reviews nothing real, and real reviewers are bound by the phase as before", () => {
    for (const phase of CONFERENCE_PHASES) {
      const real = ctx(false, phase);
      expect(submissionAccess(testReviewer, real), phase).toBe("none");
      expect(isAssignedReviewer(testReviewer, real), phase).toBe(false);
      expect(canWriteReview(testReviewer, real), phase).toBe(false);
      expect(reviewOpenFor(real), phase).toBe(phase === "reviewing");
      expect(canWriteReview(realReviewer, real), phase).toBe(phase === "reviewing");
    }
    expect(submissionAccess(realReviewer, ctx(false, "cfp_open"))).toBe("none");
    expect(submissionAccess(realReviewer, ctx(false, "reviewing"))).toBe("reviewer_double");
  });

  it('"My reviews" is a test reviewer\'s whatever the phase, with test proposals only', () => {
    const k = { id: K, slug: "k", phase: "cfp_open", config };
    const mine = projectMyReviews(testReviewer, k, [ctx(true), ctx(false)], []);
    expect(mine).toMatchObject({
      open: true,
      counts: { notStarted: 1 },
      proposals: [{ submissionId: "t", status: "not_started" }],
      committees: [{ key: "p" }],
    });
    // A real reviewer has no list before review, and then one without the test proposal.
    expect(projectMyReviews(realReviewer, k, [ctx(true), ctx(false)], [])).toBeNull();
    const reviewing = { ...k, phase: "reviewing" };
    const records = [ctx(true, "reviewing"), ctx(false, "reviewing")];
    expect(projectMyReviews(realReviewer, reviewing, records, [])?.proposals).toEqual([
      expect.objectContaining({ submissionId: "r" }),
    ]);
    expect(projectMyReviews(testReviewer, reviewing, records, [])?.proposals).toEqual([
      expect.objectContaining({ submissionId: "t" }),
    ]);
  });

  it("a test proposal takes test reviewers of its committee at once, and nobody else; a real one takes none of them", () => {
    const rec = (submissions: SubmissionRecord[]): ReviewersRecord => ({
      conferenceId: K,
      config,
      phase: submissions[0]?.phase ?? "cfp_open",
      // Both worlds in one record, as no reader hands them over: the policy keeps them apart.
      reviewers: [
        { personId: "real-rev", scope: ["p"] },
        { personId: "test-rev-2", scope: ["p"], test: true },
        { personId: "test-rev-q", scope: ["q"], test: true },
      ],
      reviewerProfiles: [],
      people: new Map(),
      submissions,
      conflictReleased: new Map(),
      reviews: [],
      declines: [],
    });
    const t = ctx(true);
    const r = ctx(false, "reviewing");
    // The call is open: a test proposal that was sent in takes reviewers, a real one waits.
    expect(takesReviewers(t, NOW)).toBe("yes");
    expect(takesReviewers(ctx(false), NOW)).toBe("call_not_closed");
    expect(takesReviewers(ctx(true, "cfp_open", "draft"), NOW)).toBe("not_under_consideration");
    expect(takesReviewers(ctx(true, "cfp_open", "withdrawn"), NOW)).toBe("not_under_consideration");
    const both = rec([t, r]);
    expect(
      ["real-rev", "test-rev-2", "test-rev-q", "nobody"].map((id) => couldReview(both, t, id)),
    ).toEqual([false, true, false, false]);
    expect(["real-rev", "test-rev-2", "test-rev-q"].map((id) => couldReview(both, r, id))).toEqual([
      true,
      false,
      false,
    ]);
    expect(reviewerOffer(both, r, "test-rev-2")).toBe("not_offered");
    expect(reviewerOffer(both, t, "real-rev")).toBe("not_offered");
    // The chair's view of the test proposal offers exactly that, and an acting session none.
    const section = projectProposalReviewers(chair, both, "t", NOW);
    expect(section?.takes).toBe("yes");
    expect(section?.candidates.map((c) => c.personId)).toEqual(["test-rev-2"]);
    expect(projectProposalReviewers(testReviewer, both, "t", NOW)).toBeNull();
    expect(projectProposalReviewers(testAuthor, both, "t", NOW)).toBeNull();
    // The Assignments page holds no test proposal, whatever it is handed.
    const page = projectAssignments(chair, rec([ctx(true, "reviewing"), r]), NOW);
    expect(page?.pools.find((p) => p.key === "p")).toMatchObject({ proposals: 1 });
    expect(page?.pools.flatMap((p) => p.items.map((i) => i.id))).toEqual(["r"]);
    expect(page?.excluded).toBe(0);
  });

  it("a test reviewer's choices about emails are theirs wherever their reviews are: in every phase, archived too", () => {
    for (const phase of CONFERENCE_PHASES) {
      const k = { id: K, slug: "k", phase, config };
      // The rule the reviews follow: the list is there, so the choices are.
      expect(projectMyReviews(testReviewer, k, [ctx(true, phase)], []), phase).not.toBeNull();
      expect(projectEmailChoices(testReviewer, k, null), phase).toMatchObject({
        reviewer: { assignments: "daily", reminder: true },
        chair: null,
      });
      // Real people are held to the archived rule exactly as before.
      for (const who of [realReviewer, chair, admin]) {
        expect(projectEmailChoices(who, k, null) === null, `${phase} ${who.personId}`).toBe(
          phase === "archived",
        );
      }
      // A test author has none, and neither has a test reviewer of another conference,
      // whatever grant a row gave it here.
      expect(projectEmailChoices(testAuthor, k, null), phase).toBeNull();
      expect(projectEmailChoices(ofAnotherConference, k, null), phase).toBeNull();
    }
    // A test person is a reviewer at its own conference only, and a chair nowhere.
    const dressedUp = person("test-rev", {
      testOf: K,
      grants: [
        { conferenceId: K, role: "chair", scope: [] },
        { conferenceId: K, role: "reviewer", scope: ["p"] },
        { conferenceId: "other", role: "reviewer", scope: [] },
      ],
    });
    expect(emailRoles(dressedUp, K)).toEqual({ reviewer: true, chair: false });
    expect(emailRoles(dressedUp, "other")).toEqual({ reviewer: false, chair: false });
    expect(emailRoles(ofAnotherConference, K)).toEqual({ reviewer: false, chair: false });
  });

  it("a test reviewer's new assignment does not wait for the phase, and nothing about a test proposal is a chair's to be told", () => {
    const waiting = {
      kind: "assigned" as const,
      frequency: "each" as const,
      phase: "cfp_open",
      pending: [],
      summaryAt: NOW,
    };
    expect(noticesWait(waiting)).toBe(true);
    expect(noticesWait({ ...waiting, test: true })).toBe(false);
    // In every phase, an archived conference included: the notice holds wherever the review
    // can be written, which for a test proposal is everywhere.
    for (const phase of CONFERENCE_PHASES) {
      expect(noticesWait({ ...waiting, phase, test: true }), phase).toBe(false);
      expect(notificationHolds(testReviewer, "assigned", ctx(true, phase)), phase).toBe(true);
    }
    expect(notificationHolds(testReviewer, "assigned", ctx(true))).toBe(true);
    expect(notificationHolds(realReviewer, "assigned", ctx(true))).toBe(false);
    expect(notificationHolds(testReviewer, "assigned", ctx(false, "reviewing"))).toBe(false);
    // A chair would be told of a real proposal given back, or with all its reviews.
    const sent = ctx(false, "reviewing");
    expect(notificationHolds(chair, "declined", sent)).toBe(true);
    expect(notificationHolds(chair, "reviews_complete", sent, 1)).toBe(true);
    for (const kind of ["declined", "reviews_complete"] as const) {
      expect(notificationHolds(chair, kind, ctx(true, "reviewing"), 5), kind).toBe(false);
      expect(notificationHolds(admin, kind, ctx(true, "reviewing"), 5), kind).toBe(false);
    }
  });

  /*
   * Decisions on test proposals (step 3): recorded and sent whatever the phase, in a world of
   * their own; told to the test proposal's confirmed people and to nobody else.
   */
  const decision = (submissionId: string, more: Partial<Decision> = {}): Decision => ({
    id: `d-${submissionId}`,
    conferenceId: K,
    submissionId,
    outcome: "accepted",
    decidedByPersonId: "chair",
    decidedAt: "2027-02-01T10:00:00Z",
    sentAt: null,
    sentByPersonId: null,
    comments: null,
    ...more,
  });
  const sent = (submissionId: string): Decision =>
    decision(submissionId, {
      sentAt: "2027-02-01T11:00:00Z",
      sentByPersonId: "chair",
      comments: ["MARK-comment-KRAM"],
    });
  const decisionsRecord = (
    world: "real" | "test",
    submissions: SubmissionRecord[],
    decisions: Decision[],
    phase = "cfp_open",
  ): DecisionsRecord => ({
    conferenceId: K,
    config,
    phase,
    ...(world === "test" ? { test: true } : {}),
    submissions,
    decisions,
    reviews: [],
  });

  it("a test proposal takes a decision whatever the phase, once it was sent in; a real one from review on, as before", () => {
    for (const phase of CONFERENCE_PHASES) {
      expect(takesDecision(ctx(true, phase)), phase).toBe("yes");
      expect(takesDecision(ctx(true, phase, "waitlisted")), phase).toBe("yes");
      expect(takesDecision(ctx(true, phase, "draft")), phase).toBe("not_under_consideration");
      expect(takesDecision(ctx(true, phase, "withdrawn")), phase).toBe("not_under_consideration");
      for (const status of ["accepted", "rejected"] as const) {
        expect(takesDecision(ctx(true, phase, status)), phase).toBe("decided");
      }
      expect(takesDecision(ctx(false, phase)), phase).toBe(
        decisionsCanBeRecorded(phase) ? "yes" : "not_in_review",
      );
      // The test send goes out whatever the phase; the real one from `deciding` on.
      expect(decisionsSendable({ phase, test: true }), phase).toBe(true);
      expect(decisionsSendable({ phase }), phase).toBe(decisionsCanBeSent(phase));
      const section = (test: boolean) =>
        projectProposalDecision(
          chair,
          decisionsRecord(test ? "test" : "real", [ctx(test, phase)], [], phase),
          test ? "t" : "r",
        );
      expect(section(true), phase).toMatchObject({ takes: "yes", canSend: true });
      expect(section(false)?.canSend, phase).toBe(decisionsCanBeSent(phase));
    }
    // The Decision section is the chair's, in person: never a test person's, whatever a row says.
    const rec = decisionsRecord("test", [ctx(true)], [decision("t")]);
    expect(projectProposalDecision(chair, rec, "t")?.recorded).toMatchObject({
      outcome: "accepted",
    });
    for (const who of [testReviewer, testAuthor, realReviewer, track, elsewhere, agent("C")]) {
      expect(projectProposalDecision(who, rec, "t")).toBeNull();
    }
  });

  it("a send is planned from one world: neither counts, sends or drops a decision of the other, whatever it is handed", () => {
    const real = ctx(false, "deciding");
    const test = ctx(true, "deciding");
    const both = [real, test];
    const decisions = [decision("r", { outcome: "rejected" }), decision("t")];
    // Both worlds in one record, as no loader hands them over: the plan keeps to its own.
    const realPlan = sendPlan(decisionsRecord("real", both, decisions, "deciding"));
    expect(realPlan.send.map((p) => p.decision.submissionId)).toEqual(["r"]);
    expect(realPlan.dropped).toEqual([]);
    const testPlan = sendPlan(decisionsRecord("test", both, decisions, "deciding"));
    expect(testPlan.send.map((p) => p.decision.submissionId)).toEqual(["t"]);
    expect(testPlan.dropped).toEqual([]);
    // What is undecided is counted in its own world too.
    expect(sendPlan(decisionsRecord("real", both, [], "deciding")).undecided).toBe(1);
    expect(sendPlan(decisionsRecord("test", both, [], "deciding")).undecided).toBe(1);
    // The numbers a chair confirms are those of the plan, and say whether it can go out now.
    const summary = (world: "real" | "test", phase: string) => {
      const rec = decisionsRecord(world, both, decisions, phase);
      return projectSendSummary(chair, rec, sendPlan(rec));
    };
    expect(summary("real", "cfp_open")).toMatchObject({ canSend: false, rejected: 1, accepted: 0 });
    expect(summary("test", "cfp_open")).toMatchObject({ canSend: true, rejected: 0, accepted: 1 });
    expect(
      projectSendSummary(testAuthor, decisionsRecord("test", both, decisions), testPlan),
    ).toBeNull();
    // A decision whose test proposal was withdrawn since is dropped by the test send only.
    const gone = [real, ctx(true, "deciding", "withdrawn")];
    expect(sendPlan(decisionsRecord("test", gone, decisions)).dropped.map((d) => d.id)).toEqual([
      "d-t",
    ]);
    expect(sendPlan(decisionsRecord("real", gone, decisions)).dropped).toEqual([]);
    // The Decisions page holds no test proposal, whatever it is handed.
    const page = projectDecisions(chair, decisionsRecord("real", both, decisions, "deciding"));
    expect(page?.pools.flatMap((p) => p.items.map((i) => i.id))).toEqual(["r"]);
    expect(page?.pools.find((p) => p.key === "p")).toMatchObject({ proposals: 1 });
  });

  it("a test proposal's decision is told to its confirmed test people once it is sent, and to nobody else", () => {
    const rec: SubmissionRecord = {
      ...ctx(true, "cfp_open", "accepted"),
      contributions: [
        {
          submissionId: "t",
          personId: "test-author",
          role: "lead",
          position: 0,
          status: "confirmed",
        },
        {
          submissionId: "t",
          personId: "test-two",
          role: "coauthor",
          position: 1,
          status: "confirmed",
        },
        {
          submissionId: "t",
          personId: "test-three",
          role: "coauthor",
          position: 2,
          status: "invited",
        },
      ] as SubmissionContext["contributions"],
    };
    const confirmedCoAuthor = person("test-two", { testOf: K });
    const invited = person("test-three", { testOf: K });
    // Before it is sent: nobody, its owner included.
    for (const who of [testAuthor, confirmedCoAuthor, invited, testReviewer, chair]) {
      expect(projectAuthorDecision(who, rec, [decision("t")]), who.personId).toBeNull();
    }
    // Once it is sent: its owner and its confirmed co-author, with the comments as they were sent.
    for (const who of [testAuthor, confirmedCoAuthor]) {
      expect(projectAuthorDecision(who, rec, [sent("t")])).toMatchObject({
        outcome: "accepted",
        comments: ["MARK-comment-KRAM"],
      });
    }
    // Nobody else: someone invited and not confirmed, its reviewer, a chair (who reads it where
    // chairs do), a real person carrying its owner's id, a test person of another conference,
    // an agent, the public.
    const others: Viewer[] = [
      invited,
      testReviewer,
      chair,
      admin,
      site,
      person("test-author"),
      person("test-author", { testOf: "other" }),
      agent("M"),
      agent("C"),
      { kind: "public" },
    ];
    for (const who of others) expect(projectAuthorDecision(who, rec, [sent("t")])).toBeNull();
    // A real proposal's decision is its real authors' as before, and no test person's.
    const realRec = { ...ctx(false, "deciding", "accepted") };
    expect(projectAuthorDecision(person("test-author"), realRec, [sent("r")])?.outcome).toBe(
      "accepted",
    );
    expect(projectAuthorDecision(testAuthor, realRec, [sent("r")])).toBeNull();
  });
});
