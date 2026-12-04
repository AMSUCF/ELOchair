import { LIMITS } from "@elochair/schema/pure";
import type { Issue } from "./api";

/**
 * The catalog key of the message for a rule issue (codes come from packages/schema validation).
 * A number field's range may have one end only, and the validator then sends only that end:
 * each shape has its own sentence, so that none shows an unfilled "{max}". The three issues
 * about a proposal's lead have a second sentence each, for a format that names the role itself.
 */
export function issueMessageKey(issue: Pick<Issue, "code" | "params">): string {
  if (issue.code === "out_of_range") {
    const hasMin = issue.params?.min !== undefined;
    const hasMax = issue.params?.max !== undefined;
    if (hasMin && !hasMax) return "issue_out_of_range_min";
    if (hasMax && !hasMin) return "issue_out_of_range_max";
  }
  // An issue about the lead that names the format's own word for that role (roles.ts) has a
  // sentence with the name in it; without one, the catalog's own sentence says "lead author".
  const aboutLead = ["no_lead", "multiple_leads", "lead_unconfirmed"].includes(issue.code);
  if (aboutLead && issue.params?.role !== undefined) return `issue_${issue.code}_as`;
  // An answer of the wrong kind, told which kind its question takes (withFieldKinds): a link
  // that is not one has the sentence a person's card has for its link, and a number that is
  // not one is asked for a number.
  if (
    issue.code === "wrong_kind" &&
    (issue.params?.kind === "url" || issue.params?.kind === "number")
  )
    return `issue_wrong_kind_${issue.params.kind}`;
  return `issue_${issue.code}`;
}

/**
 * Issues about an answer of the wrong kind, told the kind of the question they are about, so
 * that their sentence can say what the question takes ("Enter one whole web address…" for a
 * link). The validator sends one code for every kind; the format's form knows the kinds.
 */
export function withFieldKinds<T extends Pick<Issue, "path" | "code" | "params">>(
  issues: T[],
  fields: readonly { key: string; kind: string }[] | undefined,
): T[] {
  return issues.map((i) => {
    const [list, key] = i.path.split(".");
    const kind = fields?.find((f) => f.key === key)?.kind;
    return i.code === "wrong_kind" && list === "fields" && kind
      ? { ...i, params: { ...i.params, kind } }
      : i;
  });
}

/**
 * A question's label as it stands before a colon in a list of problems: without the marks
 * that end or open a question ("How do you plan to take part?", "¿Cómo piensas participar?").
 */
export const beforeColon = (label: string) =>
  label
    .trim()
    .replace(/^[\u00BF\u00A1]\s*/, "")
    .replace(/[\s?:.]+$/, "");

/** The questions every format's form has, by the path an issue names them with. */
const BASE_QUESTIONS = {
  title: "editTitleLabel",
  language: "editLanguage",
  participationMode: "startMode",
  trackKey: "editTrack",
  topicKeys: "editTopics",
  typeKey: "manageType",
  ownRole: "startOwnRole",
} as const;

/**
 * The catalog key of the label of a base question an issue is about (the title, the language
 * of the abstract, how the person plans to take part, the track, the topics), so that a list
 * of problems names it as it names a question of the format's own ("How do you plan to take
 * part: This is required."). Nothing for an issue whose sentence names its question already
 * ("A title is required."), nor for the abstract, whose label is the format's own
 * (`type.abstract.label`), nor for the people, whose sentences say what is meant.
 */
export function baseQuestionKey(
  issue: Pick<Issue, "path" | "code">,
): (typeof BASE_QUESTIONS)[keyof typeof BASE_QUESTIONS] | undefined {
  if (issue.code === "empty_title") return undefined;
  return Object.hasOwn(BASE_QUESTIONS, issue.path)
    ? BASE_QUESTIONS[issue.path as keyof typeof BASE_QUESTIONS]
    : undefined;
}

/** An ORCID iD as it is written: four groups of four, the last character a digit or an X. */
const ORCID = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;

/**
 * What keeps a profile from being saved, as far as the page can tell before it asks: no name,
 * and an ORCID iD that has not the form of one. Each has a sentence of its own, where the
 * server's refusal says only which value it was.
 */
export function profileProblems(form: { displayName: string; orcid: string }): Issue[] {
  const problems: Issue[] = [];
  if (!form.displayName.trim())
    problems.push({ path: "displayName", code: "profile_name_required" });
  if (form.orcid.trim() && !ORCID.test(form.orcid.trim())) {
    problems.push({ path: "orcid", code: "profile_orcid" });
  }
  return problems;
}

/** The limits a sentence about a profile's value names. */
const PROFILE_REFUSALS: Record<string, { code: string; max?: number }> = {
  displayName: { code: "profile_name_invalid", max: LIMITS.name },
  affiliation: { code: "profile_affiliation_invalid", max: LIMITS.affiliation },
  pronouns: { code: "profile_pronouns_invalid", max: LIMITS.pronouns },
  orcid: { code: "profile_orcid" },
  country: { code: "choose_country" },
  languages: { code: "choose_language" },
  bios: { code: "profile_bio_invalid", max: LIMITS.bio },
};

/**
 * The server's refusal of a profile, value by value, as issues the page has sentences for.
 * The server names each value it refused, once for every rule the value broke, and says no
 * more that the page can use: so one issue for each value, with the sentence that says what
 * that value takes. A value the page does not know keeps the general sentence.
 */
export function profileRefusals(refused: readonly { path: string }[]): Issue[] {
  const out: Issue[] = [];
  for (const { path } of refused) {
    if (out.some((i) => i.path === path)) continue;
    const known = PROFILE_REFUSALS[path.split(".")[0] ?? ""];
    out.push(
      known
        ? { path, code: known.code, ...(known.max ? { params: { max: known.max } } : {}) }
        : { path, code: "generic" },
    );
  }
  return out;
}

/**
 * The question an issue is about, where it is about a question of the format's own form (a
 * path "fields.<key>"): that question's label, as the configuration gives it. A list of what
 * keeps a proposal from being submitted says it before the issue's sentence ("The space the
 * work needs: This is required."), because two questions that both lack an answer are
 * otherwise two lines of the same words. Nothing for any other issue (the title, the
 * abstract, the people, the way of taking part), which reads as it did, and nothing for a key
 * the format has no question under.
 */
export function questionLabel(
  path: string,
  fields: readonly { key: string; label: Record<string, string> }[] | undefined,
  /**
   * The label the format gives its abstract ("Rationale of the panel"): an issue about the
   * abstract is named by it, as the form shows it for that format.
   */
  abstract?: Record<string, string>,
): Record<string, string> | undefined {
  if (path === "abstract") return abstract;
  const [list, key] = path.split(".");
  if (list !== "fields" || !key) return undefined;
  return fields?.find((f) => f.key === key)?.label;
}
