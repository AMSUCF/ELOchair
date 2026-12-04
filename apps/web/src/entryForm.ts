import type { ConferenceConfig } from "@elochair/schema";
import {
  bioOverLimit,
  countWords,
  type EntryLinkProblem,
  entryLinkProblem,
  entryRevision,
  LIMITS,
} from "@elochair/schema/pure";
import type { Contributor, EntryValues, Issue } from "./api";
import { cleanName } from "./forms";
import { type Store, type UnsavedValues, unsavedScopes } from "./unsaved";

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

/**
 * The first lines of a bio, for a card: about three lines on a phone (a line of a card holds
 * some 35 characters at 360 pixels). Null where the bio is short enough to be shown whole,
 * which is then what a card does, with nothing to press. A bio that is only a little longer
 * than its first lines is shown whole too: the button takes the room of a line and a half,
 * and nobody presses one for a few more words.
 *
 * The preview is the text the card shows, to everyone alike: what is left out is not on the
 * page at all until "Show all" is pressed, for a screen reader as for the eye.
 */
export const BIO_PREVIEW = { lines: 3, characters: 100, whole: 150 } as const;

export function bioPreview(bio: string): string | null {
  const text = bio.trim();
  const lines = text.split(/\r?\n/);
  if (lines.length <= BIO_PREVIEW.lines && text.length <= BIO_PREVIEW.whole) return null;
  const first = lines.slice(0, BIO_PREVIEW.lines).join("\n").trimEnd();
  if (first.length <= BIO_PREVIEW.characters) return `${first}…`;
  // Cut between whole characters (an emoji or an accented letter is never halved), and then
  // back to the end of the last whole word, where there is one not too far back.
  let cut = "";
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(
    first,
  )) {
    if (cut.length + segment.length > BIO_PREVIEW.characters) break;
    cut += segment;
  }
  // (Words are counted by Intl.Segmenter as well: countWords. The app needs it already.)
  const midWord = cut.length < first.length && !/\s/.test(first.charAt(cut.length));
  const space = midWord ? cut.search(/\s\S*$/) : -1;
  if (space > BIO_PREVIEW.characters / 2) cut = cut.slice(0, space);
  return `${cut.trimEnd()}…`;
}

/*
 * Unsaved text. What someone typed into an entry's form and has not saved is kept in this
 * browser under their own id (unsaved.ts), by the proposal and the person the entry is about,
 * so that a reload or a phone that closes the tab does not lose a bio. Only what they typed is
 * kept: the fields they changed, never the saved entry itself, which is about someone else as
 * often as not.
 *
 * THE RULE (spec 05, §1.4): text that was typed and not saved never replaces a newer save
 * without the person choosing so, however often the page is loaded, in whichever tab.
 * - What is typed remembers which saved entry it was typed on (`base`: entryRevision of it).
 *   Nothing but the person changes that: not loading the page, not the proposal being loaded
 *   again, not another tab.
 * - While the entry as it is saved now is another one, the card says so every time, shows
 *   what is saved now beside what was typed, and offers two choices (entryConflict). "Use what
 *   is saved" drops what was typed. "Keep what I typed" is the one thing that moves the base
 *   to the entry as it is saved now, and only then can "Save" send the text.
 * - The server holds the same line: a save names its base, and is refused where the entry is
 *   another by then (409 `entry_stale`).
 * - A field nobody touched follows what is saved: only what was typed can replace anything.
 */

/** Where the browser keeps it. */
export const entryScope = (submissionId: string, personId: string) =>
  `entry:${submissionId}:${personId}`;
/** Everything kept about the cards of one proposal is under this. */
export const entryScopes = (submissionId: string) => `entry:${submissionId}:`;
/** The person a kept scope is about, or null for a scope that is not a card's of the proposal. */
export function entryScopePerson(submissionId: string, scope: string): string | null {
  const prefix = entryScopes(submissionId);
  return scope.startsWith(prefix) ? scope.slice(prefix.length) : null;
}

/**
 * Whose cards on a proposal hold text that `viewerId` typed and did not save, in this browser.
 */
export function keptEntryPeople(
  store: Store | null,
  viewerId: string,
  submissionId: string,
): string[] {
  return unsavedScopes(store, viewerId, entryScopes(submissionId)).flatMap((scope) => {
    const personId = entryScopePerson(submissionId, scope);
    return personId ? [personId] : [];
  });
}

/**
 * Whose kept text is to be ended, of those it is `kept` for: everyone's but the people whose
 * card is the viewer's to change now. Kept text goes when its card goes (spec 05, §1.4):
 * - the person was removed from the proposal, declined or left: they are not on it now;
 * - the proposal was deleted, or is no longer shown to the viewer: nobody is theirs to change;
 * - it was withdrawn or decided, or the call closed: nobody is;
 * - the viewer is no longer the one who may change that card: it is not among `mayChange`.
 */
export function entryTextsToEnd(kept: readonly string[], mayChange: readonly string[]): string[] {
  const stay = new Set(mayChange);
  return [...new Set(kept)].filter((personId) => !stay.has(personId));
}

/** The fields someone typed into, as typed. A field that is not here follows what is saved. */
export type Typed = Partial<Record<EntryField, string>>;

/**
 * What is typed into an entry's form and not saved, and which saved entry it was typed on.
 * `base` is null while nothing is typed.
 */
export type EntryDraft = { typed: Typed; base: number | null };
export const NOTHING_TYPED: EntryDraft = { typed: {}, base: null };
/** The base of text whose base is not known (a buffer that did not say): no entry has it. */
const UNKNOWN_BASE = -1;

/** Which saved entry a form of it stands for (entryRevision, as the server works it out). */
export const revisionOf = (saved: EntryForm): number => entryRevision(saved);

/** The form as it stands: what is saved, with what was typed on top of it. */
export const formWith = (saved: EntryForm, typed: Typed): EntryForm => ({ ...saved, ...typed });

/** The typed fields that say something else than what is saved now. */
function differing(saved: EntryForm, typed: Typed): Typed {
  const out: Typed = {};
  for (const field of ENTRY_FIELDS) {
    const value = typed[field];
    if (value !== undefined && value !== saved[field]) out[field] = value;
  }
  return out;
}

/**
 * A field is typed into. Typed back to what is saved, it is no longer something typed. The
 * first thing typed is typed on the entry as it is saved at that moment; what is typed after
 * that leaves the base where it is.
 */
export function afterTyping(
  draft: EntryDraft,
  saved: EntryForm,
  field: EntryField,
  value: string,
): EntryDraft {
  const typed = differing(saved, { ...draft.typed, [field]: value });
  if (Object.keys(typed).length === 0) return NOTHING_TYPED;
  return { typed, base: draft.base ?? revisionOf(saved) };
}

/**
 * Whether the entry as it is saved now is another than the one the text was typed on: then
 * nothing is saved until the person has chosen. Text that says what is saved now is no text
 * to choose about.
 */
export function entryConflict(draft: EntryDraft, saved: EntryForm): boolean {
  if (draft.base === null || draft.base === revisionOf(saved)) return false;
  return Object.keys(differing(saved, draft.typed)).length > 0;
}

/** "Keep what I typed": from here on it is typed on the entry as it is saved now. */
export function keepingTyped(draft: EntryDraft, saved: EntryForm): EntryDraft {
  const typed = differing(saved, draft.typed);
  return Object.keys(typed).length === 0 ? NOTHING_TYPED : { typed, base: revisionOf(saved) };
}

/**
 * What the browser keeps of a draft: the typed fields that differ from what is saved now, and
 * the base they were typed on, exactly as it is. Writing this never makes old text look as if
 * it had been typed on a newer entry.
 */
export function keptOf(
  draft: EntryDraft,
  saved: EntryForm,
): { values: UnsavedValues; version: number } {
  return { values: differing(saved, draft.typed), version: draft.base ?? revisionOf(saved) };
}

/**
 * What an earlier visit left in the browser, as a draft on the entry as it is saved now: text
 * for the four fields, no longer than each takes, and the base it was kept with. Null where
 * nothing of it differs from what is saved. Anything else that was stored is left out.
 */
export function draftFrom(
  found: { version: number | null; values: UnsavedValues } | null,
  saved: EntryForm,
): EntryDraft | null {
  if (!found) return null;
  const most: Record<EntryField, number> = {
    name: LIMITS.name,
    affiliation: LIMITS.affiliation,
    bio: LIMITS.bio,
    link: LIMITS.link,
  };
  const stored: Typed = {};
  for (const field of ENTRY_FIELDS) {
    const value = found.values[field];
    if (typeof value === "string" && value.length <= most[field]) stored[field] = value;
  }
  const typed = differing(saved, stored);
  if (Object.keys(typed).length === 0) return null;
  const base =
    typeof found.version === "number" && Number.isSafeInteger(found.version) && found.version >= 0
      ? found.version
      : UNKNOWN_BASE;
  return { typed, base };
}

/**
 * A save went through. What was sent is what is saved now; whatever was typed while it was on
 * its way is still typed, on the entry as it has just been saved.
 */
export function afterSaving(latest: EntryForm, sent: EntryForm, savedNow: EntryForm): EntryDraft {
  const since: Typed = {};
  for (const field of ENTRY_FIELDS) if (latest[field] !== sent[field]) since[field] = latest[field];
  const typed = differing(savedNow, since);
  return Object.keys(typed).length === 0 ? NOTHING_TYPED : { typed, base: revisionOf(savedNow) };
}

/** The parts of a card that an account can fill: a link is the proposal's own, never the account's. */
export const ACCOUNT_PARTS = ["name", "affiliation", "bio"] as const;
type AccountPart = (typeof ACCOUNT_PARTS)[number];

/**
 * "Use what my account says" (the user tests of 2026-12-04, problem 4): what a person's own
 * account gives the empty parts of their own card on a proposal. A card begins as the account
 * was on the day the proposal was started, or as the owner typed it when inviting; a name, an
 * affiliation or a bio written on the account afterwards reaches no card by itself.
 * - Only what the card lacks: a part that says anything is left as it is, and never replaced.
 * - The bio is the account's bio in the proposal's language, or else in the conference's main
 *   language, or else the first there is by the language's code: where a card starts, in the
 *   server's own order (giveEntries).
 * - What comes back is text for the form, as if it were typed: nothing is saved until the
 *   person has read it and pressed "Save", and the save is held to every rule a save is.
 * `fills` is empty where the account has nothing for what the card lacks. `empty` says whether
 * the card lacks anything at all: only then is the button offered.
 */
export function fromAccount(
  account: { displayName: string | null; affiliation: string | null; bios: Record<string, string> },
  saved: EntryForm,
  proposal: { language: string; defaultLanguage: string },
): { fills: Partial<Record<AccountPart, string>>; empty: AccountPart[] } {
  const bios = Object.entries(account.bios ?? {})
    .map(([code, text]) => [code, text.trim()] as const)
    .filter(([, text]) => text !== "")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const bioIn = (code: string) => bios.find(([c]) => c === code)?.[1];
  const says: Record<AccountPart, string> = {
    name: cleanName(account.displayName ?? ""),
    affiliation: cleanName(account.affiliation ?? ""),
    bio: bioIn(proposal.language) ?? bioIn(proposal.defaultLanguage) ?? bios[0]?.[1] ?? "",
  };
  const empty = ACCOUNT_PARTS.filter((part) => saved[part].trim() === "");
  const fills: Partial<Record<AccountPart, string>> = {};
  for (const part of empty) if (says[part] !== "") fills[part] = says[part];
  return { fills, empty };
}
