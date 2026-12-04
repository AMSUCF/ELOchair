import type { ConferenceConfig, CustomField, SubmissionType } from "./config";
import type { Contribution, FieldValue, Submission, SubmissionFile } from "./domain";
import { fileRules } from "./files";
import { LIMITS } from "./limits";
import { findType } from "./lookup";
import { offersRole } from "./roles";
import { openTerms, TERMS, termsProblem } from "./terms";
import { countWords } from "./words";

export type SubmissionIssue = {
  path: string;
  code:
    | "unknown_type"
    | "unknown_track"
    | "unknown_topic"
    | "too_few_words"
    | "too_many_words"
    /** An answer of terms (spec 08): more terms than one answer holds, or a term too long. */
    | "too_many_terms"
    | "term_too_long"
    | "required"
    | "wrong_kind"
    /** A number outside the range its field allows (params: min, max where set). */
    | "out_of_range"
    /** A number with a fraction where its field takes whole numbers only. */
    | "not_integer"
    | "unknown_option"
    /** More files under a files field than it takes (params: count, max). */
    | "too_many_files"
    /** Files of a kind their field does not take, or no longer takes (params: count). */
    | "file_kind_not_taken"
    /** Files larger than their field takes, or takes now (params: count, max in megabytes). */
    | "file_too_large"
    | "team_size"
    | "no_lead"
    | "multiple_leads"
    | "lead_unconfirmed"
    /** A role chosen for someone that the proposal's format does not offer (spec 05, §1.1). */
    | "role_not_offered"
    | "contributor_name_missing"
    | "unknown_language"
    | "too_long"
    /** The format can change only while a draft. */
    | "locked"
    /** The conference's agreements must be acknowledged (current versions). */
    | "agreements_required"
    | "already_contributor"
    | "declined_cannot_reinvite"
    /** An address that nobody can be invited by (spec 04 says which, to its chairs). */
    | "cannot_be_invited"
    /** A test proposal takes its conference's test people only (spec 04). */
    | "test_people_only"
    | "owner_cannot_be_removed"
    /** A custom-field key the submission type does not define. */
    | "unknown_field"
    | "empty_title";
  params?: Record<string, string | number>;
};

const isUrl = (v: string) => {
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
};

/**
 * Whether a custom-field value counts as filled in: a ticked box, non-blank text, a non-empty
 * list or a number. An unticked box, blank text and an empty list do not.
 */
export function isFilledValue(v: FieldValue | undefined): boolean {
  if (v === undefined || v === false) return false;
  if (typeof v === "string") return v.trim() !== "";
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

/** What validation reads of a file: the field it answers, and what was stored of it. */
type StoredFile = Pick<SubmissionFile, "fieldKey" | "kind" | "bytes">;

/**
 * A files field (spec 05, §1.5): its answer is the proposal's files under its key, and never a
 * value among `fields`. Required means one file at least. Every file is held to the field as
 * it is now: of a kind it takes, and no larger than it takes. The upload sees to both on
 * arrival; this is what keeps a change of the field's settings from leaving a proposal with a
 * picture the field would refuse today.
 */
function checkFiles(
  f: CustomField,
  v: FieldValue | undefined,
  files: readonly StoredFile[],
): SubmissionIssue[] {
  const path = `fields.${f.key}`;
  if (v !== undefined) return [{ path, code: "wrong_kind" }];
  const count = files.length;
  if (count === 0) return f.required ? [{ path, code: "required" }] : [];
  const { accept, maxFiles, maxMegabytes, maxBytes } = fileRules(f);
  const issues: SubmissionIssue[] = [];
  if (count > maxFiles) {
    issues.push({ path, code: "too_many_files", params: { count, max: maxFiles } });
  }
  const otherKind = files.filter((file) => !accept.includes(file.kind)).length;
  if (otherKind > 0) {
    issues.push({ path, code: "file_kind_not_taken", params: { count: otherKind } });
  }
  const tooLarge = files.filter((file) => file.bytes > maxBytes).length;
  if (tooLarge > 0) {
    issues.push({ path, code: "file_too_large", params: { count: tooLarge, max: maxMegabytes } });
  }
  return issues;
}

function checkField(f: CustomField, v: FieldValue | undefined, lang: string): SubmissionIssue[] {
  const path = `fields.${f.key}`;
  // A required checkbox (consent, licence) must be ticked; an unticked optional one is fine.
  if (f.kind === "boolean") {
    if (v === undefined || v === false) return f.required ? [{ path, code: "required" }] : [];
    return typeof v === "boolean" ? [] : [{ path, code: "wrong_kind" }];
  }
  const empty =
    v === undefined ||
    (typeof v === "string" && v.trim() === "") ||
    (Array.isArray(v) && v.length === 0);
  if (empty) return f.required ? [{ path, code: "required" }] : [];

  const options = new Set(f.options?.map((o) => o.key));
  switch (f.kind) {
    case "text":
    case "longtext": {
      if (typeof v !== "string") return [{ path, code: "wrong_kind" }];
      // A question that takes terms (spec 08, §1.3): so many, each so long.
      if (f.open) {
        const problem = termsProblem(v);
        if (problem === "too_many_terms") {
          return [{ path, code: problem, params: { count: openTerms(v).length, max: TERMS.max } }];
        }
        return problem ? [{ path, code: problem, params: { max: TERMS.length } }] : [];
      }
      const n = countWords(v, lang);
      if (f.maxWords && n > f.maxWords) {
        return [{ path, code: "too_many_words", params: { count: n, max: f.maxWords } }];
      }
      return [];
    }
    case "url":
      return typeof v === "string" && isUrl(v) ? [] : [{ path, code: "wrong_kind" }];
    case "select":
      if (typeof v !== "string") return [{ path, code: "wrong_kind" }];
      return options.has(v) ? [] : [{ path, code: "unknown_option" }];
    case "multiselect":
      if (!Array.isArray(v)) return [{ path, code: "wrong_kind" }];
      return v.every((x) => options.has(x)) ? [] : [{ path, code: "unknown_option" }];
    // Never reached: a files field is checked by checkFiles, with the proposal's files.
    case "files":
      return [{ path, code: "wrong_kind" }];
    case "number": {
      if (typeof v !== "number" || !Number.isFinite(v)) return [{ path, code: "wrong_kind" }];
      const issues: SubmissionIssue[] = [];
      if (f.integer && !Number.isInteger(v)) issues.push({ path, code: "not_integer" });
      if ((f.min !== undefined && v < f.min) || (f.max !== undefined && v > f.max)) {
        const params: Record<string, number> = {};
        if (f.min !== undefined) params.min = f.min;
        if (f.max !== undefined) params.max = f.max;
        issues.push({ path, code: "out_of_range", params });
      }
      return issues;
    }
  }
}

/**
 * Check a submission against its type's rules. Returns machine-readable issues; the UI turns
 * codes into localized messages. An empty array means the submission can be submitted.
 */
export function validateSubmission(
  config: ConferenceConfig,
  submission: Pick<
    Submission,
    "typeKey" | "trackKey" | "topicKeys" | "language" | "title" | "abstract" | "fields"
  > & {
    participationMode?: Submission["participationMode"];
    /** The proposal's files: the answers to its format's files fields. Absent means none. */
    files?: readonly StoredFile[];
  },
  /**
   * The submission's contributions. Declined people are ignored. `hasName` (whether a name is
   * known for the person, from their profile or the invitation) is checked when given.
   */
  contributions: (Pick<Contribution, "role"> &
    Partial<Pick<Contribution, "status">> & { hasName?: boolean })[],
): SubmissionIssue[] {
  const type = findType(config, submission.typeKey);
  if (!type) return [{ path: "typeKey", code: "unknown_type" }];

  const issues: SubmissionIssue[] = [...sizeIssues(config, submission)];
  if (!submission.title.trim()) issues.push({ path: "title", code: "empty_title" });
  if (!config.languages.includes(submission.language)) {
    issues.push({ path: "language", code: "unknown_language" });
  }
  if (config.modality === "hybrid" && !submission.participationMode) {
    issues.push({ path: "participationMode", code: "required" });
  }

  if (submission.trackKey && !config.tracks.some((t) => t.key === submission.trackKey)) {
    issues.push({ path: "trackKey", code: "unknown_track" });
  }
  const topics = new Set(config.topics.map((t) => t.key));
  submission.topicKeys.forEach((k, i) => {
    if (!topics.has(k)) issues.push({ path: `topicKeys.${i}`, code: "unknown_topic" });
  });

  const words = countWords(submission.abstract, submission.language);
  const minWords = type.abstract.minWords;
  if (minWords === undefined) {
    // No minimum length: the abstract only has to be there. Without it, it is missing, not short.
    if (words === 0) issues.push({ path: "abstract", code: "required" });
  } else if (words < minWords) {
    issues.push({
      path: "abstract",
      code: "too_few_words",
      params: { count: words, min: minWords },
    });
  }
  if (words > type.abstract.maxWords) {
    issues.push({
      path: "abstract",
      code: "too_many_words",
      params: { count: words, max: type.abstract.maxWords },
    });
  }

  const filesOf = new Map<string, StoredFile[]>();
  for (const file of submission.files ?? []) {
    filesOf.set(file.fieldKey, [...(filesOf.get(file.fieldKey) ?? []), file]);
  }
  for (const f of type.fields) {
    const value = submission.fields[f.key];
    issues.push(
      ...(f.kind === "files"
        ? checkFiles(f, value, filesOf.get(f.key) ?? [])
        : checkField(f, value, submission.language)),
    );
  }
  // Keys the type does not define are refused, not ignored: they are owner-written text. So
  // are files under a key that is no files field of the type: nobody could see or remove them.
  const defined = new Set(type.fields.map((f) => f.key));
  const takesFiles = new Set(type.fields.filter((f) => f.kind === "files").map((f) => f.key));
  const stray = new Set([
    ...Object.keys(submission.fields).filter((key) => !defined.has(key)),
    ...[...filesOf.keys()].filter((key) => !takesFiles.has(key)),
  ]);
  for (const key of [...stray].sort()) {
    issues.push({ path: `fields.${key}`, code: "unknown_field" });
  }

  const team = contributions.filter((c) => c.status !== "declined");
  const size = teamSizeIssue(type, team.length);
  if (size) issues.push(size);
  // One lead, where the format has that role. A format whose own roles leave it out (a panel
  // of an organizer and panelists) needs none; a lead such a proposal kept from before is held
  // to the two rules below like any other.
  const leads = team.filter((c) => c.role === "lead");
  if (leads.length === 0 && offersRole(type, "lead")) {
    issues.push({ path: "contributions", code: "no_lead" });
  }
  if (leads.length > 1) issues.push({ path: "contributions", code: "multiple_leads" });
  if (leads.some((c) => c.status === "invited")) {
    issues.push({ path: "contributions", code: "lead_unconfirmed" });
  }
  if (team.some((c) => c.hasName === false)) {
    issues.push({ path: "contributions", code: "contributor_name_missing" });
  }
  return issues;
}

/**
 * What keeps a proposal from being submitted for the number of people on it (everyone who has
 * not declined): fewer than its format needs, or more than it takes. One definition, for the
 * submit check above and for the proposal's page, which says it before anyone presses "Submit"
 * (spec 05, §1.2).
 */
export function teamSizeIssue(
  type: Pick<SubmissionType, "team">,
  count: number,
): SubmissionIssue | null {
  const { min, max } = type.team;
  if (count >= min && count <= max) return null;
  return { path: "contributions", code: "team_size", params: { count, min, max } };
}

/**
 * Size ceilings that hold even for drafts (which skip word limits): they bound storage.
 * The abstract may be at most LIMITS.abstractCharsPerWord characters per allowed word.
 */
export function sizeIssues(
  config: ConferenceConfig,
  submission: Pick<Submission, "typeKey" | "title" | "abstract">,
): SubmissionIssue[] {
  const issues: SubmissionIssue[] = [];
  if (submission.title.length > LIMITS.title) {
    issues.push({ path: "title", code: "too_long", params: { max: LIMITS.title } });
  }
  const type = findType(config, submission.typeKey);
  const maxChars = Math.min(
    LIMITS.abstractCeiling,
    (type?.abstract.maxWords ?? 0) * LIMITS.abstractCharsPerWord || LIMITS.abstractCeiling,
  );
  if (submission.abstract.length > maxChars) {
    issues.push({ path: "abstract", code: "too_long", params: { max: maxChars } });
  }
  return issues;
}
