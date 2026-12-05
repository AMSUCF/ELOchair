import type {
  CallState,
  ConferenceConfig,
  ConferenceLook,
  ConferencePage,
  ConferencePhase,
  ContributionRole,
  ContributionStatus,
  DecisionOutcome,
  DecisionWording,
  LocalizedText,
  LookBase,
  NoticeFrequency,
  Recommendation,
  SelfIdKind,
  SubmissionIssue,
  SubmissionStatus,
} from "@elochair/schema";
import { isMailLanguage } from "@elochair/schema/pure";

export type Issue = { path: string; code: string; params?: Record<string, string | number> };

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | {
      ok: false;
      status: number;
      error: string;
      issues: Issue[];
      body: Record<string, unknown> | null;
    };

/**
 * Every request says which language the page is shown in (the first part of its address). The
 * server remembers it at a few moments (signing in, accepting or confirming an invitation,
 * saving the profile) as the language to write the person's mail in, and uses it for nothing
 * else. A header, so that a server from before it takes the request as it always did.
 */
export function siteLanguageHeader(
  pathname: string = typeof window === "undefined" ? "" : window.location.pathname,
): Record<string, string> {
  const said = pathname.split("/")[1] ?? "";
  return isMailLanguage(said) ? { "x-site-language": said } : {};
}

/** JSON over fetch, same-origin cookies. Never throws for HTTP errors; check `ok`. */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<ApiResult<T>> {
  try {
    const res = await fetch(path, {
      method: init.method ?? "GET",
      credentials: "same-origin",
      headers: {
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
        ...siteLanguageHeader(),
        ...init.headers,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    if (res.ok) return { ok: true, status: res.status, data: data as T };
    const body = (data as Record<string, unknown> | null) ?? null;
    return {
      ok: false,
      status: res.status,
      error: (body?.error as string | undefined) ?? "error",
      issues: Array.isArray(body?.issues) ? (body.issues as Issue[]) : [],
      body,
    };
  } catch {
    return { ok: false, status: 0, error: "network", issues: [], body: null };
  }
}

export type ConferenceSummary = {
  slug: string;
  phase: ConferencePhase;
  year: number;
  title: LocalizedText;
  theme: LocalizedText;
  location: LocalizedText;
  modality: ConferenceConfig["modality"];
  dates: { start: string; end: string };
  placeholder: boolean;
  /** Decided by the server clock. */
  callOpen: boolean;
  /** Where the call stands: open, yet to open, or closed. Decided by the server clock too. */
  callState: CallState;
  /** A practice conference (spec 07): marked wherever it is listed. Absent from every other. */
  practice?: boolean;
};

/**
 * What a screen that belongs to a conference is told about its being a practice conference
 * (spec 07): that it is one, and where the real conference is, if the reader may see it. An
 * older server has no such address.
 */
export type PracticeView =
  | { view: "practice"; practice: false }
  | {
      view: "practice";
      practice: true;
      of: { slug: string; title: LocalizedText; defaultLanguage: string } | null;
    };

/**
 * The list of conferences, and the one conference the site is about where it is about one
 * (spec 06, §1.7): the front address then shows that conference's page. An older server says
 * nothing of it, and the front page is the list it always was.
 */
export type ConferenceList = { conferences: ConferenceSummary[]; single?: string | null };

/**
 * A conference's own page as everyone is given it (spec 06): the published page, or none, and
 * the size of each picture it uses, so that the page keeps its place before a picture loads.
 */
export type PublicPage = {
  page: ConferencePage | null;
  pictures: Record<string, { width: number; height: number }>;
};

/**
 * A conference's look as everyone is given it (spec 06, step 3): the look it is laid over,
 * its own choices, and its logo. An older server has no such address.
 */
export type LookView = {
  base: LookBase;
  version: number;
  look: ConferenceLook;
  logo: { id: string; width: number; height: number; description: string } | null;
};

/** A picture of a conference's page as its chairs are shown it in the editor. */
export type PageImageView = {
  id: string;
  kind: string;
  bytes: number;
  width: number;
  height: number;
  /** What was written of it when it was added. */
  description: string;
  addedAt: string;
  /** Where it is used: on the draft, on the public page, on the one before. */
  draft: boolean;
  published: boolean;
  previous: boolean;
};

/** The editor's view of a conference's page (spec 06): for its chairs, in person. */
export type PageDraft = {
  /** Every change names the version it was made on; a change on an older one is refused. */
  version: number;
  draft: ConferencePage;
  published: ConferencePage | null;
  hasPrevious: boolean;
  publishedAt: string | null;
  draftSavedAt: string | null;
  draftIsPublished: boolean;
  images: PageImageView[];
};

/**
 * Add a picture to a conference's page: the file as the body, and what it shows in a header
 * (never in the address, which is logged on the way). Like `api`, it never throws.
 */
export async function uploadPagePicture(args: {
  slug: string;
  description: string;
  file: Blob;
}): Promise<
  ApiResult<Pick<PageImageView, "id" | "kind" | "bytes" | "width" | "height" | "description">>
> {
  try {
    const res = await fetch(`/api/conferences/${args.slug}/page/images`, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        // The server takes this one kind of body for an upload, whatever the file is.
        "content-type": "application/octet-stream",
        "x-file-description": encodeURIComponent(args.description),
        ...siteLanguageHeader(),
      },
      body: args.file,
    });
    const data = await res.json().catch(() => null);
    if (res.ok) return { ok: true, status: res.status, data };
    const body = (data as Record<string, unknown> | null) ?? null;
    return {
      ok: false,
      status: res.status,
      error: (body?.error as string | undefined) ?? "error",
      issues: Array.isArray(body?.issues) ? (body.issues as Issue[]) : [],
      body,
    };
  } catch {
    return { ok: false, status: 0, error: "network", issues: [], body: null };
  }
}

/** Where a picture of a conference's page is read from. "small" is its small copy. */
export const pageImageAddress = (slug: string, imageId: string, size?: "small") =>
  `/api/conferences/${slug}/page/images/${imageId}${size ? "?size=small" : ""}`;

export type ConferenceDetail = {
  slug: string;
  phase: ConferencePhase;
  config: ConferenceConfig;
  /**
   * Whether the conference has published a page of its own (spec 06): its page here is then
   * the call. An older server does not say.
   */
  ownPage?: boolean;
  /** A practice conference (spec 07). Absent from every other. */
  practice?: boolean;
  /** Decided by the server clock. */
  callOpen: boolean;
  /** Where the call stands: open, yet to open, or closed. Decided by the server clock too. */
  callState: CallState;
};

export type Me =
  | {
      kind: "person";
      person: Profile | null;
      siteAdmin: boolean;
      roles: {
        conference: string | null;
        role: "admin" | "chair" | "track_chair" | "reviewer";
        scope: string[];
        /**
         * What the account page calls them: the conference's title, and the name of each
         * committee or track the role is for. Absent from a server that does not say them.
         */
        title?: LocalizedText;
        defaultLanguage?: string;
        scopeNames?: { key: string; name: LocalizedText | null }[];
        /** The role is at a practice conference (spec 07). Absent from every other. */
        practice?: boolean;
      }[];
      /** Test people (spec 04): the conference this person is a test person of, if any. */
      testOf?: string | null;
      /** Set when this is a chair's session viewing as a test person of that conference. */
      acting?: { conference: string | null } | null;
    }
  | { kind: "agent"; tier: "M" | "C"; conference: string | null };

/**
 * A person's own choices about the emails of the review phase at one conference (spec 03,
 * §1.7): each part is there only for the role it belongs to.
 */
export type EmailChoices = {
  view: "email_choices";
  conference: { slug: string; title: LocalizedText; defaultLanguage: string; practice?: boolean };
  reviewer: { assignments: NoticeFrequency; reminder: boolean; reminderDays: number } | null;
  chair: { notices: NoticeFrequency } | null;
};

export type Role = ContributionRole;

/**
 * Someone on a proposal, as the proposal's own entry has them (spec 05, §1.4): the name as it
 * should appear, an affiliation, a bio and a link. It is what the program will print; nothing
 * here is from the person's profile.
 */
export type Contributor = {
  personId: string;
  role: Role;
  position: number;
  status: ContributionStatus;
  isOwner: boolean;
  displayName: string | null;
  affiliation: string | null;
  bio: string | null;
  link: string | null;
  /** Who last saved the entry (the owner, or the person themself), and when. */
  savedBy: string | null;
  savedAt: string | null;
  /** What ELMS records of an entity (spec 08, §2), where anything is said. */
  entity?: EntryEntity;
  email: string | null;
};

/** What ELMS records of whoever made a work (spec 08, §2). */
export type EntryEntity = {
  type: "person" | "group" | null;
  /** A country, as profiles hold one: two letters. */
  country: string | null;
  creditedAs: string | null;
  /** MARC relator codes. */
  relators: string[];
  primary: boolean;
};

/** "Works for The NEXT" (spec 08, §3): what there is to export, and the terms to reconcile. */
export type WorksView = {
  view: "works";
  formats: string[];
  works: { all: number; accepted: number };
  reconcile: { elms: string; terms: { term: string; works: number }[] }[];
};

/** What a save of a person's entry sends: all of it, every time. */
export type EntryValues = {
  name: string;
  affiliation: string | null;
  bio: string | null;
  link: string | null;
};

/**
 * A picture of a proposal (spec 05, §1.5), as whoever may see it is given it: the file itself
 * is fetched from `fileAddress`. `description` is what it shows, in its owner's words: its text
 * alternative wherever it is shown.
 */
export type FileView = {
  id: string;
  /** The files field of the format that it answers. */
  fieldKey: string;
  kind: "jpeg" | "png" | "webp";
  bytes: number;
  width: number;
  height: number;
  description: string;
};

/**
 * Where a picture is read from: the one route that asks who may see it. "small" is its small
 * copy, for wherever a picture is shown small: the same route, asked the same question.
 */
export const fileAddress = (submissionId: string, fileId: string, size?: "small") =>
  `/api/submissions/${submissionId}/files/${fileId}${size ? "?size=small" : ""}`;

/**
 * Send a picture for one files field of a proposal: the file as the body, the version in the
 * address, and what the picture shows in a header (never in the address, which is logged on
 * the way). `onProgress` is told how much has gone, from 0 to 1, where the browser knows.
 * Like `api`, it never throws: a refusal comes back with its status and its code.
 */
export function uploadPicture(args: {
  submissionId: string;
  fieldKey: string;
  version: number;
  description: string;
  file: Blob;
  onProgress?: (sent: number) => void;
}): Promise<ApiResult<MySubmission>> {
  return new Promise((resolve) => {
    const failed = (status: number, error: string, body: Record<string, unknown> | null = null) =>
      resolve({
        ok: false,
        status,
        error,
        issues: Array.isArray(body?.issues) ? (body.issues as Issue[]) : [],
        body,
      });
    const xhr = new XMLHttpRequest();
    xhr.open(
      "POST",
      `/api/submissions/${args.submissionId}/fields/${args.fieldKey}/files?version=${args.version}`,
    );
    // The server takes this one kind of body for an upload, whatever the file is: it finds
    // what the file is by reading it.
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.setRequestHeader("x-file-description", encodeURIComponent(args.description));
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) args.onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      let data: unknown = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        // A proxy's own page (a body over its limit): the status says what happened.
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ ok: true, status: xhr.status, data: data as MySubmission });
        return;
      }
      const body = (data as Record<string, unknown> | null) ?? null;
      failed(xhr.status, (body?.error as string | undefined) ?? "error", body);
    };
    xhr.onerror = () => failed(0, "network");
    xhr.onabort = () => failed(0, "network");
    xhr.ontimeout = () => failed(0, "network");
    xhr.send(args.file);
  });
}

/** The submitter or invitee view of a submission (see packages/policy projections). */
export type MySubmission = {
  view: "submitter" | "invitee";
  id: string;
  conferenceId: string;
  ownerPersonId: string;
  version: number;
  typeKey: string;
  trackKey: string | null;
  topicKeys: string[];
  language: string;
  title: string;
  abstract: string;
  fields: Record<string, string | string[] | boolean | number>;
  participationMode: "in_person" | "online" | "undecided" | null;
  status: SubmissionStatus;
  /** A test proposal (spec 04): made by a test user, and labelled wherever it is shown. */
  test?: true;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  contributors: Contributor[];
  /** The proposal's pictures, where its format asks for any: in the order they were added. */
  files?: FileView[];
};

/**
 * The chair view of a submission (the chair projection in packages/policy): what the owner
 * sees, with each person's contact details and the problems the list flags.
 */
export type ChairSubmission = Omit<MySubmission, "view" | "contributors"> & {
  view: "chair";
  contributors: (Contributor & {
    country: string | null;
    /** What the owner typed for someone who has not confirmed. */
    invitedEmail: string | null;
    invitedName: string | null;
  })[];
  issueCodes: SubmissionIssue["code"][];
  selfIdWarningCount: number;
};

/**
 * What a reviewer is given of a proposal assigned to them (the reviewer projection in
 * packages/policy): no status, no owner, no person IDs and never an email.
 */
export type ReviewerSubmission = {
  view: "reviewer";
  blindMode: "double" | "single" | "open";
  id: string;
  conferenceId: string;
  typeKey: string;
  trackKey: string | null;
  topicKeys: string[];
  language: string;
  title: string;
  abstract: string;
  /** Without the answers marked as identifying, in anonymized (double-blind) review. */
  fields: Record<string, string | string[] | boolean | number>;
  /**
   * The pictures of the files fields this reviewer is given: in anonymized review, of those
   * that are not identifying, and nothing of the others.
   */
  files?: FileView[];
  /**
   * Confirmed contributors, by the proposal's entries; absent in anonymized review. The bio
   * and the link are there in open review alone.
   */
  contributors?: {
    displayName: string;
    affiliation: string | null;
    role: Role;
    bio?: string | null;
    link?: string | null;
  }[];
};

export type Check = {
  issues: Issue[];
  selfIdentification: { path: string; kind: SelfIdKind }[];
  presenterCap: { count: number; max: number } | null;
  /** The people on the proposal whose entry has no bio, where the conference asks for one. */
  missingBios: number[];
  /** The people on the proposal whose entry's bio is over the conference's word limit. */
  longBios?: number[];
};

/** Your own profile (the "self" projection). */
export type Profile = {
  id: string;
  email: string;
  displayName: string | null;
  affiliation: string | null;
  country: string | null;
  languages: string[];
  pronouns: string | null;
  orcid: string | null;
  bios: Record<string, string>;
};

/** The roles a chair can invite someone to, and those the People page can take away. */
export type InvitableRole = "reviewer" | "chair";
export type RemovableRole = "chair" | "reviewer" | "track_chair";

/** Someone who holds a role, by their profile (the People projection in packages/policy). */
export type RoleHolder = { personId: string; displayName: string | null; email: string };

/** An invitation nobody accepted, as the chair typed it: nothing in it is from a profile. */
export type PeopleInvitation = {
  id: string;
  role: InvitableRole;
  pools: string[];
  email: string;
  name: string | null;
  /** From a pasted list (spec 05, §1.7): an affiliation, a country's code, languages' codes. */
  affiliation: string | null;
  country: string | null;
  languages: string[];
  lang: "en" | "es" | "pt";
  state: "waiting" | "expired" | "declined";
  sentAt: string;
  expiresAt: string;
  answeredAt: string | null;
};

/** Who holds a role at a conference and who has been invited, for its chairs. */
export type People = {
  view: "people";
  chairs: (RoleHolder & { you: boolean })[];
  reviewers: (RoleHolder & {
    /**
     * Their affiliation, their country (its code) and the languages they work in: the
     * profile's, or else what the chairs typed when they invited them. `typed` names the
     * details that are the chairs' words and not the person's own.
     */
    affiliation: string | null;
    country: string | null;
    worksIn: string[];
    typed: ("displayName" | "affiliation" | "country" | "worksIn")[];
    pools: string[];
    /** Among the proposals the chair looking manages: their own and conflicted ones left out. */
    assigned: number;
    /** How many of those have a review of theirs that was sent. */
    sent: number;
    maxLoad: number | null;
    languages: string[];
  })[];
  trackChairs: (RoleHolder & { tracks: string[] })[];
  invitations: PeopleInvitation[];
  /** How many invitation emails the chair looking can still send today. */
  invitationsLeft: number;
};

/** What became of one row of a pasted list of reviewers (spec 05, §1.7). */
export type ListRowResult =
  | { outcome: "sent" | "already_has_role" | "already_invited" | "over_limit" }
  | { outcome: "refused"; reason: "cannot_be_invited" | "twice" }
  | { outcome: "refused"; reason: "invalid"; paths: string[] };

/** The server's answer to a list: one result for each row, in the order they were sent. */
export type InvitedList = {
  view: "invited_list";
  results: ListRowResult[];
  sent: number;
  invitationsLeft: number;
};

/** What the page of an invitation to a role shows whoever holds its link. */
export type RoleInvitation = {
  view: "role_invitation";
  conference: { slug: string; title: LocalizedText; practice?: boolean };
  role: InvitableRole;
  pools: { key: string; name: LocalizedText }[];
  /** The address the invitation was sent to: the role goes to it, whoever opens the link. */
  email: string;
  lang: "en" | "es" | "pt";
  expiresAt: string;
  nameNeeded: boolean;
};

/**
 * A reviewer who can be assigned to a proposal, as a chair who manages it is shown them (the
 * Reviewers projection in packages/policy). `assigned` counts the proposals that chair manages.
 */
export type ReviewerCandidate = RoleHolder & {
  languages: string[];
  /** The languages they work in: their profile's, or what the chairs typed (then marked). */
  worksIn: string[];
  worksInTyped: boolean;
  assigned: number;
  maxLoad: number | null;
  /** They have as many proposals as they said they would take: offered all the same, last. */
  full: boolean;
};

/** A review that was sent, as a chair who manages its proposal reads it (packages/policy). */
export type ChairReview = {
  scores: Record<string, number>;
  comments: string;
  chairNote: string;
  recommendation: Recommendation | null;
  sentAt: string;
  /** When it was last changed, if that was after it was first sent. */
  changedAt: string | null;
};

/** Who reviews a proposal and who could, for a chair who manages it. */
export type ProposalReviewers = {
  view: "proposal_reviewers";
  submissionId: string;
  /** The review pool of the proposal's format: a "committee" wherever a person reads it. */
  pool: string | null;
  needed: number;
  /**
   * Everyone assigned to it. `blocked`: they can no longer review it, and are not counted.
   * `review`: their review once it is sent; until then nothing says whether they began one.
   */
  assigned: (RoleHolder & {
    assignedAt: string;
    blocked: boolean;
    review: ChairReview | null;
  })[];
  /** Sent reviews by people who are no longer assigned to it. */
  otherReviews: (RoleHolder & { review: ChairReview })[];
  /** Who said they could not review it, with their reason and their note for the chairs. */
  declined: (RoleHolder & {
    reason: "conflict" | "expertise" | "time";
    note: string | null;
    at: string;
  })[];
  takes: "yes" | "call_not_closed" | "not_under_consideration";
  candidates: ReviewerCandidate[];
};

/** One proposal on the chairs' Assignments page. */
export type AssignmentsProposal = {
  id: string;
  title: string;
  typeKey: string;
  reviewers: RoleHolder[];
  short: boolean;
  /** How many reviews of it were sent. */
  sent: number;
};

/** One review pool on that page: its totals, and one page of its proposals. */
export type AssignmentsPool = {
  key: string;
  needed: number;
  proposals: number;
  short: number;
  /** How many have their reviewers and fewer sent reviews than the committee asks for. */
  waiting: number;
  items: AssignmentsProposal[];
  nextCursor: string | null;
};

/** Where a reviewer's own review of a proposal stands. */
export type OwnReviewStatus = "not_started" | "draft" | "sent";

/** A reviewer's own review of a proposal (the own-review projection in packages/policy). */
export type OwnReview = {
  view: "own_review";
  submissionId: string;
  status: OwnReviewStatus;
  /** The version a save names; 0 while nothing has been saved. */
  version: number;
  scores: Record<string, number>;
  comments: string;
  chairNote: string;
  recommendation: Recommendation | null;
  sentAt: string | null;
  updatedAt: string | null;
  /** The conference is in review: the review can be saved, sent and changed. */
  open: boolean;
  /** "I cannot review this proposal" is offered. */
  canDecline: boolean;
};

/** A reviewer's own list for one conference ("My reviews"). */
export type MyReviews = {
  view: "my_reviews";
  conference: {
    slug: string;
    title: LocalizedText;
    timezone: string;
    defaultLanguage: string;
    /** A practice conference (spec 07). Absent from every other. */
    practice?: boolean;
  };
  open: boolean;
  reviewsDue: string | null;
  counts: { sent: number; draft: number; notStarted: number };
  committees: { key: string; name: LocalizedText; guidelines: LocalizedText | null }[];
  formats: Record<string, LocalizedText>;
  proposals: {
    submissionId: string;
    title: string;
    typeKey: string;
    language: string;
    status: OwnReviewStatus;
  }[];
};

export type Assignments = {
  view: "assignments";
  callClosed: boolean;
  /** Proposals not listed: the chair's own, and those they have a conflict with. */
  excluded: number;
  pools: AssignmentsPool[];
};

/** How many of a proposal's sent reviews recommend each of the three. */
export type RecommendationCounts = Record<Recommendation, number>;

/** One proposal on the chairs' Decisions page (the Decisions projection in packages/policy). */
export type DecisionsProposal = {
  id: string;
  title: string;
  typeKey: string;
  /** Its authors were told that it is on the waiting list. */
  waitlisted: boolean;
  /** How many reviews of it were sent, and what they recommend. */
  sent: number;
  recommendations: RecommendationCounts;
  /** The decision recorded and not sent yet. */
  recorded: DecisionOutcome | null;
};

/** One review pool on that page: its totals, and one page of its proposals. */
export type DecisionsPool = {
  key: string;
  /** How many reviews the committee asks for per proposal. */
  needed: number;
  proposals: number;
  /** How many of them have no decision at all yet. */
  undecided: number;
  items: DecisionsProposal[];
  nextCursor: string | null;
};

export type Decisions = {
  view: "decisions";
  canRecord: boolean;
  canSend: boolean;
  /** Proposals not listed: the chair's own, and those they have a conflict with. */
  excluded: number;
  pools: DecisionsPool[];
};

/**
 * What sending the decisions would do, or did: numbers that count every decision waiting at
 * the conference, also for proposals the chair is not shown.
 */
export type SendSummary = {
  view: "send_decisions";
  canSend: boolean;
  accepted: number;
  waitlisted: number;
  rejected: number;
  people: number;
  /** Proposals under consideration with no decision: they are told nothing. */
  undecided: number;
  /** Decisions that are not sent because their proposal was withdrawn or returned to a draft. */
  dropped: number;
};

/**
 * The confirmation: the numbers, the wording in force for the three emails (subject and text,
 * in every language), and the token a send has to name, which covers both.
 */
export type SendConfirmation = SendSummary & {
  emails: DecisionWording;
  token: string;
};

/** The Decision section of a proposal's page, for a chair who manages it. */
export type ProposalDecision = {
  view: "proposal_decision";
  submissionId: string;
  takes: "yes" | "not_in_review" | "decided" | "not_under_consideration";
  /** The outcomes that can be recorded now. */
  outcomes: DecisionOutcome[];
  recorded: { outcome: DecisionOutcome; at: string } | null;
  /** What the authors were last told, and when. */
  told: { outcome: DecisionOutcome; at: string } | null;
  reviews: { sent: number; asked: number; recommendations: RecommendationCounts };
  canSend: boolean;
};

/** The decision about a proposal, as its owner and confirmed co-authors read it once sent. */
export type AuthorDecision = {
  view: "author_decision";
  submissionId: string;
  outcome: DecisionOutcome;
  sentAt: string;
  /** The reviewers' comments for the authors: the first is "Reviewer 1". Never a name. */
  comments: string[];
};
