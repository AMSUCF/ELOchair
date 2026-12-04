import {
  type ConferenceConfig,
  type ConferenceRole,
  type InvitableRole,
  type LocalizedText,
  type Person,
  ROLE_INVITATIONS,
  type RoleInvitation,
  roleInvitationState,
} from "@elochair/schema";
import { isReviewable, type SubmissionContext, submissionAccess } from "./access";
import { isPractice } from "./practice";
import { isConferenceChair, type PersonViewer, type Viewer } from "./viewer";

/*
 * Who holds a role at a conference, and who has been invited to one (spec 03, §1.2).
 *
 * Three rules decide everything here:
 * - A person who holds a role is shown by their profile: their name and their address. A
 *   reviewer is shown by their profile's affiliation, country and languages as well.
 * - An invitation that has not been accepted is shown only as the chair typed it (the address,
 *   and whatever else the chair typed: a name, and from a pasted list an affiliation, a country
 *   and languages), never from the invited person's profile. It reads the same whether or not
 *   that address has an account, and whatever that account holds.
 * - What the chairs typed about someone stays the chairs' (spec 05, §1.7). Once the person has
 *   accepted, their profile is what is shown, and what the chairs typed fills in only the
 *   details the profile says nothing about, marked as typed by the chairs (reviewerDetails).
 *   It is in no view that anyone but a chair of the conference, in person, is given: not the
 *   invited person's, not a reviewer's, not an agent's.
 *
 * The page is for the conference's chairs, in person. An agent gets nothing, whatever its tier.
 */

/** A person may see and change who holds a role: a chair of that conference, in person. */
export function canManagePeople(viewer: Viewer, conferenceId: string): viewer is PersonViewer {
  return viewer.kind === "person" && isConferenceChair(viewer, conferenceId);
}

/** Everything needed to say who holds a role at a conference and who has been invited. */
export type PeopleRecord = {
  conferenceId: string;
  /** The conference's review pool keys, in the order of its configuration. */
  poolKeys: string[];
  /** Every role held at the conference. */
  grants: { personId: string; role: ConferenceRole; scope: string[] }[];
  /** What each reviewer said on accepting. A reviewer given the role on the server has none. */
  reviewerProfiles: { personId: string; languages: string[]; maxLoad: number }[];
  /** Person records. Only those of role holders are ever read. */
  people: Map<string, Person>;
  /**
   * The conference's role invitations, in any state. Those nobody accepted are listed; those
   * that were accepted are read for what the chairs typed about a reviewer (chairsTyped).
   */
  invitations: RoleInvitation[];
  /**
   * How many invitation emails the person looking has sent in the last 24 hours, at all
   * conferences: their own number, from which the page says how many a list can still send.
   */
  sentByViewer: number;
  /** The conference's submissions with their assignments, to count each reviewer's proposals. */
  submissions: SubmissionContext[];
  /**
   * Which reviews were sent: the proposal and the reviewer of each, and nothing of what it
   * says. A draft is its reviewer's own and is not among them.
   */
  sentReviews: readonly { submissionId: string; reviewerId: string }[];
};

/** A role holder, from their profile. The name is null while they have not set one. */
export type RoleHolder = { personId: string; displayName: string | null; email: string };

export type PeopleChair = RoleHolder & {
  /** The person looking: a chair cannot remove their own role. */
  you: boolean;
};

/** A detail of a reviewer that the chairs may have typed when they invited them. */
export type ReviewerDetail = "displayName" | "affiliation" | "country" | "worksIn";

export type PeopleReviewer = RoleHolder & {
  /**
   * Their affiliation, their country (its two-letter code) and the languages they work in: the
   * profile's, or else what the chairs typed when they invited them (reviewerDetails).
   */
  affiliation: string | null;
  country: string | null;
  worksIn: string[];
  /**
   * Which of the name, the affiliation, the country and the languages are not the profile's
   * but what the chairs typed: the page marks each as typed by the chairs.
   */
  typed: ReviewerDetail[];
  /**
   * The review pools the person reviews for: the scope of their role, in the configuration's
   * order. A role without a scope (only the server's `grant` command gives one) is every pool.
   * A key that is no longer a pool of the conference is kept, so that nobody is hidden.
   */
  pools: string[];
  /**
   * Proposals assigned to them, among those the person looking manages as a chair. A chair's
   * own proposals and those they have a conflict with are left out: who reviews those is not
   * theirs to learn, and a count would give it away.
   */
  assigned: number;
  /**
   * How many of those proposals have a review of theirs that was sent (sentCount): counted
   * over the same proposals, so it says nothing of the chair's own either.
   */
  sent: number;
  /** What they said on accepting; null and empty when they were given the role on the server. */
  maxLoad: number | null;
  languages: string[];
};

export type PeopleTrackChair = RoleHolder & { tracks: string[] };

/** An invitation nobody accepted, as the chair typed it. Nothing here is from a profile. */
export type PeopleInvitation = {
  id: string;
  role: InvitableRole;
  pools: string[];
  email: string;
  name: string | null;
  /** From a pasted list: an affiliation, a country (two-letter code) and languages (codes). */
  affiliation: string | null;
  country: string | null;
  languages: string[];
  lang: RoleInvitation["lang"];
  state: "waiting" | "expired" | "declined";
  sentAt: string;
  expiresAt: string;
  answeredAt: string | null;
};

export type PeopleView = {
  view: "people";
  chairs: PeopleChair[];
  reviewers: PeopleReviewer[];
  trackChairs: PeopleTrackChair[];
  invitations: PeopleInvitation[];
  /**
   * How many invitation emails the person looking can still send today (invitationsLeft): what
   * the confirmation of a pasted list counts with. The server counts again when it sends.
   */
  invitationsLeft: number;
};

/** How many of the day's invitation emails are left to someone who has sent `sent` of them. */
export const invitationsLeft = (sent: number): number =>
  Math.max(0, ROLE_INVITATIONS.perInviterPerDay - sent);

/**
 * What the chairs typed about someone when they invited them (spec 05, §1.7). It is the
 * chairs' own: no view that anyone else is given holds it.
 */
export type ChairsTyped = {
  name: string | null;
  affiliation: string | null;
  country: string | null;
  languages: string[];
};

const said = (text: string | null | undefined): string | null => text?.trim() || null;

/** What is read of an invitation for what the chairs typed on it. */
export type TypedOnInvitation = Pick<
  RoleInvitation,
  | "id"
  | "conferenceId"
  | "personId"
  | "role"
  | "answer"
  | "answeredAt"
  | "invitedName"
  | "invitedAffiliation"
  | "invitedCountry"
  | "invitedLanguages"
>;

/**
 * What the chairs typed about a reviewer of a conference: read from the invitations to review
 * there that the person accepted, and from no other. Where several say something about a
 * detail, the one that was answered last counts. An invitation that was not accepted is shown
 * as it was typed, in the list of invitations, and gives a role holder nothing.
 */
export function chairsTyped(
  invitations: readonly TypedOnInvitation[],
  conferenceId: string,
  personId: string,
): ChairsTyped {
  const accepted = invitations
    .filter(
      (inv) =>
        inv.conferenceId === conferenceId &&
        inv.personId === personId &&
        inv.role === "reviewer" &&
        inv.answer === "accepted",
    )
    .sort(
      (a, b) =>
        (b.answeredAt ?? "").localeCompare(a.answeredAt ?? "") || b.id.localeCompare(a.id, "en"),
    );
  const latest = <T>(of: (inv: TypedOnInvitation) => T | null): T | null => {
    for (const inv of accepted) {
      const value = of(inv);
      if (value !== null) return value;
    }
    return null;
  };
  return {
    name: latest((inv) => said(inv.invitedName)),
    affiliation: latest((inv) => said(inv.invitedAffiliation)),
    country: latest((inv) => said(inv.invitedCountry)),
    languages: [
      ...(latest((inv) => (inv.invitedLanguages.length ? inv.invitedLanguages : null)) ?? []),
    ],
  };
}

/**
 * A reviewer's details as the chairs are shown them, and as the app uses them (spec 05, §1.7).
 * For each detail the person's own profile is what counts once it says something. What the
 * chairs typed fills in only where the profile says nothing, and is then named in `typed`, so
 * that every screen can say that it was typed by the chairs and is not the person's own word.
 */
export function reviewerDetails(
  profile: Pick<Person, "displayName" | "affiliation" | "country" | "languages"> | undefined,
  typed: ChairsTyped,
): {
  displayName: string | null;
  affiliation: string | null;
  country: string | null;
  worksIn: string[];
  typed: ReviewerDetail[];
} {
  const marks: ReviewerDetail[] = [];
  const pick = (detail: ReviewerDetail, own: string | null, chairs: string | null) => {
    if (own !== null) return own;
    if (chairs !== null) marks.push(detail);
    return chairs;
  };
  const displayName = pick("displayName", said(profile?.displayName), typed.name);
  const affiliation = pick("affiliation", said(profile?.affiliation), typed.affiliation);
  const country = pick("country", said(profile?.country), typed.country);
  const own = profile?.languages ?? [];
  if (own.length === 0 && typed.languages.length > 0) marks.push("worksIn");
  return {
    displayName,
    affiliation,
    country,
    worksIn: [...(own.length > 0 ? own : typed.languages)],
    typed: marks,
  };
}

/** A reviewer's pools as the People page shows them (see PeopleReviewer.pools). */
export function reviewerPools(scope: readonly string[], poolKeys: readonly string[]): string[] {
  if (scope.length === 0) return [...poolKeys];
  return [
    ...poolKeys.filter((k) => scope.includes(k)),
    ...scope.filter((k) => !poolKeys.includes(k)),
  ];
}

/**
 * How many proposals are assigned to a reviewer, as one chair may know it: counted over the
 * submissions that chair manages as a chair (submissionAccess), and no others. An assignment
 * that was released is no longer one, so it is not counted; and neither is one to a proposal its
 * reviewers no longer read (a withdrawn one): that is nobody's work. It is the reviewer's load wherever a chair is
 * shown one (the People page, and the list a chair assigns from).
 */
export function assignedCount(
  viewer: PersonViewer,
  reviewerId: string,
  submissions: readonly SubmissionContext[],
): number {
  let n = 0;
  for (const s of submissions) {
    if (!isReviewable(s.submission)) continue;
    if (!s.assignments.some((a) => a.reviewerId === reviewerId)) continue;
    if (submissionAccess(viewer, s) === "chair") n += 1;
  }
  return n;
}

/**
 * How many of a reviewer's assigned proposals have a review of theirs that was sent, as one
 * chair may know it: counted exactly where assignedCount counts, so it is never more than that
 * number, and a chair's own proposals and conflicts are left out of both.
 */
export function sentCount(
  viewer: PersonViewer,
  reviewerId: string,
  submissions: readonly SubmissionContext[],
  sentReviews: readonly { submissionId: string; reviewerId: string }[],
): number {
  const sent = new Set(
    sentReviews.filter((r) => r.reviewerId === reviewerId).map((r) => r.submissionId),
  );
  let n = 0;
  for (const s of submissions) {
    if (!sent.has(s.submission.id) || !isReviewable(s.submission)) continue;
    if (!s.assignments.some((a) => a.reviewerId === reviewerId)) continue;
    if (submissionAccess(viewer, s) === "chair") n += 1;
  }
  return n;
}

/** By name, then by address: the same order every time, whatever order they were given in. */
export const byName = <T extends RoleHolder>(list: T[]): T[] =>
  [...list].sort(
    (a, b) =>
      (a.displayName ?? "").localeCompare(b.displayName ?? "", "en") ||
      a.email.localeCompare(b.email, "en") ||
      a.personId.localeCompare(b.personId, "en"),
  );

/**
 * The People page, for a chair of the conference in person; null for everyone else.
 * `now` decides which waiting invitations have expired.
 */
export function projectPeople(viewer: Viewer, rec: PeopleRecord, now: Date): PeopleView | null {
  if (!canManagePeople(viewer, rec.conferenceId)) return null;
  const holder = (personId: string): RoleHolder => {
    const p = rec.people.get(personId);
    return { personId, displayName: p?.displayName ?? null, email: p?.email ?? "" };
  };
  const holding = (roles: readonly ConferenceRole[]) => [
    ...new Set(rec.grants.filter((g) => roles.includes(g.role)).map((g) => g.personId)),
  ];
  const scopeOf = (personId: string, role: ConferenceRole) =>
    rec.grants.find((g) => g.personId === personId && g.role === role)?.scope ?? [];
  const profiles = new Map(rec.reviewerProfiles.map((p) => [p.personId, p]));

  const invitations: PeopleInvitation[] = [];
  for (const inv of rec.invitations) {
    if (inv.conferenceId !== rec.conferenceId) continue;
    const state = roleInvitationState(inv, now);
    // Accepted: the person is listed as a role holder. Cancelled: the chairs took it away.
    if (state === "accepted" || state === "cancelled") continue;
    invitations.push({
      id: inv.id,
      role: inv.role,
      pools: [...inv.pools],
      email: inv.invitedEmail,
      name: inv.invitedName,
      affiliation: inv.invitedAffiliation,
      country: inv.invitedCountry,
      languages: [...inv.invitedLanguages],
      lang: inv.lang,
      state,
      sentAt: inv.sentAt,
      expiresAt: inv.expiresAt,
      answeredAt: inv.answeredAt,
    });
  }
  // Newest first, then by address and role: by what the invitation itself holds, never by
  // anything of a profile, and the same order every time.
  invitations.sort(
    (a, b) =>
      b.sentAt.localeCompare(a.sentAt) ||
      a.email.localeCompare(b.email, "en") ||
      a.role.localeCompare(b.role, "en") ||
      a.id.localeCompare(b.id, "en"),
  );

  return {
    view: "people",
    // `admin` means nothing more than `chair`: both are shown as chairs, each person once.
    chairs: byName(
      holding(["chair", "admin"]).map((id) => ({ ...holder(id), you: id === viewer.personId })),
    ),
    reviewers: byName(
      holding(["reviewer"]).map((id) => {
        const profile = profiles.get(id);
        return {
          ...holder(id),
          // The profile's, or else what the chairs typed when they invited them, marked.
          ...reviewerDetails(
            rec.people.get(id),
            chairsTyped(rec.invitations, rec.conferenceId, id),
          ),
          pools: reviewerPools(scopeOf(id, "reviewer"), rec.poolKeys),
          assigned: assignedCount(viewer, id, rec.submissions),
          sent: sentCount(viewer, id, rec.submissions, rec.sentReviews),
          maxLoad: profile?.maxLoad ?? null,
          languages: [...(profile?.languages ?? [])],
        };
      }),
    ),
    trackChairs: byName(
      holding(["track_chair"]).map((id) => ({
        ...holder(id),
        tracks: [...scopeOf(id, "track_chair")],
      })),
    ),
    invitations,
    invitationsLeft: invitationsLeft(rec.sentByViewer),
  };
}

/**
 * What became of one row of a pasted list of reviewers (spec 05, §1.7), in the order the rows
 * were sent in:
 * - `sent`: an invitation went out;
 * - `already_has_role`: the address already reviews for this conference;
 * - `already_invited`: an invitation to review is waiting for an answer;
 * - `over_limit`: not sent and not kept, because of the day's limits (the chair's, or the
 *   address's): one answer for both, as for a single invitation;
 * - `refused`: not an invitation the server takes, and why. `invalid` names the values that
 *   were not of their kind; `cannot_be_invited` is a test person's address; `twice` is an
 *   address that an earlier row of the same list has.
 */
export type ListRowResult =
  | { outcome: "sent" | "already_has_role" | "already_invited" | "over_limit" }
  | { outcome: "refused"; reason: "cannot_be_invited" | "twice" }
  | { outcome: "refused"; reason: "invalid"; paths: string[] };

export type InvitedListView = {
  view: "invited_list";
  /** One answer for each row, in the order of the request. */
  results: ListRowResult[];
  /** How many invitations went out. */
  sent: number;
  /** How many more the chair can send today. */
  invitationsLeft: number;
};

/**
 * What a chair is told after inviting a list, row by row; null for everyone else. Nothing in it
 * is a person's: no address, no name, nothing that was typed. A row is named by its place in
 * the list the chair sent.
 */
export function projectInvitedList(
  viewer: Viewer,
  conferenceId: string,
  done: { results: readonly ListRowResult[]; sentByViewer: number },
): InvitedListView | null {
  if (!canManagePeople(viewer, conferenceId)) return null;
  return {
    view: "invited_list",
    results: done.results.map((r) =>
      r.outcome === "refused" && r.reason === "invalid" ? { ...r, paths: [...r.paths] } : { ...r },
    ),
    sent: done.results.filter((r) => r.outcome === "sent").length,
    invitationsLeft: invitationsLeft(done.sentByViewer),
  };
}

/** What the invitation page shows whoever holds the link. Nothing a chair typed but the address. */
export type RoleInvitationView = {
  view: "role_invitation";
  /** `practice`: the invitation is to a practice conference (spec 07), and says so. */
  conference: { slug: string; title: LocalizedText; practice?: true };
  role: InvitableRole;
  /** The review pools a reviewer is invited to, as the conference names them. */
  pools: { key: string; name: LocalizedText }[];
  /** The address the invitation was sent to: the role goes to it, whoever opens the link. */
  email: string;
  lang: RoleInvitation["lang"];
  expiresAt: string;
  /** Accepting needs a name in the invitee's own words: their profile has none yet. */
  nameNeeded: boolean;
};

/**
 * The review pools of an invitation that the conference still has, in its configuration's
 * order. Accepting gives the reviewer's role for these and no others: never for none, which on
 * a role would mean every pool.
 */
export function invitedPools(
  inv: Pick<RoleInvitation, "pools">,
  config: Pick<ConferenceConfig, "reviewPools">,
): { key: string; name: LocalizedText }[] {
  return config.reviewPools
    .filter((p) => inv.pools.includes(p.key))
    .map((p) => ({ key: p.key, name: { ...p.name } }));
}

/**
 * An invitation as the holder of its link sees it, while it can still be answered; null once
 * it is answered, cancelled or expired, when a reviewer's pools are all gone from the
 * conference, and for agents, who never read or answer invitations. Nothing the chairs typed
 * about the invitee is shown but the address: not the name, and not the affiliation, the
 * country or the languages of a pasted list. Those are for the chairs only.
 */
export function projectRoleInvitation(
  viewer: Viewer,
  inv: RoleInvitation,
  conference: { slug: string; config: ConferenceConfig; practiceOf?: string | null },
  invitee: Pick<Person, "displayName"> | undefined,
  now: Date,
): RoleInvitationView | null {
  if (viewer.kind === "agent") return null;
  if (roleInvitationState(inv, now) !== "waiting") return null;
  const pools = invitedPools(inv, conference.config);
  if (inv.role === "reviewer" && pools.length === 0) return null;
  return {
    view: "role_invitation",
    conference: {
      slug: conference.slug,
      title: { ...conference.config.title },
      ...(isPractice(conference) ? { practice: true as const } : {}),
    },
    role: inv.role,
    pools: inv.role === "reviewer" ? pools : [],
    email: inv.invitedEmail,
    lang: inv.lang,
    expiresAt: inv.expiresAt,
    nameNeeded: !invitee?.displayName?.trim(),
  };
}
