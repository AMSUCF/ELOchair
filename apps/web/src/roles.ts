import type { ConferenceConfig, ContributionRole, SubmissionType } from "@elochair/schema";
import { localize, roleLabel, rolesOffered, teamSizeIssue } from "@elochair/schema/pure";
import type { Issue } from "./api";
import type { MessageKey } from "./i18n";
import { roleKey } from "./labels";

/*
 * The people of a proposal as a page says them (spec 05, §1.1 and §1.2): a role under the
 * format's own name, and how many people a format takes.
 */

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
type Format = Pick<SubmissionType, "roles"> | undefined;

/**
 * A role as a person reads it: the format's own name for it where the format has one, in the
 * reader's language or else the conference's main one (as the format's name is shown), and the
 * catalog's name otherwise. That is also what a role is called that a proposal kept from before
 * and its format does not offer.
 */
export function roleName(
  t: T,
  lang: string,
  fallback: string,
  type: Format,
  role: ContributionRole,
): string {
  const own = roleLabel(type, role);
  return own ? localize(own, lang, fallback) : t(roleKey(role));
}

/**
 * Which roles count toward the conference's limit per person, where it has one. A format that
 * names its own roles is told which of those count, by their names, or that a proposal in it
 * does not count at all; a format without names of its own gets the sentence it always had.
 */
export function capSentence(
  t: T,
  lang: string,
  config: Pick<ConferenceConfig, "rules" | "defaultLanguage">,
  type: Pick<SubmissionType, "roles" | "countsTowardPresenterCap"> | undefined,
): string | null {
  const cap = config.rules.presenterCap;
  if (!cap) return null;
  if (!type?.roles) return t("startCounts", { max: cap.max });
  const counted = type.countsTowardPresenterCap
    ? rolesOffered(type).filter((r) => cap.countedRoles.includes(r))
    : [];
  if (counted.length === 0) return t("capFormatNot", { max: cap.max });
  const roles = counted.map((r) => roleName(t, lang, config.defaultLanguage, type, r)).join(", ");
  return t("capRolesNamed", { max: cap.max, roles });
}

/**
 * The sentence on the start form that says a format takes more than one person, and where the
 * others are added. Nothing for a format for one person: there is nobody to add.
 */
export function startPeopleSentence(t: T, type: Pick<SubmissionType, "team">): string | null {
  const { min, max } = type.team;
  if (max <= 1) return null;
  if (min === max) return t("startPeopleExactly", { max });
  if (min <= 1) return t("startPeopleUpTo", { max });
  return t("startPeopleRange", { min, max });
}

/**
 * How many people are on a proposal of how many its format needs or takes, in words, and
 * whether that keeps it from being submitted. `short` is the submit check's own finding
 * (teamSizeIssue): the page says it before anyone presses "Submit", in the same numbers.
 */
export function peopleStanding(
  t: T,
  type: Pick<SubmissionType, "team">,
  count: number,
  /** The proposal was sent in already (someone left it since): there is nothing to submit. */
  submitted = false,
): { text: string; blocks: boolean; canAdd: boolean } {
  const { min, max } = type.team;
  const issue = teamSizeIssue(type, count);
  const canAdd = count < max;
  if (issue && count < min) {
    return {
      text: t(submitted ? "peopleNeedsMoreSubmitted" : "peopleNeedsMore", {
        count,
        min,
        missing: min - count,
      }),
      blocks: true,
      canAdd,
    };
  }
  // More than the format takes (its limit was lowered since): the submit check's sentence.
  if (issue) return { text: t("issue_team_size", { count, min, max }), blocks: true, canAdd };
  if (max <= 1) return { text: t("peopleOnlyOne"), blocks: false, canAdd };
  if (count >= max) return { text: t("peopleFull", { max }), blocks: false, canAdd };
  return { text: t("peopleOfMax", { count, max }), blocks: false, canAdd };
}

const LEAD_CODES = new Set(["no_lead", "multiple_leads", "lead_unconfirmed"]);

/**
 * Issues about the lead, told the format's own name for that role, so that their sentences
 * name it ("Someone must have the role “Lead artist”."). A format without a name of its own for
 * the lead leaves them as they are, and the catalog's sentences are used.
 */
export function withLeadName(issues: Issue[], lang: string, fallback: string, type: Format) {
  const own = roleLabel(type, "lead");
  if (!own) return issues;
  const role = localize(own, lang, fallback);
  return issues.map((i) => (LEAD_CODES.has(i.code) ? { ...i, params: { ...i.params, role } } : i));
}

/**
 * The person on a proposal whose address this is, if the page lists one: the owner, someone
 * who has confirmed, or someone invited (by the address the owner typed for them). Addresses
 * are compared as the server compares them, without capitals and outer spaces.
 */
export function onProposal<P extends { email: string | null }>(
  people: readonly P[],
  address: string,
): P | undefined {
  const asked = address.trim().toLowerCase();
  if (!asked) return undefined;
  return people.find((p) => (p.email ?? "").trim().toLowerCase() === asked);
}
