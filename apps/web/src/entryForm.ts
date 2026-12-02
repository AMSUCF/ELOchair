import type { ConferenceConfig } from "@elochair/schema";
import {
  bioOverLimit,
  countWords,
  type EntryLinkProblem,
  entryLinkProblem,
  LIMITS,
} from "@elochair/schema/pure";
import type { Contributor, EntryValues, Issue } from "./api";
import { cleanName } from "./forms";
import type { UnsavedValues } from "./unsaved";

/*
 * The form of a person's entry on a proposal (spec 05, §1.4): the name as it should appear, an
 * affiliation, a bio and a link. What the form holds, what a save sends, what the page can say
 * is wrong before anything is sent, and what the browser keeps of text that is not saved yet
 * (unsaved.ts). No React here: the rules are tested as they are.
 */

/** The four fields as the form holds them: text, empty where there is nothing. */
export type EntryForm = { name: string; affiliation: string; bio: string; link: string };
export const ENTRY_FIELDS = ["name", "affiliation", "bio", "link"] as const;
export type EntryField = (typeof ENTRY_FIELDS)[number];

type Entry = Pick<Contributor, "displayName" | "affiliation" | "bio" | "link">;

/** The form as the saved entry has it. */
export const entryFormOf = (entry: Entry): EntryForm => ({
  name: entry.displayName ?? "",
  affiliation: entry.affiliation ?? "",
  bio: entry.bio ?? "",
  link: entry.link ?? "",
});

/**
 * What a save sends for a form. A name and an affiliation lose what nobody can see (pasted
 * direction marks and the like: cleanName) and the spaces around them; a bio and a link lose
 * the spaces around them; what is empty then is sent as nothing.
 */
export function entryValuesOf(form: EntryForm): EntryValues {
  const orNothing = (value: string) => (value === "" ? null : value);
  return {
    name: cleanName(form.name),
    affiliation: orNothing(cleanName(form.affiliation)),
    bio: orNothing(form.bio.trim()),
    link: orNothing(form.link.trim()),
  };
}

/** Whether a save of `form` would change the saved entry: only then is there anything to save. */
export function entryChanged(saved: EntryForm, form: EntryForm): boolean {
  const [a, b] = [entryValuesOf(saved), entryValuesOf(form)];
  return ENTRY_FIELDS.some((field) => a[field] !== b[field]);
}

/**
 * What keeps a form from being saved, by field, as the page can tell before it sends anything.
 * The server decides: these are its own rules (the name is never empty; the link is one https
 * address, entryLinkProblem; a bio that is written is within the conference's limit in words,
 * bioOverLimit, and a bio that was over it already and is not changed keeps nothing from being
 * saved).
 */
export type EntryProblem =
  | { field: "name"; code: "required" }
  | { field: "link"; code: EntryLinkProblem }
  | { field: "bio"; code: "too_many_words"; count: number; max: number };

export function entryProblems(
  saved: EntryForm,
  form: EntryForm,
  config: Pick<ConferenceConfig, "rules">,
  language: string,
): EntryProblem[] {
  const out: EntryProblem[] = [];
  const [before, values] = [entryValuesOf(saved), entryValuesOf(form)];
  if (values.name === "") out.push({ field: "name", code: "required" });
  const over = values.bio !== before.bio ? bioOverLimit(config, language, values.bio) : null;
  if (over) out.push({ field: "bio", code: "too_many_words", ...over });
  const link = values.link === null ? null : entryLinkProblem(values.link);
  if (link) out.push({ field: "link", code: link });
  return out;
}

/**
 * What the server refused of a save, by field. It answers with the path of each value it did
 * not take: with a code where a rule of the conference refused it (the bio's length), without
 * one where the value is not of the kind the field takes.
 */
export type EntryRefusal = { field: EntryField; issue: Issue };

export function entryRefusals(issues: Issue[]): EntryRefusal[] {
  return issues.flatMap((issue) => {
    const field = ENTRY_FIELDS.find((f) => f === issue.path);
    return field ? [{ field, issue }] : [];
  });
}

/** How long a bio is, in words, counted as the server counts them. */
export const bioWords = (bio: string, language: string): number => countWords(bio.trim(), language);

/*
 * Unsaved text. What someone typed into an entry's form and has not saved is kept in this
 * browser under their own id (unsaved.ts), by the proposal and the person the entry is about,
 * so that a reload or a phone that closes the tab does not lose a bio. Only what they typed is
 * kept: the fields that differ from the saved entry, never the saved entry itself, which is
 * about someone else as often as not.
 */

/** Where the browser keeps it. */
export const entryScope = (submissionId: string, personId: string) =>
  `entry:${submissionId}:${personId}`;

/**
 * Which save of the entry the unsaved text was typed on: the time it was last saved, or 0 for
 * one nobody has saved. Text that comes back onto an entry someone has saved since is put back
 * all the same, and the page says so: the last save stands, and whoever typed decides.
 */
export const entryVersion = (entry: Pick<Contributor, "savedAt">): number => {
  const at = entry.savedAt ? Date.parse(entry.savedAt) : 0;
  return Number.isFinite(at) ? at : 0;
};

/** The fields that differ from the saved entry, as they were typed. None: nothing is unsaved. */
export function unsavedOfEntry(saved: EntryForm, form: EntryForm): UnsavedValues {
  const out: UnsavedValues = {};
  for (const field of ENTRY_FIELDS) if (saved[field] !== form[field]) out[field] = form[field];
  return out;
}

/**
 * The saved entry with unsaved text from the browser put back: text for one of the four
 * fields, no longer than the field takes. Anything else that was stored is left out.
 */
export function withUnsavedEntry(saved: EntryForm, values: UnsavedValues): EntryForm {
  const most: Record<EntryField, number> = {
    name: LIMITS.name,
    affiliation: LIMITS.affiliation,
    bio: LIMITS.bio,
    link: LIMITS.link,
  };
  const out = { ...saved };
  for (const field of ENTRY_FIELDS) {
    const value = values[field];
    if (typeof value === "string" && value.length <= most[field]) out[field] = value;
  }
  return out;
}
