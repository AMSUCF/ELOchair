import { isTestAddress, type Person } from "@elochair/schema";
import { type SubmissionContext, submissionAccess } from "./access";
import { canActOnSubmission } from "./actions";
import type { Viewer } from "./viewer";

/*
 * The address check (spec 05, §1.3). Someone adding a person to their proposal types an
 * address, and is told whether an account uses it already or the person will make one when
 * they accept. That is all: one word out of a short list, never a name, an affiliation or
 * anything else of the person.
 *
 * It tells a signed-in author whether an address has an account. The owner decided that on
 * 2026-12-02; everywhere else the app still keeps it (an invitation is shown as it was typed
 * until it is answered, to its owner and to the chairs alike).
 */

/**
 * What the check says.
 * - `account`, `no_account`: the two answers for a real proposal.
 * - `cannot_be_invited`: a real proposal and an address nobody can be invited by, which is what
 *   the invitation itself would say (spec 04, §1.3).
 * - `test_person`, `test_people_only`: a test proposal takes its conference's test people only
 *   (spec 04, §1.4), so there the check says whether the address is one of them, and nothing
 *   of real accounts.
 */
export const ADDRESS_ANSWERS = [
  "account",
  "no_account",
  "cannot_be_invited",
  "test_person",
  "test_people_only",
] as const;
export type AddressAnswer = (typeof ADDRESS_ANSWERS)[number];

export type AddressCheck = { view: "address_check"; answer: AddressAnswer };

/**
 * What the server found for the address. The policy reads two things of it, and gives out
 * neither: whether there is a person at all, and whether that person is somebody's own.
 */
export type AddressFacts = {
  /** The person who holds the address, if there is one. */
  person: Person | null;
  /** Whether anyone has ever signed in with the address. */
  signedIn: boolean;
  /** Whether the address is a test person's of the proposal's own conference. */
  testPersonHere: boolean;
};

/**
 * Who may ask: whoever may add people to the proposal, at the moment they may. That is its
 * owner, in person, while it is a draft or submitted (`manage_contributors`): never an agent,
 * never the public, never a co-author, a reviewer or a chair, and nobody for a proposal that
 * takes no more people. Whether the call still allows it is the route's to ask (timingAllows),
 * as it is for the invitation itself.
 */
export function mayCheckAddress(viewer: Viewer, ctx: SubmissionContext): boolean {
  if (viewer.kind !== "person") return false;
  if (submissionAccess(viewer, ctx) === "none") return false;
  return canActOnSubmission(viewer, ctx, "manage_contributors");
}

/**
 * Whether an address has an account: a person holds it who is somebody's own. Inviting an
 * address makes a row for it with nothing on it, which is nobody's account yet; it becomes one
 * when its person signs in, or gives their name (confirming an invitation asks for it).
 */
function hasAccount(facts: AddressFacts): boolean {
  if (!facts.person) return false;
  return facts.signedIn || Boolean(facts.person.displayName?.trim());
}

/** The check's answer for a viewer, or null for anyone who may not ask. */
export function projectAddressCheck(
  viewer: Viewer,
  ctx: SubmissionContext,
  email: string,
  facts: AddressFacts,
): AddressCheck | null {
  if (!mayCheckAddress(viewer, ctx)) return null;
  const answer = (a: AddressAnswer): AddressCheck => ({ view: "address_check", answer: a });
  // A test proposal's people are test people of its conference: the question there is whether
  // the address is one of them. No real account is looked at, whatever was handed in.
  if (ctx.submission.test) return answer(facts.testPersonHere ? "test_person" : "test_people_only");
  // A test person's address cannot be invited from a real proposal, whoever's it is and
  // whether or not it is anyone's: the same answer for the whole domain.
  if (isTestAddress(email)) return answer("cannot_be_invited");
  return answer(hasAccount(facts) ? "account" : "no_account");
}
