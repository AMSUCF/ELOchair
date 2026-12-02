import {
  type Contribution,
  type Submission,
  WITHDRAW_PHASES as WITHDRAWABLE,
} from "@elochair/schema";
import type { Viewer } from "./viewer";

/*
 * Who may change a submission, and when. Like submissionAccess(), this is the single place the
 * rule lives; routes ask, they do not decide. Agents never change submissions.
 */

export type SubmissionAction =
  /** Change title, abstract, fields, track, topics, language, mode (type only while a draft). */
  | "edit"
  /** Invite, re-role, reorder, resend to or remove co-authors. */
  | "manage_contributors"
  | "submit"
  /** Back to draft (before the close), e.g. to change format or swap a whole panel. */
  | "unsubmit"
  | "withdraw"
  | "delete_draft"
  /**
   * Confirm or decline one's own pending invitation. Declining is possible whatever the status
   * (withdrawn work included); confirming also needs an open call and live work, which the route
   * checks.
   */
  | "answer_invitation"
  /** A confirmed co-author (not the owner) takes themselves off, whatever the status. */
  | "leave";

/**
 * When each action is possible: "open_call" needs isCallOpen(); "withdraw_phases" needs the
 * conference in one of WITHDRAW_PHASES; "always" needs nothing beyond the status rules below.
 * Answering an invitation is "always" so that declining is always possible; confirming
 * additionally needs an open call, which the route checks.
 */
export const ACTION_TIMING: Record<SubmissionAction, "open_call" | "withdraw_phases" | "always"> = {
  edit: "open_call",
  manage_contributors: "open_call",
  submit: "open_call",
  unsubmit: "open_call",
  delete_draft: "open_call",
  withdraw: "withdraw_phases",
  answer_invitation: "always",
  leave: "always",
};

/** As a set of plain strings, for a phase read from the database (the list is the schema's). */
export const WITHDRAW_PHASES: ReadonlySet<string> = new Set(WITHDRAWABLE);

/**
 * Whether the conference, as it stands, lets an action on a proposal happen now. A test
 * proposal (spec 04) is not bound by the call or the phase: its people start, edit, submit,
 * take back and withdraw whatever the dates say, so that a chair can try an author's screens
 * without opening or closing the real call. `test` says which it is, and nothing else is
 * pretended: a real proposal is bound exactly as ACTION_TIMING says.
 */
export function timingAllows(
  action: SubmissionAction | "start" | "confirm_invitation",
  at: { test: boolean; callOpen: boolean; phase: string },
): boolean {
  if (at.test) return true;
  if (action === "start" || action === "confirm_invitation") return at.callOpen;
  const timing = ACTION_TIMING[action];
  if (timing === "open_call") return at.callOpen;
  if (timing === "withdraw_phases") return WITHDRAW_PHASES.has(at.phase);
  return true;
}

const EDITABLE = new Set<Submission["status"]>(["draft", "submitted"]);

export function canActOnSubmission(
  viewer: Viewer,
  ctx: {
    submission: Pick<Submission, "status" | "ownerPersonId">;
    contributions: Pick<Contribution, "personId" | "status">[];
  },
  action: SubmissionAction,
): boolean {
  if (viewer.kind !== "person") return false;
  const status = ctx.submission.status;
  const isOwner = ctx.submission.ownerPersonId === viewer.personId;
  const mine = ctx.contributions.find((c) => c.personId === viewer.personId);

  switch (action) {
    case "edit":
    case "manage_contributors":
      return isOwner && EDITABLE.has(status);
    case "submit":
    case "delete_draft":
      return isOwner && status === "draft";
    case "unsubmit":
    case "withdraw":
      return isOwner && status === "submitted";
    // A person must always be able to refuse authorship: no status or phase check here.
    case "answer_invitation":
      return mine?.status === "invited";
    case "leave":
      return !isOwner && mine?.status === "confirmed";
  }
}
