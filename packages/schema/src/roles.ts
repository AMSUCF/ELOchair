import type { SubmissionType } from "./config";

/*
 * The roles of the people on a proposal (spec 05, §1.1). Zod-free, so that the browser offers
 * the roles the server accepts: the schema's `ContributionRole` (config.ts) is made from this
 * list, and nothing else lists them.
 *
 * There are five, and they stay five: the presenter cap, the exports and the emails read a
 * role by its key. A format may say which of them it offers and what it calls each
 * (`submissionTypes[].roles`); a format that says nothing offers all five under the names of
 * the app's catalogs, as every format did before formats could say.
 */

export const CONTRIBUTION_ROLES = [
  "lead",
  "presenter",
  "coauthor",
  "panelist",
  "moderator",
] as const;

type Role = (typeof CONTRIBUTION_ROLES)[number];

/** What this reads of a format: an unknown format (a key no longer in the call) offers all five. */
type Format = Pick<SubmissionType, "roles"> | undefined;

/** The roles a format offers, in its own order: its list, or all five. */
export function rolesOffered(type: Format): Role[] {
  return type?.roles ? type.roles.map((r) => r.key) : [...CONTRIBUTION_ROLES];
}

/** Whether a format offers a role. A role it does not offer is refused where one is chosen. */
export function offersRole(type: Format, role: string): boolean {
  return (rolesOffered(type) as string[]).includes(role);
}

/**
 * What the person who starts a proposal is unless they choose another: the first role the
 * format offers. That is "lead" for a format without a list.
 */
export function startingRole(type: Format): Role {
  return rolesOffered(type)[0] ?? "lead";
}

/**
 * The format's own words for a role, in the conference's languages, where it has them. Absent
 * for a format without a list, and for a role the format does not offer (one a proposal kept
 * from before): the app's catalogs name those.
 */
export function roleLabel(type: Format, role: string): Record<string, string> | undefined {
  return type?.roles?.find((r) => r.key === role)?.label;
}

/**
 * The roles someone can be invited as: the format's, without "lead". The lead is chosen among
 * the people who have confirmed, never given with an invitation.
 */
export function invitableRoles(type: Format): Exclude<Role, "lead">[] {
  return rolesOffered(type).filter((r): r is Exclude<Role, "lead"> => r !== "lead");
}

/**
 * What "Add a person" begins with, until the owner chooses another: the format's next role
 * after the one a proposal is started with (a panel's panelists, after whoever organizes it),
 * or the only one there is. Null for a format nobody can be added to.
 */
export function addedRole(type: Format): Exclude<Role, "lead"> | null {
  const invitable = invitableRoles(type);
  return invitable.find((r) => r !== startingRole(type)) ?? invitable[0] ?? null;
}
