import { z } from "zod";
import { ContributionRole, Key } from "./config";
import { DECISION_OUTCOMES } from "./decisions";
import { FILE_KINDS } from "./files";
import { LanguageCode } from "./i18n";
import { MAIL_LANGUAGES } from "./messages";
import { RECOMMENDATIONS } from "./reviewForm";

export const Id = z.uuid();

export const Person = z.object({
  id: Id,
  email: z.email(),
  displayName: z.string().min(1).nullable(),
  orcid: z
    .string()
    .regex(/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/, "expected an ORCID iD like 0000-0002-1825-0097")
    .nullable(),
  affiliation: z.string().nullable(),
  /** ISO 3166-1 alpha-2 */
  country: z.string().length(2).nullable(),
  languages: z.array(LanguageCode),
  /**
   * Bios per language ({ en: "...", es: "..." }): the account's own. A proposal holds one bio
   * of its own for each of its people (PersonEntry), which may start from these.
   */
  bios: z.record(LanguageCode, z.string()),
  pronouns: z.string().nullable(),
  /**
   * The language the person last used the site in: that of the page on which they last signed
   * in, accepted or confirmed an invitation, or saved their profile. Null or absent for someone
   * who has done none of these; an invitation's own language then stands in (the server seeds
   * it). It is read for one thing, the language of their mail (`mailLanguageFor`), and no view
   * of anyone shows it.
   */
  siteLanguage: z.enum(MAIL_LANGUAGES).nullable().optional(),
});
export type Person = z.infer<typeof Person>;

export const SubmissionStatus = z.enum([
  "draft",
  "submitted",
  "withdrawn",
  "accepted",
  "waitlisted",
  "rejected",
  "confirmed",
  "published",
]);
export type SubmissionStatus = z.infer<typeof SubmissionStatus>;

export const FieldValue = z.union([z.string(), z.array(z.string()), z.boolean(), z.number()]);
export type FieldValue = z.infer<typeof FieldValue>;

/** How a contributor intends to take part; required when the conference is hybrid. */
export const ParticipationMode = z.enum(["in_person", "online", "undecided"]);
export type ParticipationMode = z.infer<typeof ParticipationMode>;

/**
 * One file of a proposal (spec 05, §1.5): a picture someone added under one of the files
 * fields of its format. The file itself is on the server's disk, under a name of the app's own
 * making that is no part of this record and is told to nobody; the database holds this row.
 * - `kind`, `bytes`, `width` and `height` describe the file as it is stored: the picture was
 *   decoded and written again on arrival, without anything hidden inside it.
 * - `description` is what the picture shows, in the words of whoever added it. It is the
 *   picture's text alternative wherever the app shows it.
 * - Nothing of the name the file had on its owner's device is kept anywhere.
 */
export const SubmissionFile = z.object({
  id: Id,
  /** The files field of the proposal's format that this file answers. */
  fieldKey: Key,
  kind: z.enum(FILE_KINDS),
  bytes: z.int().min(1),
  width: z.int().min(1),
  height: z.int().min(1),
  description: z.string(),
  /** Who added it. Null only once that person's record has been deleted. */
  addedByPersonId: Id.nullable(),
  addedAt: z.iso.datetime({ offset: true }),
});
export type SubmissionFile = z.infer<typeof SubmissionFile>;

export const Submission = z.object({
  id: Id,
  conferenceId: Id,
  /** The person who created it: the only one who may change it. Never changes in this phase. */
  ownerPersonId: Id,
  /** Increases on every change; writes must send the version they edited. */
  version: z.int().min(1),
  typeKey: Key,
  trackKey: Key.nullable(),
  topicKeys: z.array(Key),
  language: LanguageCode,
  title: z.string(),
  abstract: z.string(),
  fields: z.record(Key, FieldValue),
  participationMode: ParticipationMode.nullable(),
  status: SubmissionStatus,
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  submittedAt: z.iso.datetime({ offset: true }).nullable(),
  /**
   * A test proposal (spec 04): started by one of its conference's test authors, and a test
   * proposal for good. Set at creation and never changed. Absent means no.
   */
  test: z.boolean().optional(),
  /**
   * The proposal's files (spec 05, §1.5), in the order they were added: the answers to the
   * files fields of its format, each file under its field's key. They are rows of their own,
   * never part of `fields`. Absent means none.
   */
  files: z.array(SubmissionFile).optional(),
});
export type Submission = z.infer<typeof Submission>;

/**
 * The owner is confirmed on creation. Co-authors are invited until they confirm. Declining (or
 * leaving) keeps the row as "declined": it is evidence, and the invitation conflict stays.
 */
export const ContributionStatus = z.enum(["invited", "confirmed", "declined"]);
export type ContributionStatus = z.infer<typeof ContributionStatus>;

/**
 * What a proposal holds about one of its people (spec 05, §1.4): the name as it should appear,
 * an affiliation, a bio and one link (a portfolio or a website). It is what the program will
 * print, and what every view of the proposal shows of that person: never their profile, which
 * stays the account's own.
 * - The proposal's owner keeps every entry, their own among them; someone who was invited and
 *   has confirmed can correct their own. The last save stands.
 * - It starts as the owner's profile for the owner, and as what the owner typed for someone
 *   invited: nothing of an invited person's account is put into it.
 * - `savedByPersonId` and `savedAt` say who last saved it and when. Both are null for an entry
 *   nobody has saved since it was made.
 */
/**
 * What ELMS, the archive's schema, records of whoever made a work (spec 08, §2): an "entity".
 * Held by the proposal's entry for the person, for the formats that ask (a format's
 * `entityRoles`), beside the name, the affiliation, the bio and the link.
 * - `type`: a person or a group ("Entity Type").
 * - `country`: where they are from, as profiles hold a country ("Entity Country of Origin").
 * - `creditedAs`: the name they are credited under, where it is not the entry's name ("Role
 *   Pseudonym").
 * - `relators`: what they did in making the work, as MARC relator codes ("Role", "Role
 *   Abbreviation"), each once, in the order given.
 * - `primary`: the lead entity in the production of the work ("Primary Role"). One person of
 *   a proposal at most.
 */
export const EntryEntity = z.object({
  type: z.enum(["person", "group"]).nullable(),
  country: z.string().length(2).nullable(),
  creditedAs: z.string().nullable(),
  relators: z.array(z.string()),
  primary: z.boolean(),
});
export type EntryEntity = z.infer<typeof EntryEntity>;

export const PersonEntry = z.object({
  name: z.string().nullable(),
  affiliation: z.string().nullable(),
  /** One bio, in whatever language it was written in. */
  bio: z.string().nullable(),
  /** One https address. */
  link: z.string().nullable(),
  /** What ELMS records of an entity (spec 08, §2). Left out where nothing was ever said. */
  entity: EntryEntity.optional(),
  savedByPersonId: Id.nullable(),
  savedAt: z.iso.datetime({ offset: true }).nullable(),
});
export type PersonEntry = z.infer<typeof PersonEntry>;

export const Contribution = z.object({
  submissionId: Id,
  personId: Id,
  role: ContributionRole,
  /** Order in the author list, starting at 0. */
  position: z.int().min(0),
  status: ContributionStatus,
  /**
   * What the owner typed when inviting: where the person's entry starts, and what is left of
   * them for the chairs once they decline or leave. An invitation reveals nothing about an
   * existing account.
   */
  invitedEmail: z.string().nullable(),
  invitedName: z.string().nullable(),
  invitedAffiliation: z.string().nullable(),
  /**
   * What the proposal holds about the person (spec 05, §1.4), while they are on it. Absent for
   * someone who declined or left: their entry went with them.
   */
  entry: PersonEntry.optional(),
});
export type Contribution = z.infer<typeof Contribution>;

export const ReviewerProfile = z.object({
  conferenceId: Id,
  personId: Id,
  pools: z.array(Key).min(1),
  expertise: z.array(z.string()),
  languages: z.array(LanguageCode).min(1),
  maxLoad: z.int().min(0),
});
export type ReviewerProfile = z.infer<typeof ReviewerProfile>;

export const ConflictKind = z.enum(["self", "coauthor", "institution", "declared", "other"]);

/** A reviewer (or chair) may not judge a submission, or anything by a given person. */
export const Conflict = z
  .object({
    id: Id,
    conferenceId: Id,
    personId: Id,
    submissionId: Id.nullable(),
    otherPersonId: Id.nullable(),
    kind: ConflictKind,
    declaredBy: z.enum(["reviewer", "chair", "system"]),
  })
  .refine((c) => c.submissionId !== null || c.otherPersonId !== null, {
    message: "a conflict names a submission or a person",
  });
export type Conflict = z.infer<typeof Conflict>;

/**
 * One reviewer on one proposal: at most one for the two. An assignment exists while it stands.
 * Taking the reviewer off the proposal releases it: the assignment is removed, and a record of
 * it is kept apart (AssignmentRelease). So whatever reads assignments reads the ones that count,
 * and a reviewer who was released is a stranger to the proposal again.
 */
export const Assignment = z.object({
  id: Id,
  conferenceId: Id,
  reviewerId: Id,
  submissionId: Id,
  /** When the assignment was made. */
  createdAt: z.iso.datetime({ offset: true }),
  dueAt: z.iso.datetime({ offset: true }).nullable(),
  /** The chair who made it. Null for one made before this was recorded, or on the server. */
  assignedByPersonId: Id.nullable(),
});
export type Assignment = z.infer<typeof Assignment>;

/**
 * Why a reviewer was taken off a proposal (spec 03, §1.3):
 * - `chair`: a chair removed them from the proposal;
 * - `conflict`: the reviewer said they have a conflict of interest, or know whose work it is.
 *   They are never offered for that proposal again;
 * - `expertise`: the reviewer said it is outside what they can judge;
 * - `time`: the reviewer said they have no time;
 * - `role_removed`: a chair removed their reviewer's role at the conference.
 * The three a reviewer gives are those of "I cannot review this" (DECLINE_REASONS).
 */
export const AssignmentReleaseReason = z.enum([
  "chair",
  "conflict",
  "expertise",
  "time",
  "role_removed",
]);
export type AssignmentReleaseReason = z.infer<typeof AssignmentReleaseReason>;

/**
 * The record of an assignment that was released: what it was, when and why it ended, and who
 * ended it. It gives nobody anything: it is what is remembered. A reviewer assigned to the same
 * proposal again gets a new assignment, and a later release adds another record.
 */
export const AssignmentRelease = z.object({
  id: Id,
  conferenceId: Id,
  submissionId: Id,
  /** Who was released. Null only once that person's record has been deleted. */
  reviewerId: Id.nullable(),
  /** The id the assignment had while it stood. */
  assignmentId: Id,
  /** Who made the assignment, and when. */
  assignedByPersonId: Id.nullable(),
  assignedAt: z.iso.datetime({ offset: true }),
  /** The person whose act released it: the chair who removed them, or the reviewer themself. */
  releasedByPersonId: Id.nullable(),
  releasedAt: z.iso.datetime({ offset: true }),
  reason: AssignmentReleaseReason,
  /**
   * What the reviewer wrote for the chairs when they said they could not review the proposal.
   * Null where they wrote nothing, and for every release that was not theirs.
   */
  note: z.string().nullable(),
});
export type AssignmentRelease = z.infer<typeof AssignmentRelease>;

/**
 * Where a review stands. A draft is its reviewer's own: nobody else is shown it, or that it
 * exists. Once sent it is the chairs' to read, and stays sent: changing it sends it again.
 */
export const ReviewStatus = z.enum(["draft", "sent"]);
export type ReviewStatus = z.infer<typeof ReviewStatus>;

/**
 * One reviewer's review of one proposal (spec 03, §1.4): at most one for the two. It belongs to
 * the proposal and the reviewer, not to the assignment, whose row goes when it is released; a
 * review exists only while its reviewer is assigned, or was sent (a sent review keeps its
 * assignment).
 */
export const Review = z.object({
  id: Id,
  conferenceId: Id,
  submissionId: Id,
  reviewerId: Id,
  /** Increases on every save; a save must name the version it was made on. */
  version: z.int().min(1),
  status: ReviewStatus,
  /** A whole number for each criterion answered, by the criterion's key. */
  scores: z.record(Key, z.int()),
  /** For the authors. */
  comments: z.string(),
  /** For the chairs only. */
  chairNote: z.string(),
  recommendation: z.enum(RECOMMENDATIONS).nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  /** When it was first sent; null while it is a draft. */
  sentAt: z.iso.datetime({ offset: true }).nullable(),
});
export type Review = z.infer<typeof Review>;

/**
 * A decision about a proposal (spec 03, §1.6): accept, waitlist or reject, as a chair recorded
 * it. It is kept apart from the proposal until the chairs send the decisions: only then does
 * the proposal's status become the outcome, and only then are its authors told. So a decision
 * that is not sent changes nothing its authors can read.
 *
 * A proposal has at most one decision that is not sent, and it can be changed or taken back. A
 * sent one stays as it was sent. A proposal on the waiting list can be given another decision
 * later, which is recorded and sent in its turn: such a proposal ends with two sent decisions.
 */
export const Decision = z.object({
  id: Id,
  conferenceId: Id,
  submissionId: Id,
  outcome: z.enum(DECISION_OUTCOMES),
  /** The chair who recorded it, or last changed it. Null for one made on the server. */
  decidedByPersonId: Id.nullable(),
  /** When it was recorded, or last changed. */
  decidedAt: z.iso.datetime({ offset: true }),
  /** When it was sent to the authors; null until it is. */
  sentAt: z.iso.datetime({ offset: true }).nullable(),
  /** The chair who sent the decisions it was sent with. */
  sentByPersonId: Id.nullable(),
  /**
   * What the authors were sent of the reviews with it: each sent review's comments for the
   * authors, in the order they are numbered for them ("Reviewer 1", "Reviewer 2"), which says
   * nothing of who wrote them. No name, no score, no note for the chairs, no recommendation.
   * Kept as it was sent, so that the authors' page shows what their email did; null until then.
   */
  comments: z.array(z.string()).nullable(),
});
export type Decision = z.infer<typeof Decision>;

/** Per-conference role grants. Scope narrows track chairs to tracks and reviewers to pools. */
export const ConferenceRole = z.enum(["admin", "chair", "track_chair", "reviewer"]);
export type ConferenceRole = z.infer<typeof ConferenceRole>;

export const RoleGrant = z.object({
  conferenceId: Id,
  role: ConferenceRole,
  /** Track keys for track_chair, pool keys for reviewer; empty means unscoped. */
  scope: z.array(Key),
});
export type RoleGrant = z.infer<typeof RoleGrant>;

/**
 * The roles a chair can invite someone to (spec 03, §1.2). Track chairs are not part of this
 * version, and `admin` means nothing more than `chair`: neither is ever offered.
 */
export const InvitableRole = z.enum(["reviewer", "chair"]);
export type InvitableRole = z.infer<typeof InvitableRole>;

/**
 * The roles a chair can take away on the People page, as that page shows them: a chair is
 * anyone with the `chair` or the `admin` role, and removing one removes both.
 */
export const RemovableRole = z.enum(["chair", "reviewer", "track_chair"]);
export type RemovableRole = z.infer<typeof RemovableRole>;

/**
 * An invitation to a role at a conference, sent to an address by a chair. It holds what the
 * chair typed and nothing from anyone's profile: until it is accepted, every view shows it from
 * these fields only, so that it reads the same whether or not the address has an account.
 * `personId` is the one person row of that address, which is who the role goes to on acceptance,
 * whoever opens the link. The link's token is not part of this record: the server keeps its hash.
 */
export const RoleInvitation = z.object({
  id: Id,
  conferenceId: Id,
  personId: Id,
  role: InvitableRole,
  /** Review pool keys for a reviewer; empty for a chair. */
  pools: z.array(Key),
  /** The address as the chair typed it, lowercased. */
  invitedEmail: z.string(),
  /** A name the chair typed, for the chairs' own list. Never mailed, never put in a profile. */
  invitedName: z.string().nullable(),
  /**
   * What else the chairs typed about the person, when they were invited from a pasted list
   * (spec 05, §1.7): an affiliation, a country (ISO 3166-1 alpha-2) and the languages they work
   * in. Like the name: for the chairs' own list, never mailed, never put in a profile, never
   * shown to the person. Null and empty where nothing was typed.
   */
  invitedAffiliation: z.string().nullable(),
  invitedCountry: z.string().length(2).nullable(),
  invitedLanguages: z.array(LanguageCode),
  /** The language of the email. */
  lang: z.enum(MAIL_LANGUAGES),
  /** When the invitation was last sent, and until when its link works. */
  sentAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso.datetime({ offset: true }),
  answer: z.enum(["accepted", "declined"]).nullable(),
  answeredAt: z.iso.datetime({ offset: true }).nullable(),
  cancelledAt: z.iso.datetime({ offset: true }).nullable(),
});
export type RoleInvitation = z.infer<typeof RoleInvitation>;

/** Where an invitation stands. "expired" is a waiting one whose link no longer works. */
export type RoleInvitationState = "waiting" | "expired" | "accepted" | "declined" | "cancelled";

/**
 * An accepted invitation stays accepted: the role it gave is removed, not the invitation. Any
 * other one that a chair cancelled is cancelled, a declined one included (cancelling is how a
 * chair takes it off the list). What is left is declined, or waiting until it expires.
 */
export function roleInvitationState(
  inv: Pick<RoleInvitation, "answer" | "cancelledAt" | "expiresAt">,
  now: Date,
): RoleInvitationState {
  if (inv.answer === "accepted") return "accepted";
  if (inv.cancelledAt) return "cancelled";
  if (inv.answer === "declined") return "declined";
  return new Date(inv.expiresAt).getTime() > now.getTime() ? "waiting" : "expired";
}
