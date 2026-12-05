import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigserial,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/*
 * Database tables. Shapes mirror packages/schema; change the Zod schema first, then this file,
 * then run `npm run db:generate -w @elochair/server` to write a migration.
 */

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const created = () => ts("created_at").notNull().defaultNow();

export const people = pgTable("people", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Always stored lowercased. */
  email: text("email").notNull().unique(),
  displayName: text("display_name"),
  orcid: text("orcid"),
  affiliation: text("affiliation"),
  country: text("country"),
  languages: text("languages").array().notNull().default(sql`'{}'::text[]`),
  /** Bios per language: { "en": "...", "es": "..." }. */
  bios: jsonb("bios").notNull().default({}),
  pronouns: text("pronouns"),
  /**
   * The language the person last used the site in ("en", "es" or "pt"), or null: what their
   * mail is written in where their profile's languages name none of the three (mailLanguageFor
   * in packages/schema). Written by rememberSiteLanguage in repo.ts and nowhere else. A version
   * from before the column neither reads nor writes it; fillSiteLanguages puts right what such
   * a version left empty, at every start of the server.
   */
  siteLanguage: text("site_language"),
  siteAdmin: boolean("site_admin").notNull().default(false),
  createdAt: created(),
  /**
   * Test people (spec 04): the conference this person is a test person of, and which of its
   * test people they are ("author1"). Null for everyone else. A test person cannot sign in:
   * a chair of that conference acts as one (sessions.acting_as_person_id).
   */
  testOfConferenceId: uuid("test_of_conference_id").references((): AnyPgColumn => conferences.id, {
    onDelete: "cascade",
  }),
  testKey: text("test_key"),
});

export const conferences = pgTable(
  "conferences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    phase: text("phase").notNull().default("draft"),
    /** A validated ConferenceConfig. */
    config: jsonb("config").notNull(),
    createdAt: created(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    /**
     * When the conference was first found in a phase in which its reviewers can read
     * (`reviewing` or a later one). Set once, by whatever gives a conference its phase
     * (repo.ts), and never cleared: a conference that is moved back out of review has still been
     * in review, and reviews of its proposals may have been sent. It says nothing that the
     * chairs do not know. Null for a conference that has never been in such a phase.
     */
    reviewBeganAt: ts("review_began_at"),
    /**
     * A practice conference (spec 07): the conference it was copied from. Null for every
     * other conference. Written once, by the command that makes a practice conference
     * (services/practice.ts), and by nothing else: it is no setting, and no save of a
     * configuration can carry it. The conference it names cannot be deleted while it does,
     * so that a practice conference never becomes a real one by losing it.
     */
    practiceOf: uuid("practice_of").references((): AnyPgColumn => conferences.id, {
      onDelete: "restrict",
    }),
  },
  (t) => [
    check(
      "conferences_phase_check",
      sql`${t.phase} in ('draft','cfp_open','reviewing','deciding','confirming','scheduling','published','archived')`,
    ),
    // Never a practice conference of itself.
    check("conferences_practice_of_check", sql`${t.practiceOf} <> ${t.id}`),
  ],
);

export const conferenceRoles = pgTable(
  "conference_roles",
  {
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    scope: text("scope").array().notNull().default(sql`'{}'::text[]`),
    createdAt: created(),
  },
  (t) => [
    primaryKey({ columns: [t.conferenceId, t.personId, t.role] }),
    check(
      "conference_roles_role_check",
      sql`${t.role} in ('admin','chair','track_chair','reviewer')`,
    ),
  ],
);

export const submissions = pgTable(
  "submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    /** The creator: the only person who may change the submission. */
    ownerPersonId: uuid("owner_person_id")
      .notNull()
      .references(() => people.id),
    /** Optimistic concurrency: increases on every change. */
    version: integer("version").notNull().default(1),
    typeKey: text("type_key").notNull(),
    trackKey: text("track_key"),
    topicKeys: text("topic_keys").array().notNull().default(sql`'{}'::text[]`),
    language: text("language").notNull(),
    title: text("title").notNull(),
    abstract: text("abstract").notNull(),
    fields: jsonb("fields").notNull().default({}),
    participationMode: text("participation_mode"),
    status: text("status").notNull().default("draft"),
    createdAt: created(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    submittedAt: ts("submitted_at"),
    /**
     * A test proposal (spec 04): started by a test author of the conference. Set at creation
     * and never changed. It is counted nowhere and shown only under its label.
     */
    test: boolean("test").notNull().default(false),
  },
  (t) => [index("submissions_conference_idx").on(t.conferenceId, t.status)],
);

export const contributions = pgTable(
  "contributions",
  {
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id),
    role: text("role").notNull(),
    position: integer("position").notNull(),
    /** invited → confirmed, or → declined (kept as evidence). The owner starts confirmed. */
    status: text("status").notNull().default("confirmed"),
    /** What the owner typed when inviting; shown instead of the profile until confirmed. */
    invitedEmail: text("invited_email"),
    invitedName: text("invited_name"),
    invitedAffiliation: text("invited_affiliation"),
    invitedAt: ts("invited_at"),
    /** Last time an invitation email went out (for the once-an-hour resend limit). */
    lastSentAt: ts("last_sent_at"),
  },
  (t) => [
    primaryKey({ columns: [t.submissionId, t.personId] }),
    check("contributions_status_check", sql`${t.status} in ('invited','confirmed','declined')`),
    index("contributions_invited_email_idx").on(t.invitedEmail, t.invitedAt),
    index("contributions_person_idx").on(t.personId),
  ],
);

/**
 * What a proposal holds about each of its people (spec 05, §1.4): the name as it should
 * appear, an affiliation, one bio and one link. It is what every view of the proposal shows of
 * a person, and what the program will print; `people` holds the account's own profile, which a
 * proposal no longer shows.
 *
 * A row is there while its person is on the proposal, invited or confirmed, and for nobody
 * else:
 * - It is made with the person's place on the proposal (services/entries.ts): from the owner's
 *   profile for the owner, from what the owner typed for someone invited.
 * - It goes when they decline or leave, and with their row of `contributions` when the owner
 *   removes them or the proposal is deleted (the foreign key, cascade). What the owner typed
 *   when inviting stays on `contributions`, for the chairs, as it always has.
 * - `saved_at` and `saved_by_person_id` say who last saved it. Both are null on a row nobody
 *   has saved since it was made; the person's id becomes null if their record is ever deleted.
 *
 * A version of the app from before this table reads and writes none of it, and keeps working:
 * it shows a confirmed person by their profile and an invited one as typed, as it always did.
 * What it leaves behind is put right when this version starts again (moveOverEntries): a
 * person it added has no row, and one who declined under it still has theirs.
 */
export const contributionEntries = pgTable(
  "contribution_entries",
  {
    submissionId: uuid("submission_id").notNull(),
    personId: uuid("person_id").notNull(),
    name: text("name"),
    affiliation: text("affiliation"),
    bio: text("bio"),
    /** One https address: a portfolio or a website. */
    link: text("link"),
    /*
     * What ELMS records of an entity (spec 08, §2), for the formats that ask: a person or a
     * group, where they are from, the name they are credited under, what they did in making
     * the work (MARC relator codes), and whether they are its lead entity. All empty for an
     * entry that says none of it, and for every entry of a format that does not ask.
     */
    entityType: text("entity_type"),
    countryOfOrigin: text("country_of_origin"),
    creditedAs: text("credited_as"),
    relators: text("relators").array().notNull().default(sql`'{}'::text[]`),
    workPrimary: boolean("work_primary").notNull().default(false),
    createdAt: created(),
    savedAt: ts("saved_at"),
    savedByPersonId: uuid("saved_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    primaryKey({ columns: [t.submissionId, t.personId] }),
    foreignKey({
      name: "contribution_entries_contribution_fk",
      columns: [t.submissionId, t.personId],
      foreignColumns: [contributions.submissionId, contributions.personId],
    }).onDelete("cascade"),
    check("contribution_entries_entity_type_check", sql`${t.entityType} in ('person','group')`),
    check("contribution_entries_country_of_origin_check", sql`${t.countryOfOrigin} ~ '^[A-Z]{2}$'`),
  ],
);

/**
 * A proposal's files (spec 05, §1.5): one row for each picture someone added under a files
 * field of its format. The file itself is on the server's disk, in the directory FILES_DIR,
 * never in the database (services/fileStore.ts); the answer to a files field is the proposal's
 * rows under that field's key.
 * - `kind`, `bytes`, `width` and `height` are of the file as it is stored: decoded and written
 *   again on arrival, without anything hidden inside it. `kind` is what the file was found to
 *   be by reading it, never what its name or the upload said.
 * - `storage_name` is the file's name on the disk: thirty-two random hexadecimal digits and
 *   the ending of its kind, made by the app. Nothing of the name the file had on its owner's
 *   device is kept anywhere. The name is told to nobody: a file is asked for by the row's id.
 * - `description` is what the picture shows, in the words of whoever added it.
 * - `sha256` and `small_sha256` are the SHA-256 of the picture and of its small copy, taken
 *   from the bytes the app wrote when it stored them (sixty-four hexadecimal digits each).
 *   They are the app's own record of what it stored: a backup carries them in its list, and a
 *   copy of a file is held to them (deploy/backup.sh). Told to nobody, like the name. Null
 *   on a row written before they were recorded, or by a version of the app from before them:
 *   `recordMissingHashes` fills them in from the files on the disk when the server starts.
 *
 * What survives what:
 * - A row goes with its proposal (`submission_id`, cascade), and is deleted when its file is
 *   taken off the form. The file leaves the disk a day later (FILES.removalDelayHours), so
 *   that a backup of the database never names a file that the copy of the files made right
 *   after it lacks. A file on the disk that no row names is removed by the same sweep.
 * - A person's deletion does not fail on it: `added_by_person_id` becomes null.
 *
 * A version of the app from before this table reads and writes none of it, and keeps working.
 * It deletes a draft, and the rows go with it; the files they named are then removed by this
 * version's sweep, a day after it starts again. What such a version cannot do is read a
 * configuration that has a files field at all (spec 05, §1.5, "No way back past it").
 */
export const submissionFiles = pgTable(
  "submission_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    fieldKey: text("field_key").notNull(),
    kind: text("kind").notNull(),
    bytes: integer("bytes").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    description: text("description").notNull(),
    storageName: text("storage_name").notNull().unique(),
    addedByPersonId: uuid("added_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    addedAt: ts("added_at").notNull().defaultNow(),
    /** The order files were added in, which two files added in the same instant still have. */
    seq: bigserial("seq", { mode: "number" }).notNull(),
    sha256: text("sha256"),
    smallSha256: text("small_sha256"),
  },
  (t) => [
    index("submission_files_submission_idx").on(t.submissionId, t.fieldKey),
    check("submission_files_kind_check", sql`${t.kind} in ('jpeg','png','webp')`),
    // A name of the app's own making and nothing else: never a path, whatever wrote the row.
    check(
      "submission_files_storage_name_check",
      sql`${t.storageName} ~ '^[0-9a-f]{32}[.](jpg|png|webp)$'`,
    ),
    // A SHA-256 or nothing (a check passes on null): whatever wrote the row.
    check("submission_files_sha256_check", sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check("submission_files_small_sha256_check", sql`${t.smallSha256} ~ '^[0-9a-f]{64}$'`),
  ],
);

export const reviewerProfiles = pgTable(
  "reviewer_profiles",
  {
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    pools: text("pools").array().notNull(),
    expertise: text("expertise").array().notNull().default(sql`'{}'::text[]`),
    languages: text("languages").array().notNull(),
    maxLoad: integer("max_load").notNull().default(8),
  },
  (t) => [primaryKey({ columns: [t.conferenceId, t.personId] })],
);

export const conflicts = pgTable(
  "conflicts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    submissionId: uuid("submission_id").references(() => submissions.id, { onDelete: "cascade" }),
    otherPersonId: uuid("other_person_id").references(() => people.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    declaredBy: text("declared_by").notNull(),
    createdAt: created(),
  },
  (t) => [
    check(
      "conflicts_target_check",
      sql`${t.submissionId} is not null or ${t.otherPersonId} is not null`,
    ),
    index("conflicts_person_idx").on(t.conferenceId, t.personId),
  ],
);

/**
 * One reviewer on one proposal (spec 03, §1.3): at most one row for the two. The table holds
 * the assignments that stand, and nothing else, as it always has: whatever reads it reads the
 * ones that count, in this version of the app and in every earlier one. Taking a reviewer off a
 * proposal deletes the row and writes the record of it to `assignment_releases`, in the same
 * transaction.
 */
export const assignments = pgTable(
  "assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    reviewerId: uuid("reviewer_id")
      .notNull()
      .references(() => people.id),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    createdAt: created(),
    dueAt: ts("due_at"),
    /** The chair who made it. Null on rows from before this column, and on seeded ones. */
    assignedByPersonId: uuid("assigned_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
  },
  (t) => [unique("assignments_reviewer_submission").on(t.reviewerId, t.submissionId)],
);

/**
 * The record of every assignment that was released (spec 03, §1.3): what the assignment was,
 * and when, why and by whom it ended. A row here gives nobody anything. It is read for three
 * things only, all in services/assignments.ts: that a proposal has had a reviewer (the guard on
 * anonymity, and the rule that such a proposal keeps its format), and who left a proposal
 * because of a conflict (never offered for it again).
 *
 * What survives what:
 * - The record of who reviewed a proposal goes with the proposal, as its assignments do
 *   (`submission_id`, cascade): an owner deleting a draft never fails on it, and nothing is left
 *   of a proposal that is gone.
 * - A person's deletion does not fail on it either, and does not take the record away: their
 *   id becomes null (`reviewer_id`, `assigned_by_person_id`, `released_by_person_id`), and the
 *   proposal keeps the fact that it has had a reviewer.
 * - `assignment_id` is the id the row in `assignments` had. That row is gone, so it is no
 *   foreign key.
 */
export const assignmentReleases = pgTable(
  "assignment_releases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    reviewerId: uuid("reviewer_id").references(() => people.id, { onDelete: "set null" }),
    assignmentId: uuid("assignment_id").notNull(),
    assignedByPersonId: uuid("assigned_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    assignedAt: ts("assigned_at").notNull(),
    releasedByPersonId: uuid("released_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    releasedAt: ts("released_at").notNull(),
    reason: text("reason").notNull(),
    /**
     * What the reviewer wrote for the chairs when they said they could not review the proposal
     * (spec 03, §1.3). Null where they wrote nothing, and on every release that was not theirs.
     * It is a person's text: shown only to a chair who manages the proposal, never audited.
     */
    note: text("note"),
  },
  (t) => [
    check(
      "assignment_releases_reason_check",
      sql`${t.reason} in ('chair','conflict','expertise','time','role_removed')`,
    ),
    index("assignment_releases_submission_idx").on(t.submissionId),
    index("assignment_releases_conference_idx").on(t.conferenceId),
  ],
);

/**
 * One reviewer's review of one proposal (spec 03, §1.4): at most one row for the two. A draft
 * is its reviewer's own, and nothing a chair reads says that one exists; a sent review is read
 * by the chairs who manage the proposal.
 *
 * A review belongs to a proposal and a reviewer, not to a row of `assignments`: that row is
 * deleted when the assignment is released, which is what lets every version of the app read
 * `assignments` as the assignments that stand. What keeps the two in step is the code that
 * releases (services/assignments.ts): a release takes the reviewer's draft with it, and an
 * assignment whose review was sent is not released.
 *
 * What survives what:
 * - A review goes with its proposal and with its conference, as the proposal's assignments and
 *   their record do (`submission_id`, `conference_id`, cascade): an owner deleting a draft
 *   never fails on it, and nothing is left of a proposal that is gone.
 * - It does not go with its reviewer, and it does not lose them (`reviewer_id`, no action, as
 *   on `assignments`): a review is one person's judgement, in their words, and it neither
 *   vanishes nor becomes nobody's because a row of `people` was deleted. Whoever deletes a
 *   person decides first what becomes of their reviews.
 */
export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    reviewerId: uuid("reviewer_id")
      .notNull()
      .references(() => people.id),
    /** Optimistic concurrency, as for a proposal: increases on every save. */
    version: integer("version").notNull().default(1),
    status: text("status").notNull().default("draft"),
    /** A whole number for each criterion answered: { "<criterion key>": 4 }. */
    scores: jsonb("scores").notNull().default({}),
    /** For the authors. */
    comments: text("comments").notNull().default(""),
    /** For the chairs only. */
    chairNote: text("chair_note").notNull().default(""),
    recommendation: text("recommendation"),
    createdAt: created(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    /** When it was first sent; null while it is a draft. */
    sentAt: ts("sent_at"),
  },
  (t) => [
    unique("reviews_submission_reviewer").on(t.submissionId, t.reviewerId),
    check("reviews_status_check", sql`${t.status} in ('draft','sent')`),
    check("reviews_recommendation_check", sql`${t.recommendation} in ('accept','unsure','reject')`),
    // Sent is said once: a sent review has the time it was sent, and a draft has none.
    check("reviews_sent_check", sql`(${t.status} = 'sent') = (${t.sentAt} is not null)`),
    index("reviews_conference_idx").on(t.conferenceId, t.status),
    index("reviews_reviewer_idx").on(t.reviewerId),
  ],
);

/**
 * The decisions about proposals (spec 03, §1.6): accept, waitlist or reject, as a chair
 * recorded each, and whether it was sent to the authors.
 *
 * A decision is kept here, apart from its proposal, until the chairs send the decisions. Only
 * the sending writes `submissions.status`, which is what the proposal's people see and what
 * every rule reads: a decision that is not sent changes nothing outside this table. The
 * version of the app before this table reads none of it.
 * - A proposal has at most one decision that is not sent (the partial unique index): recording
 *   again changes it, and taking it back deletes it.
 * - A sent decision is never changed or deleted. A proposal on the waiting list can get another
 *   one later, so a proposal may have two sent rows: the last is what its authors were told.
 * - `comments` is what the authors were sent of the reviews, written when the decision is
 *   sent: each sent review's comments for the authors, in the order they are numbered for them.
 *   No reviewer's id is kept with it, so nothing an author is shown leads back to one.
 *
 * It goes with its proposal and its conference (cascade), as the proposal's reviews do, and it
 * outlives the chairs it names (their ids become null).
 */
export const decisions = pgTable(
  "decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    outcome: text("outcome").notNull(),
    /** The chair who recorded it, or last changed it. Null on one made on the server. */
    decidedByPersonId: uuid("decided_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    /** When it was recorded, or last changed. */
    decidedAt: ts("decided_at").notNull(),
    /** When it was sent to the authors; null until it is. */
    sentAt: ts("sent_at"),
    sentByPersonId: uuid("sent_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    /** A list of texts: the reviewers' comments for the authors, as they were sent. */
    comments: jsonb("comments"),
  },
  (t) => [
    check("decisions_outcome_check", sql`${t.outcome} in ('accepted','waitlisted','rejected')`),
    // Sent is said once: a sent decision has what the authors were sent with it, and one that
    // is not sent has nothing of the kind yet.
    check("decisions_sent_check", sql`(${t.sentAt} is null) = (${t.comments} is null)`),
    // One decision waiting to be sent for a proposal, whatever was checked before writing it.
    uniqueIndex("decisions_one_waiting").on(t.submissionId).where(sql`${t.sentAt} is null`),
    index("decisions_conference_idx").on(t.conferenceId, t.sentAt),
    index("decisions_submission_idx").on(t.submissionId),
  ],
);

export const loginTokens = pgTable("login_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  /** SHA-256 of the token; the token itself is only ever in the email. */
  tokenHash: text("token_hash").notNull().unique(),
  lang: text("lang").notNull().default("en"),
  /** SHA-256 of email + the 8-digit code from the same email (for typing into an installed app). */
  codeHash: text("code_hash"),
  /** Wrong codes tried against this token; it stops accepting codes at the limit. */
  codeAttempts: integer("code_attempts").notNull().default(0),
  createdAt: created(),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
});

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  personId: uuid("person_id")
    .notNull()
    .references(() => people.id, { onDelete: "cascade" }),
  createdAt: created(),
  expiresAt: ts("expires_at").notNull(),
  lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  userAgent: text("user_agent"),
  /**
   * "View as" (spec 04): the test person this session acts as, if it does. The session is
   * still its own person's; whether they may act is checked again on every request.
   */
  actingAsPersonId: uuid("acting_as_person_id").references(() => people.id, {
    onDelete: "set null",
  }),
});

export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    tier: text("tier").notNull(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    createdAt: created(),
    expiresAt: ts("expires_at"),
    revokedAt: ts("revoked_at"),
    lastUsedAt: ts("last_used_at"),
  },
  (t) => [check("api_tokens_tier_check", sql`${t.tier} in ('M','C')`)],
);

/** Append-only: a trigger (see the custom migration) rejects UPDATE, DELETE and TRUNCATE. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: ts("at").notNull().defaultNow(),
    actorKind: text("actor_kind").notNull(),
    actorPersonId: uuid("actor_person_id"),
    tokenId: uuid("token_id"),
    conferenceId: uuid("conference_id"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    details: jsonb("details").notNull().default({}),
  },
  (t) => [
    check("audit_actor_kind_check", sql`${t.actorKind} in ('human','agent_m','agent_c','system')`),
    index("audit_conference_idx").on(t.conferenceId, t.at),
  ],
);

export const outbox = pgTable(
  "outbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    toEmail: text("to_email").notNull(),
    subject: text("subject").notNull(),
    bodyText: text("body_text").notNull(),
    kind: text("kind").notNull(),
    createdAt: created(),
    sentAt: ts("sent_at"),
    attempts: integer("attempts").notNull().default(0),
    /** Set while a delivery pass owns the row, so overlapping passes never send twice. */
    claimedAt: ts("claimed_at"),
    /** Earliest time of the next attempt (exponential backoff after failures). */
    nextAttemptAt: ts("next_attempt_at").notNull().defaultNow(),
    lastError: text("last_error"),
  },
  (t) => [index("outbox_pending_idx").on(t.sentAt, t.nextAttemptAt)],
);

/** Who acknowledged which version of a conference agreement, and when (consent records). */
export const agreementAcks = pgTable(
  "agreement_acks",
  {
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    version: text("version").notNull(),
    acceptedAt: ts("accepted_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.personId, t.conferenceId, t.key, t.version] })],
);

/**
 * Every invitation email sent (first invitations and resends), for the daily abuse limits.
 * Server-internal and never projected. It holds IDs only, and nothing deletes from it:
 * removing an invitee or deleting a draft must not hand back the sender's or the recipient's
 * budget, so `submission_id` deliberately has no foreign key.
 */
export const invitationSends = pgTable(
  "invitation_sends",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerPersonId: uuid("owner_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** One person row per normalized address, so this is the recipient address too. */
    recipientPersonId: uuid("recipient_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    submissionId: uuid("submission_id"),
    kind: text("kind").notNull(),
    sentAt: ts("sent_at").notNull(),
  },
  (t) => [
    check("invitation_sends_kind_check", sql`${t.kind} in ('invite','resend')`),
    index("invitation_sends_owner_idx").on(t.ownerPersonId, t.sentAt),
    index("invitation_sends_recipient_idx").on(t.recipientPersonId, t.sentAt),
  ],
);

/** Single-use links in invitation emails (stored as hashes, like sign-in tokens). */
export const invitationTokens = pgTable(
  "invitation_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    lang: text("lang").notNull().default("en"),
    createdAt: created(),
    expiresAt: ts("expires_at").notNull(),
    usedAt: ts("used_at"),
  },
  (t) => [index("invitation_tokens_target_idx").on(t.submissionId, t.personId)],
);

/**
 * Invitations to a role at a conference (reviewer or chair), sent by a chair to an address
 * (spec 03, §1.2). A row holds what the chair typed, and nothing from anyone's profile.
 * - `person_id` is the one person row of the invited address: the role goes to that person when
 *   the invitation is accepted, whoever opens the link.
 * - The link's token is stored only as a hash. It works while the row is not answered, not
 *   cancelled and not expired; sending the invitation again puts a new hash in its place.
 * - Rows are kept: an answer or a cancellation is recorded on the row, never by deleting it.
 */
export const roleInvitations = pgTable(
  "role_invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    /** Review pool keys for a reviewer; empty for a chair. */
    pools: text("pools").array().notNull().default(sql`'{}'::text[]`),
    /** What the chair typed: shown instead of the profile until the invitation is accepted. */
    invitedEmail: text("invited_email").notNull(),
    invitedName: text("invited_name"),
    /**
     * What else the chairs typed about the person, from a pasted list of reviewers (spec 05,
     * §1.7): for the chairs' own list, like the name. A country is its two-letter code; the
     * languages are codes. Never mailed, never written to a profile, never shown to the person.
     */
    invitedAffiliation: text("invited_affiliation"),
    invitedCountry: text("invited_country"),
    invitedLanguages: text("invited_languages").array().notNull().default(sql`'{}'::text[]`),
    /** The language of the email, chosen by the chair. */
    lang: text("lang").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    /** The chair who invited. Kept as null if that person's record is ever deleted. */
    invitedByPersonId: uuid("invited_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    createdAt: created(),
    /** Last time the email went out (for the once-an-hour resend limit, and shown to chairs). */
    lastSentAt: ts("last_sent_at").notNull(),
    expiresAt: ts("expires_at").notNull(),
    answeredAt: ts("answered_at"),
    answer: text("answer"),
    cancelledAt: ts("cancelled_at"),
  },
  (t) => [
    check("role_invitations_role_check", sql`${t.role} in ('reviewer','chair')`),
    check("role_invitations_lang_check", sql`${t.lang} in ('en','es','pt')`),
    check("role_invitations_answer_check", sql`${t.answer} in ('accepted','declined')`),
    check(
      "role_invitations_answered_check",
      sql`(${t.answer} is null) = (${t.answeredAt} is null)`,
    ),
    // A reviewer is invited to at least one pool, a chair to none: an empty scope on a
    // reviewer's role would mean every pool.
    check(
      "role_invitations_pools_check",
      sql`(${t.role} = 'reviewer' and cardinality(${t.pools}) >= 1) or (${t.role} = 'chair' and cardinality(${t.pools}) = 0)`,
    ),
    index("role_invitations_conference_idx").on(t.conferenceId, t.invitedEmail),
    index("role_invitations_person_idx").on(t.personId),
  ],
);

/**
 * Every role invitation email sent (first invitations and resends), for the daily limits.
 * Server-internal and never projected. It holds IDs only, and nothing deletes from it:
 * cancelling an invitation must not hand back the inviting chair's or the recipient's budget,
 * so `conference_id` and `invitation_id` deliberately have no foreign key.
 */
export const roleInvitationSends = pgTable(
  "role_invitation_sends",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    inviterPersonId: uuid("inviter_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** One person row per normalized address, so this is the recipient address too. */
    recipientPersonId: uuid("recipient_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    conferenceId: uuid("conference_id"),
    invitationId: uuid("invitation_id"),
    kind: text("kind").notNull(),
    sentAt: ts("sent_at").notNull(),
  },
  (t) => [
    check("role_invitation_sends_kind_check", sql`${t.kind} in ('invite','resend')`),
    index("role_invitation_sends_inviter_idx").on(t.inviterPersonId, t.sentAt),
    index("role_invitation_sends_recipient_idx").on(t.recipientPersonId, t.sentAt),
  ],
);

/**
 * The lists of reviewers that were sent (spec 05, §1.7): one row for each time a chair
 * confirmed a list, under the id the page made at that moment. One press of the send button
 * is one sending: a request that arrives again under an id that is here is answered with what
 * happened the first time, and sends nothing, whatever the invited people have done since.
 * - `request_hash` is a hash of what was asked for (the committee and the rows). A request
 *   under the same id that asks for something else is not the same list, and is refused.
 * - `results` is what each row was answered, in the order of the list: outcome words only. No
 *   address is here, and nothing a chair typed.
 * Server-internal and never projected. Rows are kept, as invitations are.
 */
export const roleInvitationLists = pgTable("role_invitation_lists", {
  /** Made by the page when the chair confirmed; never by the database. */
  id: uuid("id").primaryKey(),
  conferenceId: uuid("conference_id")
    .notNull()
    .references(() => conferences.id, { onDelete: "cascade" }),
  inviterPersonId: uuid("inviter_person_id")
    .notNull()
    .references(() => people.id, { onDelete: "cascade" }),
  requestHash: text("request_hash").notNull(),
  results: jsonb("results").notNull(),
  createdAt: ts("created_at").notNull(),
});

/**
 * A person's choices about the emails of the review phase at one conference (spec 03, §1.7):
 * at most one row for the two. No row means the defaults (DEFAULT_NOTIFICATION_CHOICES): one
 * summary a day, and the reminder. The first two choices are read while the person reviews
 * there, the third while they chair it; the row stays when a role goes, and means nothing then.
 */
export const notificationChoices = pgTable(
  "notification_choices",
  {
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    /** When proposals are assigned to them: each one, one summary a day, or none. */
    assignments: text("assignments").notNull().default("daily"),
    /** The one reminder before reviews are due. */
    reminder: boolean("reminder").notNull().default(true),
    /** For a chair, notices about reviewing: each one, one summary a day, or none. */
    chairNotices: text("chair_notices").notNull().default("daily"),
  },
  (t) => [
    primaryKey({ columns: [t.personId, t.conferenceId] }),
    check(
      "notification_choices_assignments_check",
      sql`${t.assignments} in ('each','daily','none')`,
    ),
    check(
      "notification_choices_chair_notices_check",
      sql`${t.chairNotices} in ('each','daily','none')`,
    ),
  ],
);

/**
 * Something a person is to be told about by email (spec 03, §1.7): written when it happens, in
 * the transaction of what caused it, and looked at afterwards by one job (services/
 * notifications.ts), which makes an email of it, or of several, as that person chose, or none.
 * IDs, a kind, a reason out of three and times: nothing a person typed.
 * - `assigned`: to a reviewer, a proposal was assigned to them;
 * - `declined`: to a chair, a reviewer gave a proposal back (`reason` says why);
 * - `reviews_complete`: to a chair, a proposal has all the reviews its committee asks for.
 * A row is `pending` until the job has decided: `sent` once an email that counts it is in the
 * outbox, `dropped` when none will be (the person chose no email, or it is no longer true). The
 * mark and the outbox row are written in one transaction, so a second run finds nothing to do.
 *
 * It goes with its conference, its proposal and its person (cascade): nothing is left to send
 * about what is gone, and deleting any of them never fails on it.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    /** Who is to be told. */
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    /** The proposal it is about. Never named in an email: it is how the job checks it again. */
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    /** For `declined`: why the reviewer said they cannot review it. Null for the other kinds. */
    reason: text("reason"),
    createdAt: created(),
    status: text("status").notNull().default("pending"),
    /** When the job decided; null while the row is pending. */
    doneAt: ts("done_at"),
  },
  (t) => [
    check("notifications_kind_check", sql`${t.kind} in ('assigned','declined','reviews_complete')`),
    check("notifications_reason_check", sql`${t.reason} in ('conflict','expertise','time')`),
    check("notifications_status_check", sql`${t.status} in ('pending','sent','dropped')`),
    // Decided is said once: a row that is not pending has the time it was decided.
    check("notifications_done_check", sql`(${t.status} = 'pending') = (${t.doneAt} is null)`),
    index("notifications_pending_idx").on(t.status, t.conferenceId),
  ],
);

/**
 * Every reminder before reviews are due that has gone out: one row for a conference and the
 * day it was for (spec 03, §1.7), written in the transaction that puts the reminders in the
 * outbox. The reminder is decided once for all of a conference's reviewers together, so this is
 * all that has to be remembered. Rows are kept: a day that was reminded once is never reminded
 * again, also when the chairs move the day away and back. A day they have not had before is
 * another day.
 */
export const reviewReminders = pgTable(
  "review_reminders",
  {
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    /** The day reviews were due when it went out. */
    reviewsDue: ts("reviews_due").notNull(),
    sentAt: ts("sent_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.conferenceId, t.reviewsDue] })],
);

/*
 * A conference's own page (spec 06): the page its chairs are editing, the page everyone is
 * shown, and the page that was shown before it. One row for a conference, made the first time
 * a chair saves a draft or the `load-page` command loads one; a conference without a row has
 * no page of its own and is shown as it always was.
 *
 * - `draft`, `published` and `previous` each hold a whole page (ConferencePage in
 *   packages/schema): data, never HTML. `published` is null until the first "Publish";
 *   `previous` holds what `published` held before the latest publish, and "Bring back the
 *   previous page" swaps the two.
 * - `version` counts every change to the row. A change names the version it was made on, and
 *   is refused where the row has moved on: two chairs do not overwrite each other silently.
 * - `loaded_sha256` is the SHA-256 of the page the `load-page` command wrote last, so that the
 *   command can tell a page the chairs have changed since from one they have not.
 *
 * A version of the app from before this table reads and writes none of it: a conference's page
 * is then what it was before pages (spec 06, §3).
 */
export const conferencePages = pgTable(
  "conference_pages",
  {
    conferenceId: uuid("conference_id")
      .primaryKey()
      .references(() => conferences.id, { onDelete: "cascade" }),
    version: integer("version").notNull().default(1),
    draft: jsonb("draft").notNull(),
    draftSavedAt: ts("draft_saved_at").notNull().defaultNow(),
    draftSavedByPersonId: uuid("draft_saved_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    published: jsonb("published"),
    publishedAt: ts("published_at"),
    publishedByPersonId: uuid("published_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    previous: jsonb("previous"),
    previousPublishedAt: ts("previous_published_at"),
    loadedSha256: text("loaded_sha256"),
  },
  (t) => [
    check("conference_pages_version_check", sql`${t.version} >= 1`),
    check("conference_pages_loaded_sha256_check", sql`${t.loadedSha256} ~ '^[0-9a-f]{64}$'`),
  ],
);

/*
 * The pictures of a conference's page (spec 06, §1.4): the same pipeline as a proposal's
 * pictures (decoded and written again, a small copy, the same store on the disk), kept apart
 * from them in a table and under a rule of their own (packages/policy/src/page.ts). A
 * proposal's picture is private to the proposal; one of these is public while the published
 * page uses it.
 *
 * The four columns the backups read are named as they are in `submission_files`
 * (`storage_name`, `bytes`, `sha256`, `small_sha256`): a backup reads the rows of both tables
 * out of its dump (deploy/backup.sh, `dump_names`), and renaming one breaks the backups
 * (backup-scripts.test.ts says so).
 *
 * A row goes with its conference, and is deleted by a save of the page once no page of the
 * conference (the draft, the published one, the one before) uses the picture and it has been
 * there a day. The file leaves the disk a day after its row (FileStore.sweep).
 *
 * A version of the app from before this table does not know these rows, and its sweep takes
 * their files for files that no row names: it removes them from the disk a day after they
 * were written (spec 06, §3, says what going back to such a version loses).
 */
export const pageImages = pgTable(
  "page_images",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conferenceId: uuid("conference_id")
      .notNull()
      .references(() => conferences.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    bytes: integer("bytes").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    description: text("description").notNull(),
    storageName: text("storage_name").notNull().unique(),
    addedByPersonId: uuid("added_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    addedAt: ts("added_at").notNull().defaultNow(),
    /** The order pictures were added in, which two added in the same instant still have. */
    seq: bigserial("seq", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    smallSha256: text("small_sha256"),
  },
  (t) => [
    index("page_images_conference_idx").on(t.conferenceId),
    check("page_images_kind_check", sql`${t.kind} in ('jpeg','png','webp')`),
    // A name of the app's own making and nothing else: never a path, whatever wrote the row.
    check(
      "page_images_storage_name_check",
      sql`${t.storageName} ~ '^[0-9a-f]{32}[.](jpg|png|webp)$'`,
    ),
    check("page_images_sha256_check", sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check("page_images_small_sha256_check", sql`${t.smallSha256} ~ '^[0-9a-f]{64}$'`),
  ],
);

/*
 * A conference's look (spec 06, step 3): an accent colour for each theme, a pair of fonts
 * from the app's list, and a logo (a picture of `page_images`). One row for a conference that
 * has chosen any of them; a conference without a row looks as it always did. `version`
 * counts the saves, and a save names the version it was made on.
 *
 * A version of the app from before this table reads and writes none of it: every conference
 * then wears the look it wore before (spec 06, §3).
 */
export const conferenceLooks = pgTable(
  "conference_looks",
  {
    conferenceId: uuid("conference_id")
      .primaryKey()
      .references(() => conferences.id, { onDelete: "cascade" }),
    version: integer("version").notNull().default(1),
    /** A validated ConferenceLook. */
    look: jsonb("look").notNull(),
    savedAt: ts("saved_at").notNull().defaultNow(),
    savedByPersonId: uuid("saved_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
  },
  (t) => [check("conference_looks_version_check", sql`${t.version} >= 1`)],
);
