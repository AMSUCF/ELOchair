import {
  type Assignment,
  type BlindMode,
  type ConferenceConfig,
  type Conflict,
  type Contribution,
  effectiveBlindMode,
  findType,
  reviewersCanRead,
  type Submission,
} from "@elochair/schema";
import {
  hasRole,
  isConferenceChair,
  isTestPersonOf,
  type PersonViewer,
  type Viewer,
} from "./viewer";

/** Everything needed to decide who may see a submission. */
export type SubmissionContext = {
  config: ConferenceConfig;
  /**
   * The phase the conference is in. An assigned reviewer reads the proposal from `reviewing` on
   * (spec 03, §1.3). A phase that is not one is not a phase of review.
   */
  phase: string;
  submission: Submission;
  contributions: Contribution[];
  /**
   * Assignments for this submission: those that stand. One that was released is no longer an
   * assignment (its record is kept elsewhere, and is not the policy's to read), so a reviewer
   * who was taken off the proposal is a stranger to it again.
   */
  assignments: Assignment[];
  /** Conflicts that name this submission or any of its contributors. */
  conflicts: Conflict[];
};

export type Access =
  | "none"
  | "public"
  /**
   * What an agent of tier M is given of a published proposal: what the public is, without the
   * bios and the links of its people, which are a person's text (spec 05, §1.4).
   */
  | "public_metadata"
  | "metadata"
  /** Tier M view of the owner's own submission: no reviewer assignments. */
  | "metadata_own"
  | `reviewer_${BlindMode}`
  /** Owner or confirmed co-author: the full submission, every live contributor. */
  | "submitter"
  /** Invited, not yet confirmed: the submission, but other contributors' emails stay hidden. */
  | "invitee"
  | "chair";

const REVIEWABLE = new Set(["submitted", "accepted", "waitlisted", "rejected", "confirmed"]);

/**
 * Whether a submission is in a status its assigned reviewers still read: submitted, or carrying
 * a decision. A withdrawn one is not, and neither is a draft: an assignment to it is nobody's
 * work, and is not counted as a reviewer's load.
 */
export const isReviewable = (s: Pick<Submission, "status">): boolean => REVIEWABLE.has(s.status);

/** Never submitted: a draft in all but name (e.g. withdrawn before ever being submitted). */
export function isNeverSubmitted(s: Pick<Submission, "status" | "submittedAt">): boolean {
  return s.status === "draft" || s.submittedAt === null;
}

/**
 * Whether a person has a conflict with a submission: one that names the submission, or one
 * that names someone who is on it (invited or confirmed; not someone who declined or left).
 */
export function isConflicted(personId: string, ctx: SubmissionContext): boolean {
  const authors = new Set(
    ctx.contributions.filter((c) => c.status !== "declined").map((c) => c.personId),
  );
  return ctx.conflicts.some(
    (c) =>
      c.personId === personId &&
      (c.submissionId === ctx.submission.id ||
        (c.otherPersonId !== null && authors.has(c.otherPersonId))),
  );
}

/**
 * Whether a person reviews a proposal as things stand: they hold the reviewer's role for the
 * pool that reviews its format, an assignment of theirs stands, the proposal is in a status its
 * reviewers still read, and the conference is in review or past it. It says nothing of whether
 * they are one of the proposal's people or have a conflict with it: personAccess asks those
 * first, and whoever fails them is given nothing here either.
 *
 * Test proposals and test reviewers go together, and only together (spec 04): a test proposal
 * is reviewed by test reviewers of its conference and by nobody real, and a test reviewer
 * reviews no real proposal, whatever a row says. A test proposal is read by its reviewers
 * whatever the phase: trying the review is not bound by the conference's calendar.
 */
export function isAssignedReviewer(p: PersonViewer, ctx: SubmissionContext): boolean {
  const { submission: s } = ctx;
  const test = s.test === true;
  if (p.testOf ? !(test && isTestPersonOf(p, s.conferenceId)) : test) return false;
  const reviewer = hasRole(p, s.conferenceId, ["reviewer"]);
  const pool = findType(ctx.config, s.typeKey)?.reviewPool;
  if (!reviewer || !pool) return false;
  if (reviewer.scope.length > 0 && !reviewer.scope.includes(pool)) return false;
  const assigned = ctx.assignments.some(
    (a) => a.reviewerId === p.personId && a.submissionId === s.id,
  );
  return assigned && isReviewable(s) && (test || reviewersCanRead(ctx.phase));
}

function personAccess(p: PersonViewer, ctx: SubmissionContext, baseline: Access): Access {
  const { submission: s } = ctx;
  // Contributor rule: your own work, always as a submitter, whatever else you are. An invitee
  // already counts (and is conflicted from the moment of the invitation). Someone who declined
  // or left is no longer a contributor; their invitation conflict keeps them out as a reviewer.
  const mine = ctx.contributions.find((c) => c.personId === p.personId);
  if (mine?.status === "confirmed") return "submitter";
  if (mine?.status === "invited") return "invitee";

  // Nobody but contributors sees work that was never submitted.
  if (isNeverSubmitted(s)) return baseline;

  // Conflict rule: conflicted chairs and reviewers see only what the public sees.
  if (isConflicted(p.personId, ctx)) return baseline;

  if (isConferenceChair(p, s.conferenceId)) return "chair";

  const trackChair = hasRole(p, s.conferenceId, ["track_chair"]);
  if (
    trackChair &&
    (trackChair.scope.length === 0 || (s.trackKey && trackChair.scope.includes(s.trackKey)))
  ) {
    return "chair";
  }

  // Reviewer rule: only assigned reviewers, only in pools they serve, only once submitted, and
  // only once the conference is in review. Before that an assigned reviewer gets what a
  // stranger gets, and so does a reviewer whose assignment was released: it is no longer there.
  if (isAssignedReviewer(p, ctx)) return `reviewer_${effectiveBlindMode(ctx.config, s.typeKey)}`;
  return baseline;
}

/**
 * A test proposal (spec 04) is its people's, who are test people of its conference; once it
 * was sent in, the conference's chairs'; and its reviewers', who are test reviewers of its
 * conference assigned to it, as a real proposal is its reviewers': the reviewer's view under
 * the committee's blind mode, and no more. Nobody else is given anything of it: it is never
 * public whatever its status, and no agent of either tier reads it. Track chairs and real
 * reviewers have no part in it.
 */
function testSubmissionAccess(viewer: Viewer, ctx: SubmissionContext): Access {
  if (viewer.kind !== "person") return "none";
  // Only a test person of its conference is one of its people, whatever a row says: a real
  // person, or a test person of another conference, has no part in it.
  const mine = isTestPersonOf(viewer, ctx.submission.conferenceId)
    ? ctx.contributions.find((c) => c.personId === viewer.personId)
    : undefined;
  if (mine?.status === "confirmed") return "submitter";
  if (mine?.status === "invited") return "invitee";
  if (isNeverSubmitted(ctx.submission)) return "none";
  if (isConferenceChair(viewer, ctx.submission.conferenceId)) return "chair";
  // The reviewer rule, as for a real proposal: assigned, in a committee they review for, no
  // conflict with it or with one of its people. Only a test reviewer passes isAssignedReviewer
  // for a test proposal.
  if (isConflicted(viewer.personId, ctx) || !isAssignedReviewer(viewer, ctx)) return "none";
  return `reviewer_${effectiveBlindMode(ctx.config, ctx.submission.typeKey)}`;
}

/**
 * The single decision point for submission visibility. Projections render exactly what an
 * access level allows; routes and MCP tools never decide this themselves.
 */
export function submissionAccess(viewer: Viewer, ctx: SubmissionContext): Access {
  if (ctx.submission.test) return testSubmissionAccess(viewer, ctx);
  const baseline: Access = ctx.submission.status === "published" ? "public" : "none";
  // And the reverse: a test person (spec 04) is given of a real proposal what the public is,
  // whatever a row says of them. No real proposal has a test person on it, and none is theirs
  // to chair or to review.
  if (viewer.kind === "person" && viewer.testOf) return baseline;
  if (viewer.kind === "public") return baseline;
  if (viewer.kind === "person") return personAccess(viewer, ctx, baseline);

  // Agents: only for conferences their token names, only while the owner chairs it.
  if (viewer.conferenceId !== ctx.submission.conferenceId) return "none";
  // Of a published record an agent of tier M is given what the public is, less its people's
  // bios and links (spec 05, §1.4): whoever its owner is, it never gets the public's own view.
  const published: Access = viewer.tier === "M" ? "public_metadata" : "public";
  if (!isConferenceChair(viewer.owner, ctx.submission.conferenceId)) {
    return baseline === "public" ? published : baseline;
  }
  const owner = personAccess(viewer.owner, ctx, baseline);
  if (viewer.tier === "C") return owner;
  // Tier M: published records are public anyway; everything else collapses to metadata.
  if (ctx.submission.status === "published") return published;
  if (owner === "none") return "none";
  // A chair's agent looking at the chair's own submission must not learn who reviews it.
  return owner === "submitter" || owner === "invitee" ? "metadata_own" : "metadata";
}
