import {
  type ConferenceConfig,
  type Contribution,
  effectiveBlindMode,
  findType,
  type IdentityHint,
  type Person,
  type SelfIdWarning,
  type Submission,
  type SubmissionIssue,
  selfIdentificationWarnings,
  validateSubmission,
} from "@elochair/schema";

/*
 * Facts derived from a submission and its people. Projections decide who sees them; these
 * functions only compute.
 *
 * What a proposal shows of a person is its own entry for them (spec 05, §1.4): the name, the
 * affiliation, the bio and the link the owner keeps there. It is never their profile, which
 * stays the account's own. Two things are still the account's: its address, which is the
 * person's once they confirm, and what only the chairs read of someone confirmed (country,
 * pronouns, ORCID iD: projections.ts).
 */

export type ShownIdentity = {
  displayName: string | null;
  affiliation: string | null;
  email: string | null;
  bio: string | null;
  link: string | null;
};

const text = (value: string | null | undefined): string | null => (value?.trim() ? value : null);

/**
 * How a person on a proposal appears in every view that may show them, the chair's included:
 * by the proposal's entry for them, while they are on it. Someone who declined or left has no
 * entry: what is left of them, for the chairs alone, is what the owner typed when inviting,
 * and an entry found on such a row all the same (an older version of the app could leave one)
 * is shown to nobody.
 *
 * The address is the account's own once the person has confirmed, and what the owner typed
 * until then: an invitation shows nothing of an account.
 */
export function shownIdentity(c: Contribution, person: Person | undefined): ShownIdentity {
  if (c.status === "declined") {
    return {
      displayName: c.invitedName,
      affiliation: c.invitedAffiliation,
      email: c.invitedEmail,
      bio: null,
      link: null,
    };
  }
  return {
    displayName: text(c.entry?.name),
    affiliation: text(c.entry?.affiliation),
    email: c.status === "confirmed" ? (person?.email ?? null) : c.invitedEmail,
    bio: text(c.entry?.bio),
    link: text(c.entry?.link),
  };
}

const live = (cs: Contribution[]) => cs.filter((c) => c.status !== "declined");

/**
 * Identity details to look for in anonymized text: the names and affiliations the proposal
 * holds for its people (their entries), and for each the address shown with them. An ORCID iD
 * is the account's own, and is looked for once its person has confirmed.
 */
export function identityHints(
  contributions: Contribution[],
  people: Map<string, Person>,
): IdentityHint[] {
  return live(contributions).map((c) => {
    const p = people.get(c.personId);
    const shown = shownIdentity(c, p);
    return {
      displayName: shown.displayName,
      affiliation: shown.affiliation,
      email: shown.email ?? "",
      orcid: c.status === "confirmed" ? (p?.orcid ?? null) : null,
    };
  });
}

/** Text reviewers read in double-blind review; empty for other blind modes. */
export function blindTexts(
  config: ConferenceConfig,
  s: Submission,
): { path: string; text: string }[] {
  if (effectiveBlindMode(config, s.typeKey) !== "double") return [];
  const type = findType(config, s.typeKey);
  const texts = [
    { path: "title", text: s.title },
    { path: "abstract", text: s.abstract },
  ];
  for (const f of type?.fields ?? []) {
    const v = s.fields[f.key];
    if (f.identifying || typeof v !== "string") continue;
    texts.push({ path: `fields.${f.key}`, text: v });
  }
  return texts;
}

export function selfIdFindings(
  config: ConferenceConfig,
  s: Submission,
  contributions: Contribution[],
  people: Map<string, Person>,
): SelfIdWarning[] {
  return selfIdentificationWarnings(blindTexts(config, s), identityHints(contributions, people));
}

/**
 * Rule violations. Whether a person has a name is read from the proposal's entry for them: a
 * profile has no part in what keeps a proposal valid.
 */
export function submissionIssues(
  config: ConferenceConfig,
  s: Submission,
  contributions: Contribution[],
): SubmissionIssue[] {
  return validateSubmission(
    config,
    s,
    contributions.map((c) => ({
      role: c.role,
      status: c.status,
      hasName: shownIdentity(c, undefined).displayName !== null,
    })),
  );
}
