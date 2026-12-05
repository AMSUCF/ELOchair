import {
  type BlindMode,
  bioOverLimit,
  type ConferenceConfig,
  type Contribution,
  type ContributionRole,
  type ContributionStatus,
  countWords,
  type EntryEntity,
  type FieldValue,
  findType,
  isFilledValue,
  type Person,
  type SelfIdKind,
  type Submission,
  type SubmissionIssue,
} from "@elochair/schema";
import { type Access, type SubmissionContext, submissionAccess } from "./access";
import { selfIdFindings, shownIdentity, submissionIssues } from "./derived";
import { type FileView, filesGiven } from "./files";
import { isPractice } from "./practice";
import { managesConference, type Viewer } from "./viewer";

/*
 * Projections: the only code that turns records into what a viewer may see.
 * Each output type is an explicit allow-list, so a new database column cannot leak by default.
 *
 * What is shown of a person on a proposal is the proposal's own entry for them (spec 05,
 * §1.4: a name, an affiliation, a bio and a link, kept by the proposal's owner), never their
 * profile. Who is given an entry:
 * - the proposal's people (its owner, whoever confirmed, whoever is invited) and its chairs:
 *   all of it, with who last saved it and when;
 * - its reviewers, as their committee's review allows: nothing under anonymized review, the
 *   name and the affiliation where names are shown, the bio and the link too where review is
 *   open; of people who confirmed only;
 * - the public, once the proposal is published: of people who confirmed only;
 * - an agent of tier M: never the bio or the link, also of a published proposal, and nothing
 *   at all of the people of one that is not published.
 * Declined people appear only to chairs, and only as the owner typed them when inviting: they
 * have no entry.
 *
 * A proposal's files (spec 05, §1.5) are no part of its `fields`: who is given them, and as
 * what, is decided in files.ts (filesGiven). A person who may see a files field is given its
 * `files`; an agent, whatever its tier, a number for each such field (`fileCounts`); the
 * public neither.
 */

/**
 * What a view holds of the proposal's files: exactly one of the two for a view that is given
 * any files field at all. `files` for a person, with each picture's description; `fileCounts`
 * for an agent, by the key of the field.
 */
type FilesPart = { files?: FileView[]; fileCounts?: Record<string, number> };

export type PublicContributor = {
  displayName: string;
  affiliation: string | null;
  role: ContributionRole;
  /**
   * The person's bio and link, as the program prints them. Absent in what an agent of tier M
   * is given of a published proposal: they are a person's text.
   */
  bio?: string | null;
  link?: string | null;
};

export type PublicSubmission = {
  view: "public";
  id: string;
  conferenceId: string;
  typeKey: string;
  trackKey: string | null;
  topicKeys: string[];
  language: string;
  title: string;
  abstract: string;
  fields: Record<string, FieldValue>;
  contributors: PublicContributor[];
};

/** Tier M: opaque IDs, enumerations, counts and dates. No free text, no names. */
export type MetadataSubmission = {
  view: "metadata";
  id: string;
  conferenceId: string;
  typeKey: string;
  trackKey: string | null;
  topicKeys: string[];
  language: string;
  participationMode: Submission["participationMode"];
  status: Submission["status"];
  abstractWords: number;
  filledFieldKeys: string[];
  /**
   * How many files each files field of the format holds: numbers, and nothing of a file.
   * Absent where the format has no files field.
   */
  fileCounts?: Record<string, number>;
  contributors: {
    personId: string;
    role: ContributionRole;
    position: number;
    status: ContributionStatus;
  }[];
  /** Rule violations (codes only); non-empty on submitted work means "incomplete". */
  issueCodes: SubmissionIssue["code"][];
  selfIdWarningCount: number;
  /** Absent when the agent's owner is a contributor (they must not learn who reviews it). */
  assignedReviewerIds?: string[];
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
};

export type ReviewerSubmission = {
  view: "reviewer";
  blindMode: BlindMode;
  id: string;
  conferenceId: string;
  typeKey: string;
  trackKey: string | null;
  topicKeys: string[];
  language: string;
  title: string;
  abstract: string;
  fields: Record<string, FieldValue>;
  /**
   * The files of the files fields this reviewer is given: under anonymized review, of those
   * that are not identifying, and nothing of the others, not even how many there are.
   */
  files?: FileView[];
  fileCounts?: Record<string, number>;
  /**
   * Confirmed contributors only, as the proposal's entries have them; absent in double-blind
   * review. The bio and the link are there in open review alone. Never includes email.
   */
  contributors?: {
    displayName: string;
    affiliation: string | null;
    role: ContributionRole;
    bio?: string | null;
    link?: string | null;
  }[];
};

export type SubmitterContributor = {
  personId: string;
  role: ContributionRole;
  position: number;
  status: ContributionStatus;
  isOwner: boolean;
  /** The proposal's entry for the person (spec 05, §1.4): what the program will print. */
  displayName: string | null;
  affiliation: string | null;
  bio: string | null;
  link: string | null;
  /**
   * Who last saved the entry, and when: the proposal's owner or the person themself. Both are
   * null for an entry nobody has saved since it was made.
   */
  savedBy: string | null;
  savedAt: string | null;
  /**
   * What ELMS records of an entity (spec 08, §2), where the entry says any: for the
   * proposal's people and the conference's chairs. No reviewer's view has it.
   */
  entity?: EntryEntity;
  /** Hidden from invitees until they confirm. */
  email: string | null;
};

type SubmissionCore = Pick<
  Submission,
  | "id"
  | "conferenceId"
  | "ownerPersonId"
  | "version"
  | "typeKey"
  | "trackKey"
  | "topicKeys"
  | "language"
  | "title"
  | "abstract"
  | "fields"
  | "participationMode"
  | "status"
  | "createdAt"
  | "updatedAt"
  | "submittedAt"
> & {
  /** A test proposal (spec 04): said to whoever is given it, so that every page labels it. */
  test?: true;
};

export type SubmitterSubmission = SubmissionCore &
  FilesPart & {
    view: "submitter" | "invitee";
    contributors: SubmitterContributor[];
  };

export type ChairContributor = {
  personId: string;
  role: ContributionRole;
  position: number;
  status: ContributionStatus;
  isOwner: boolean;
  /**
   * The proposal's entry for the person (spec 05, §1.4), while they are on it: the name, the
   * affiliation, the bio and the link, with who last saved it and when. Someone who declined
   * or left has none: their name and affiliation are what the owner typed when inviting, and
   * they have no bio and no link.
   */
  displayName: string | null;
  affiliation: string | null;
  bio: string | null;
  link: string | null;
  savedBy: string | null;
  savedAt: string | null;
  /** What ELMS records of an entity (spec 08, §2), where the entry says any. */
  entity?: EntryEntity;
  /** The account's address once the person has confirmed; what the owner typed until then. */
  email: string;
  /**
   * The account's own, of confirmed people only: invited and declined people have null here,
   * so an invitation reveals nothing about an account.
   */
  country: string | null;
  pronouns: string | null;
  /** Self-declared until ORCID sign-in exists. */
  orcid: string | null;
  /** What the owner typed when inviting (null for the owner). */
  invitedEmail: string | null;
  invitedName: string | null;
  invitedAffiliation: string | null;
};

export type ChairSubmission = SubmissionCore &
  FilesPart & {
    view: "chair";
    contributors: ChairContributor[];
    issueCodes: SubmissionIssue["code"][];
    selfIdWarningCount: number;
    assignedReviewerIds: string[];
    conflictCount: number;
  };

export type ProjectedSubmission =
  | PublicSubmission
  | MetadataSubmission
  | ReviewerSubmission
  | SubmitterSubmission
  | ChairSubmission;

export type SubmissionRecord = SubmissionContext & {
  /** Person records for the contributors. */
  people: Map<string, Person>;
};

const ordered = (cs: Contribution[]) => [...cs].sort((a, b) => a.position - b.position);
const confirmed = (cs: Contribution[]) => ordered(cs).filter((c) => c.status === "confirmed");
const live = (cs: Contribution[]) => ordered(cs).filter((c) => c.status !== "declined");

function fieldsWhere(
  rec: SubmissionRecord,
  keep: (f: { identifying: boolean; public: boolean }) => boolean,
): Record<string, FieldValue> {
  const type = findType(rec.config, rec.submission.typeKey);
  const out: Record<string, FieldValue> = {};
  for (const f of type?.fields ?? []) {
    const v = rec.submission.fields[f.key];
    if (v !== undefined && keep(f)) out[f.key] = v;
  }
  return out;
}

function core(s: Submission): SubmissionCore {
  return {
    id: s.id,
    conferenceId: s.conferenceId,
    ownerPersonId: s.ownerPersonId,
    version: s.version,
    typeKey: s.typeKey,
    trackKey: s.trackKey,
    topicKeys: [...s.topicKeys],
    language: s.language,
    title: s.title,
    abstract: s.abstract,
    fields: { ...s.fields },
    participationMode: s.participationMode,
    status: s.status,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    submittedAt: s.submittedAt,
    ...(s.test ? { test: true as const } : {}),
  };
}

/**
 * Who last saved a person's entry, and when: for the proposal's people and its chairs. Nothing
 * of it for someone who declined or left, whatever a row holds.
 */
const saved = (c: Contribution): { savedBy: string | null; savedAt: string | null } =>
  c.status === "declined" || !c.entry
    ? { savedBy: null, savedAt: null }
    : { savedBy: c.entry.savedByPersonId, savedAt: c.entry.savedAt };

/**
 * What ELMS records of an entity (spec 08, §2): for the proposal's people and its chairs, and
 * for nobody else. Never part of what a reviewer is given, under any kind of review: who made
 * a work, under which name and in what role, is what anonymized review withholds. Nothing of
 * it for someone who declined or left.
 */
const entity = (c: Contribution): { entity?: EntryEntity } =>
  c.status === "declined" || !c.entry?.entity
    ? {}
    : { entity: { ...c.entry.entity, relators: [...c.entry.entity.relators] } };

/** Who reviews it now: a reviewer whose assignment was released is not among them. */
const reviewerIds = (rec: SubmissionRecord) => rec.assignments.map((a) => a.reviewerId).sort();
const issueCodes = (rec: SubmissionRecord) =>
  [
    ...new Set(submissionIssues(rec.config, rec.submission, rec.contributions).map((i) => i.code)),
  ].sort();
const selfIdCount = (rec: SubmissionRecord) =>
  selfIdFindings(rec.config, rec.submission, rec.contributions, rec.people).length;

/**
 * Render a proposal as an access level allows. `to.agent` says the reader is an agent: it is
 * then given numbers where a person is given the files themselves (files.ts).
 */
export function renderSubmission(
  access: Access,
  rec: SubmissionRecord,
  to: { agent: boolean } = { agent: false },
): ProjectedSubmission | null {
  const s = rec.submission;
  const person = (id: string) => rec.people.get(id);
  const files = filesGiven(access, rec, to);
  switch (access) {
    case "none":
      return null;
    case "public":
    case "public_metadata":
      return {
        view: "public",
        id: s.id,
        conferenceId: s.conferenceId,
        typeKey: s.typeKey,
        trackKey: s.trackKey,
        topicKeys: [...s.topicKeys],
        language: s.language,
        title: s.title,
        abstract: s.abstract,
        fields: fieldsWhere(rec, (f) => f.public),
        contributors: confirmed(rec.contributions).map((c) => {
          const shown = shownIdentity(c, undefined);
          return {
            displayName: shown.displayName ?? "",
            affiliation: shown.affiliation,
            role: c.role,
            // A person's own text: for the public, and never for an agent of tier M.
            ...(access === "public" ? { bio: shown.bio, link: shown.link } : {}),
          };
        }),
      };
    case "metadata":
    case "metadata_own":
      return {
        view: "metadata",
        id: s.id,
        conferenceId: s.conferenceId,
        typeKey: s.typeKey,
        trackKey: s.trackKey,
        topicKeys: [...s.topicKeys],
        language: s.language,
        participationMode: s.participationMode,
        status: s.status,
        abstractWords: countWords(s.abstract, s.language),
        // Keys from the configuration only: a key the type does not define is owner-written text.
        // A files field is filled in once it holds a file.
        filledFieldKeys: (findType(rec.config, s.typeKey)?.fields ?? [])
          .filter((f) =>
            f.kind === "files"
              ? (files.fileCounts?.[f.key] ?? 0) > 0
              : isFilledValue(s.fields[f.key]),
          )
          .map((f) => f.key)
          .sort(),
        ...files,
        // The chair's own work: the contributor's view, so declined people are gone (as there).
        contributors: (access === "metadata_own"
          ? live(rec.contributions)
          : ordered(rec.contributions)
        ).map((c) => ({
          personId: c.personId,
          role: c.role,
          position: c.position,
          status: c.status,
        })),
        issueCodes: issueCodes(rec),
        selfIdWarningCount: selfIdCount(rec),
        ...(access === "metadata" ? { assignedReviewerIds: reviewerIds(rec) } : {}),
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        submittedAt: s.submittedAt,
      };
    case "reviewer_double":
    case "reviewer_single":
    case "reviewer_open": {
      const blindMode = access.slice("reviewer_".length) as BlindMode;
      const out: ReviewerSubmission = {
        view: "reviewer",
        blindMode,
        id: s.id,
        conferenceId: s.conferenceId,
        typeKey: s.typeKey,
        trackKey: s.trackKey,
        topicKeys: [...s.topicKeys],
        language: s.language,
        title: s.title,
        abstract: s.abstract,
        fields: fieldsWhere(rec, (f) => blindMode !== "double" || !f.identifying),
        ...files,
      };
      if (blindMode !== "double") {
        out.contributors = confirmed(rec.contributions).map((c) => {
          const entry = shownIdentity(c, undefined);
          const shown = {
            displayName: entry.displayName ?? "",
            affiliation: entry.affiliation,
            role: c.role,
          };
          return blindMode === "open" ? { ...shown, bio: entry.bio, link: entry.link } : shown;
        });
      }
      return out;
    }
    case "submitter":
    case "invitee":
      return {
        ...core(s),
        ...files,
        view: access,
        contributors: live(rec.contributions).map((c) => {
          const shown = shownIdentity(c, person(c.personId));
          return {
            personId: c.personId,
            role: c.role,
            position: c.position,
            status: c.status,
            isOwner: c.personId === s.ownerPersonId,
            displayName: shown.displayName,
            affiliation: shown.affiliation,
            bio: shown.bio,
            link: shown.link,
            ...saved(c),
            ...entity(c),
            email: access === "submitter" ? shown.email : null,
          };
        }),
      };
    case "chair":
      return {
        ...core(s),
        ...files,
        view: "chair",
        contributors: ordered(rec.contributions).map((c) => {
          // Chairs too read an account only once its person confirms, and then only what no
          // entry holds: its address, country, pronouns and ORCID iD. Until then (and after
          // declining) there is what the owner typed, and nothing else.
          const p = c.status === "confirmed" ? person(c.personId) : undefined;
          const shown = shownIdentity(c, p);
          return {
            personId: c.personId,
            role: c.role,
            position: c.position,
            status: c.status,
            isOwner: c.personId === s.ownerPersonId,
            displayName: shown.displayName,
            affiliation: shown.affiliation,
            bio: shown.bio,
            link: shown.link,
            ...saved(c),
            ...entity(c),
            email: shown.email ?? c.invitedEmail ?? "",
            country: p?.country ?? null,
            pronouns: p?.pronouns ?? null,
            orcid: p?.orcid ?? null,
            invitedEmail: c.invitedEmail,
            invitedName: c.invitedName,
            invitedAffiliation: c.invitedAffiliation,
          };
        }),
        issueCodes: issueCodes(rec),
        selfIdWarningCount: selfIdCount(rec),
        assignedReviewerIds: reviewerIds(rec),
        conflictCount: rec.conflicts.length,
      };
  }
}

/** Decide and render in one step. Returns null when the viewer may not see the submission. */
export function projectSubmission(
  viewer: Viewer,
  rec: SubmissionRecord,
): ProjectedSubmission | null {
  return renderSubmission(submissionAccess(viewer, rec), rec, { agent: viewer.kind === "agent" });
}

/** What someone may see of their own person record (e.g. the account page). */
export type SelfPerson = Person & { view: "self" };

export function projectSelf(viewer: Viewer, person: Person): SelfPerson | null {
  if (viewer.kind !== "person" || viewer.personId !== person.id) return null;
  return {
    ...person,
    languages: [...person.languages],
    bios: { ...person.bios },
    view: "self",
  };
}

/**
 * What the frame of every page is told about whoever is looking (`GET /api/me/menu`). For a
 * person who is signed in: their own name and address, for the link to their account at the
 * top of the page, and which of their own pages the main menu offers (their proposals, once
 * they have one or are invited to one; their reviews, if they review somewhere). For everyone
 * else, the public and agents alike: that nobody is signed in, and nothing more.
 *
 * Nothing in it is about another person: handed anyone's record but the viewer's own, it says
 * that nobody is signed in. It is asked on every page, so it takes the three fields it needs
 * and not the whole record.
 *
 * `manages` is for "Manage conference" in the menu: how many conferences the person manages
 * (managesConference), and the one that entry opens straight away, which is the only one of
 * them that is neither archived nor a practice conference when there is exactly one such. With none or several of those the
 * entry leads to the list of them (projectManaged). It names no conference the person does
 * not manage, and says nothing of any conference but that one address.
 */
export type Menu = {
  view: "menu";
  /** The person signed in, as they named themselves (null until they have), and their address. */
  account: { name: string | null; email: string } | null;
  submissions: boolean;
  reviews: boolean;
  manages: { count: number; open: string | null };
  /**
   * "View as" (spec 04): set when the session is a chair's acting as a test person. The
   * account above is then the test person's, and this names the conference they are a test
   * person of, for the banner that is on every page while it lasts. Null otherwise.
   */
  acting: { slug: string; title: ConferenceConfig["title"]; defaultLanguage: string } | null;
};

/** What projectMenu and projectManaged are handed of a conference: no more than they use. */
type ConferenceAtAGlance = { id: string; slug: string; phase: string; practiceOf?: string | null };

export function projectMenu(
  viewer: Viewer,
  own: Pick<Person, "id" | "displayName" | "email"> | null,
  has: {
    submissions: boolean;
    conferences?: readonly ConferenceAtAGlance[];
    /** The conference an acting session's test person belongs to, read by the caller. */
    actingAt?: (ConferenceAtAGlance & { config: ConferenceConfig }) | null;
  },
): Menu {
  if (viewer.kind !== "person" || own?.id !== viewer.personId) {
    return {
      view: "menu",
      account: null,
      submissions: false,
      reviews: false,
      manages: { count: 0, open: null },
      acting: null,
    };
  }
  const at = viewer.acting && has.actingAt?.id === viewer.acting.conferenceId ? has.actingAt : null;
  const theirs = (has.conferences ?? []).filter((k) => managesConference(viewer, k));
  // What the entry opens straight away is a conference that is going on, and the real one:
  // never a practice conference (spec 07), which is in the list of what they manage.
  const current = theirs.filter((k) => k.phase !== "archived" && !isPractice(k));
  return {
    view: "menu",
    account: { name: own.displayName, email: own.email },
    submissions: has.submissions,
    reviews: viewer.grants.some((g) => g.role === "reviewer"),
    manages: {
      count: theirs.length,
      open: current.length === 1 && current[0] ? current[0].slug : null,
    },
    acting: at
      ? {
          slug: at.slug,
          title: { ...at.config.title },
          defaultLanguage: at.config.defaultLanguage,
        }
      : null,
  };
}

/**
 * The conferences a person manages, for the list that "Manage conference" leads to when there
 * is more than one to choose from: each one's address, its name and its phase. Newest first,
 * by the day the conference begins. Human sessions only: the public and agents get none. A conference the
 * person does not manage is not in it, whatever it is handed.
 */
export type ManagedConferences = {
  view: "managed";
  conferences: {
    slug: string;
    title: ConferenceConfig["title"];
    defaultLanguage: string;
    phase: string;
    /** A practice conference (spec 07): marked in the list. Left out of every other. */
    practice?: true;
  }[];
};

export function projectManaged(
  viewer: Viewer,
  conferences: readonly (ConferenceAtAGlance & { config: ConferenceConfig })[],
): ManagedConferences {
  if (viewer.kind !== "person") return { view: "managed", conferences: [] };
  return {
    view: "managed",
    conferences: conferences
      .filter((k) => managesConference(viewer, k))
      .sort(
        (a, b) =>
          b.config.dates.start.localeCompare(a.config.dates.start) || a.slug.localeCompare(b.slug),
      )
      .map((k) => ({
        slug: k.slug,
        title: { ...k.config.title },
        defaultLanguage: k.config.defaultLanguage,
        phase: k.phase,
        ...(isPractice(k) ? { practice: true as const } : {}),
      })),
  };
}

/**
 * The submission check for its contributors and chairs (human sessions only): blocking issues,
 * where self-identifying details appear (path and kind, each once: never the detail itself,
 * whose it is, or how many there were; see foundWhere), and the viewer's own presenter-cap
 * count. Nothing about other people's other submissions.
 */
export type SubmissionCheck = {
  issues: SubmissionIssue[];
  selfIdentification: { path: string; kind: string }[];
  /** The viewer's own count across submitted work (null for chairs or when there is no cap). */
  presenterCap: { count: number; max: number } | null;
  /**
   * Positions of the people on the proposal (invited or confirmed) whose entry has no bio,
   * when the conference asks for bios. A note, and nothing more: it keeps no proposal from
   * being submitted.
   */
  missingBios: number[];
  /**
   * Positions of the people on the proposal whose entry's bio is longer than the conference's
   * rules.bio.maxWords (bioOverLimit): one that was there before the entries, or before the
   * limit was lowered. A save of such a bio is refused; one that is there is a note. Empty when
   * the conference sets no bio rules.
   */
  longBios: number[];
};

/**
 * What a check says of the authors' details found in anonymized text: in which text, and of
 * which kind, each once. Not the words that matched, not whose they are, and not how many
 * there were: some of what is looked for is an account's own (identityHints), which the
 * person reading the check may never have been shown. All they learn is that words already
 * in the proposal's own text are a detail of someone on it.
 */
function foundWhere(findings: { path: string; kind: SelfIdKind }[]) {
  const once = new Map<string, { path: string; kind: SelfIdKind }>();
  for (const { path, kind } of findings) once.set(`${path}|${kind}`, { path, kind });
  return [...once.values()];
}

export function projectCheck(
  viewer: Viewer,
  rec: SubmissionRecord,
  ownCapCount: number | null,
): SubmissionCheck | null {
  if (viewer.kind !== "person") return null;
  const access = submissionAccess(viewer, rec);
  if (access !== "submitter" && access !== "invitee" && access !== "chair") return null;
  const { config, submission, contributions, people } = rec;
  const cap = config.rules.presenterCap;
  const bioOf = (c: Contribution) => shownIdentity(c, undefined).bio;
  return {
    issues: submissionIssues(config, submission, contributions),
    selfIdentification: foundWhere(selfIdFindings(config, submission, contributions, people)),
    presenterCap:
      access !== "chair" && cap && ownCapCount !== null
        ? { count: ownCapCount, max: cap.max }
        : null,
    missingBios: config.rules.bio?.requested
      ? live(contributions)
          .filter((c) => bioOf(c) === null)
          .map((c) => c.position)
      : [],
    longBios: live(contributions)
      .filter((c) => bioOverLimit(config, submission.language, bioOf(c)) !== null)
      .map((c) => c.position),
  };
}
