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
 * Identity details to look for in anonymized text. Two things are looked for, for everyone who
 * is on the proposal:
 * - **what the proposal says of them**: the name and the affiliation of their entry (spec 05,
 *   §1.4), which is what the program prints, and the name a work credits them under where
 *   the format asks for one (spec 08, §2);
 * - **who they are**: what was looked for before there were entries. For someone who has
 *   confirmed that is their account's own name, affiliation, address and ORCID iD; for
 *   someone who is invited, what the owner typed when inviting, and nothing of their account.
 * An entry can be given any name ("X"), and the text would still name its author: so the
 * account of whoever has confirmed is looked for as it always was, and the scan is never
 * weaker than it was for any proposal. Whatever the earlier scan found, this one finds.
 *
 * The account's values are used here to look, and are handed to nobody: a finding is told to
 * the proposal's people as the place and the kind of what was found (projectCheck: "the
 * abstract mentions an author's name"), never as the words that matched or whose they are, and
 * to chairs and agents as a number. An invited person's account is never looked for, so
 * nothing about it can be learnt from a finding.
 */
export function identityHints(
  contributions: Contribution[],
  people: Map<string, Person>,
): IdentityHint[] {
  return live(contributions).flatMap((c) => {
    const p = people.get(c.personId);
    const confirmed = c.status === "confirmed" && p !== undefined;
    const shown = shownIdentity(c, p);
    // Who they are, as it was looked for before the entries: the account once confirmed,
    // what was typed until then.
    const themself: IdentityHint = confirmed
      ? { displayName: p.displayName, affiliation: p.affiliation, email: p.email, orcid: p.orcid }
      : {
          displayName: c.invitedName,
          affiliation: c.invitedAffiliation,
          email: c.invitedEmail ?? "",
          orcid: null,
        };
    // What the proposal says of them, where it says something else: a name and an
    // affiliation. The address and the ORCID iD are looked for above, once.
    const entry: IdentityHint = {
      displayName: shown.displayName,
      affiliation: shown.affiliation,
      email: "",
      orcid: null,
    };
    const same =
      entry.displayName === themself.displayName && entry.affiliation === themself.affiliation;
    // The name a work credits them under (spec 08, §2) names them as their own does.
    const credited = c.entry?.entity?.creditedAs?.trim();
    const alias: IdentityHint[] =
      credited && credited !== themself.displayName && credited !== entry.displayName
        ? [{ displayName: credited, affiliation: null, email: "", orcid: null }]
        : [];
    return [...(same ? [themself] : [themself, entry]), ...alias];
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
    if (f.identifying) continue;
    // A files field that reviewers are shown (spec 05, §1.5): what its pictures are said to
    // show is text they read, and is looked through like any other. The pictures are not.
    if (f.kind === "files") {
      const said = (s.files ?? []).filter((x) => x.fieldKey === f.key).map((x) => x.description);
      if (said.length > 0) texts.push({ path: `fields.${f.key}`, text: said.join("\n") });
      continue;
    }
    const v = s.fields[f.key];
    if (typeof v !== "string") continue;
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
