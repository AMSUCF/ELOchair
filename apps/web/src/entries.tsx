import type { ConferenceConfig } from "@elochair/schema";
import { bioOverLimit, entryLinkProblem, LIMITS } from "@elochair/schema/pure";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type ApiResult, api, type Contributor, type Me, type MySubmission } from "./api";
import {
  ACCOUNT_PARTS,
  afterSaving,
  afterTyping,
  bioPreview,
  bioWords,
  draftFrom,
  ENTRY_FIELDS,
  type EntryDraft,
  type EntryField,
  type EntryForm,
  entryChanged,
  entryConflict,
  entryFormOf,
  entryProblems,
  entryRefusals,
  entryScope,
  entryScopePerson,
  entryTextsToEnd,
  entryValuesOf,
  formWith,
  fromAccount,
  keepingTyped,
  keptEntryPeople,
  keptOf,
  NOTHING_TYPED,
  revisionOf,
} from "./entryForm";
import { formatDateTime } from "./format";
import { RestoredNotice, useIssueText } from "./forms";
import { useT } from "./i18n";
import { browserStore, clearUnsaved } from "./unsaved";
import { useUnsaved } from "./useUnsaved";

/*
 * What a proposal holds about each of its people (spec 05, §1.4), on a page: the bio and the
 * link under a person's name, and the form its owner (or the person themself) changes them
 * with, in the person's own card. The name and the affiliation are part of the entry too; each
 * page shows those in its own heading for the person.
 *
 * These show what arrives and decide nothing: who is given an entry, and who may save one, is
 * packages/policy's to say, and the server's to hold to.
 */

type Shown = Pick<Contributor, "personId" | "displayName" | "email">;

/** How many words a bio has, against the conference's limit where it has one. */
function wordsLine(
  t: ReturnType<typeof useT>["t"],
  count: number,
  max: number | undefined,
): { text: string; over: boolean } {
  if (!max) return { text: t("entryWords", { count }), over: false };
  return count > max
    ? { text: t("editWordsOver", { count, max }), over: true }
    : { text: t("entryWordsOfMax", { count, max }), over: false };
}

/**
 * A bio on a card. One that is short is there whole. A longer one shows its first lines
 * (bioPreview) and one button, "Show all", which puts the whole bio in their place and
 * becomes "Show less".
 * - What is left out is not on the page until the button is pressed: the eye and a screen
 *   reader are shown the same text, and the button says which of the two it is
 *   (`aria-expanded`), about the paragraph it controls.
 * - It is the same button before and after, so the focus stays on it.
 */
function Bio({ id, bio, who }: { id: string; bio: string; who: string }) {
  const { t } = useT();
  const [all, setAll] = useState(false);
  const preview = useMemo(() => bioPreview(bio), [bio]);
  if (preview === null) {
    return (
      <p className="entry-bio" id={id}>
        {bio}
      </p>
    );
  }
  const action = t(all ? "entryBioLess" : "entryBioAll");
  return (
    <>
      <p className="entry-bio" id={id}>
        {all ? bio : preview}
      </p>
      <p className="entry-more">
        <button
          type="button"
          className="secondary"
          aria-expanded={all}
          aria-controls={id}
          aria-label={t("editActionFor", { action, name: who })}
          onClick={() => setAll(!all)}
        >
          {action}
        </button>
      </p>
    </>
  );
}

/**
 * A person's bio and link as they are saved, to read. `counted` adds the bio's length in
 * words against the conference's limit and who last saved the entry, on one quiet line: they
 * are for the proposal's people and its chairs. `asked` says "No bio yet." where there is
 * none. The link is two lines at most, however long the address: all of it is the link, and
 * what does not fit is cut at its end, where a host never is.
 */
export function EntryText({
  id,
  who,
  bio,
  link,
  language,
  counted,
  asked = false,
}: {
  /** An id of the page's own for this entry: the bio's paragraph is named by it. */
  id: string;
  /** What the page calls the person, for the label of "Show all". */
  who: string;
  bio: string | null | undefined;
  link: string | null | undefined;
  /** The proposal's language: words are counted in it, as the server counts them. */
  language: string;
  counted?: {
    config: Pick<ConferenceConfig, "rules" | "timezone">;
    savedBy: string | null;
    savedAt: string | null;
    /** The people on the proposal, to name whoever saved it; and who is looking. */
    people: readonly Shown[];
    viewerId: string | null;
  };
  asked?: boolean;
}) {
  const { lang, t } = useT();
  const words = bio
    ? wordsLine(t, bioWords(bio, language), counted?.config.rules.bio?.maxWords)
    : null;
  // Only an address the proposal could have taken becomes a link: never another scheme.
  const href = link && entryLinkProblem(link) === null ? link : null;
  const saver = counted?.people.find((p) => p.personId === counted.savedBy);
  const when = counted?.savedAt
    ? formatDateTime(counted.savedAt, lang, counted.config.timezone)
    : "";
  const savedLine = !counted?.savedAt
    ? null
    : counted.savedBy !== null && counted.savedBy === counted.viewerId
      ? t("entrySavedByYou", { when })
      : saver
        ? t("entrySavedBy", { name: saver.displayName ?? saver.email ?? "—", when })
        : t("entrySavedAt", { when });
  return (
    <>
      {bio ? (
        <Bio id={`${id}-bio`} bio={bio} who={who} />
      ) : (
        asked && <p className="meta entry-none">{t("entryNoBio")}</p>
      )}
      {link &&
        (href ? (
          <p className="entry-link">
            <a className="entry-address" href={href} target="_blank" rel="noreferrer">
              <span>{link}</span>
            </a>
          </p>
        ) : (
          <p className="entry-link entry-address">
            <span>{link}</span>
          </p>
        ))}
      {counted && (words || savedLine) && (
        <p className="meta entry-facts">
          {words && <span className={`word-count${words.over ? " over" : ""}`}>{words.text}</span>}
          {words && savedLine && <span aria-hidden="true"> · </span>}
          {savedLine && <span className="entry-saved">{savedLine}</span>}
        </p>
      )}
    </>
  );
}

/*
 * Kept text and the cards it belongs to. What someone typed into a card and did not save is
 * kept in the browser (entryForm.ts) for as long as that card is theirs to change, and goes
 * when it is not: the person was removed, declined or left, the proposal was deleted,
 * withdrawn or decided, the call closed, or the right to change that card ended. A page says
 * so with dropEntryText (one card, at the moment it goes) and sweepEntryTexts (whenever it
 * knows which cards the person looking may change now).
 *
 * A card that is on the page holds its buffer open (useUnsaved), and may have a write waiting
 * for a pause in the typing. Ending it is therefore the open form's own to do (`drop`: nothing
 * is written after it), and the form says here how: clearing the store beside it would let the
 * write that is waiting bring the text back.
 */
const openForms = new Map<string, () => void>();
const formKey = (viewerId: string, scope: string) => `${viewerId}|${scope}`;

/** Ends what `viewerId` typed and did not save about one person on one proposal. */
export function dropEntryText(viewerId: string | null, submissionId: string, personId: string) {
  if (!viewerId) return;
  const scope = entryScope(submissionId, personId);
  const drop = openForms.get(formKey(viewerId, scope));
  if (drop) drop();
  clearUnsaved(browserStore(), viewerId, scope);
}

/**
 * Ends what `viewerId` typed and did not save about anyone on a proposal but those whose card
 * they may change now (`mayChange`: nobody, once the proposal is not theirs to change at all).
 * entryTextsToEnd says whose; a form that is open may hold text that is not written yet, and
 * is asked as well.
 */
export function sweepEntryTexts(
  viewerId: string | null,
  submissionId: string,
  mayChange: readonly string[],
) {
  if (!viewerId) return;
  const open = [...openForms.keys()]
    .filter((key) => key.startsWith(`${viewerId}|`))
    .flatMap((key) => {
      const personId = entryScopePerson(submissionId, key.slice(viewerId.length + 1));
      return personId ? [personId] : [];
    });
  const kept = [...keptEntryPeople(browserStore(), viewerId, submissionId), ...open];
  for (const personId of entryTextsToEnd(kept, mayChange)) {
    dropEntryText(viewerId, submissionId, personId);
  }
}

/** Runs one request at a time for the page it is on; a repeat press while one is pending is ignored. */
type Exclusive = <T>(work: () => Promise<T>) => Promise<T | null>;

/**
 * A person's entry in their card on a proposal's page: the bio and the link to read, and for
 * whoever may change the entry, "Edit name, bio and link", which puts the form in their place.
 * - Opening the form moves the focus to its first field; "Cancel" and a save that went through
 *   put it back on the button the form was opened with.
 * - Nothing submits the form. Enter in one of its one-line fields saves nothing, and in the
 *   bio it starts a new line: the entry is saved by "Save" alone, pressed or with Enter while
 *   it has the focus.
 * - A save is said once, in the status line of the page (`announce`), which is a live region.
 * - What the server refuses is said under the field it refused, and that field takes the
 *   focus; so is what the page can tell is wrong before it sends anything.
 * - What was typed and not saved is kept in this browser (unsaved.ts) and put back, with a
 *   notice, when the page is opened again.
 * - Text typed while a save is on its way stays in the form, which then stays open.
 * - **What was typed never replaces a newer save unasked** (entryForm.ts has the rule). While
 *   the entry as it is saved now is another than the one the text was typed on, the card says
 *   so, shows what is saved now above the form, and has two buttons: "Use what is saved" and
 *   "Keep what I typed". Until one is pressed, "Save" sends nothing. It is so every time the
 *   page is loaded, and the server refuses such a save by itself.
 *
 * `actions` are the page's other controls for the person (their role, their place in the
 * list): they share a row with "Edit name, bio and link", and stay under the form.
 */
export function PersonEntry({
  submissionId,
  version,
  language,
  config,
  person,
  who,
  people,
  viewerId,
  canEdit,
  locked,
  run,
  onSaved,
  onStale,
  announce,
  actions,
}: {
  submissionId: string;
  /** The version of the proposal the page holds: a save names it. */
  version: number;
  language: string;
  config: ConferenceConfig;
  person: Contributor;
  /** What the page calls the person, for the labels of the controls. */
  who: string;
  people: readonly Contributor[];
  viewerId: string | null;
  /** Whether the person looking may change this entry now. The server decides; this offers. */
  canEdit: boolean;
  /** A request is pending, or the page's copy is out of date: "Save" does nothing meanwhile. */
  locked: boolean;
  run: Exclusive;
  onSaved: (s: MySubmission) => void;
  /** The proposal was changed elsewhere: the page loads it again. What was typed stays here. */
  onStale: () => void;
  announce: (text: string) => void;
  actions?: ReactNode;
}) {
  const { t } = useT();
  const issueText = useIssueText();
  const max = config.rules.bio?.maxWords;
  // The saved entry as a form holds it: the same object for as long as its four texts are
  // the same, whatever else of the proposal is loaded again.
  const { displayName, affiliation, bio, link } = person;
  const saved = useMemo(
    () => entryFormOf({ displayName, affiliation, bio, link }),
    [displayName, affiliation, bio, link],
  );
  const scope = entryScope(submissionId, person.personId);
  const { found, keep, drop } = useUnsaved(canEdit ? viewerId : null, scope);
  /** What an earlier visit left unsaved in this browser, on the entry as it is saved now. */
  const [restore] = useState(() => (canEdit ? draftFrom(found, saved) : null));
  const [editing, setEditing] = useState(restore !== null);
  /** What is typed and not saved, and which saved entry it was typed on (entryForm.ts). */
  const [draft, setDraft] = useState<EntryDraft>(restore ?? NOTHING_TYPED);
  /** The form came back from the browser, and has not been saved or given up since. */
  const [restored, setRestored] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<EntryField, string>>>({});
  /** A save was refused at these fields: the first of them takes the focus, once. */
  const [refused, setRefused] = useState<{ first: EntryField } | null>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const affiliationRef = useRef<HTMLInputElement>(null);
  const bioRef = useRef<HTMLTextAreaElement>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  const form = useMemo(() => formWith(saved, draft.typed), [saved, draft.typed]);
  /** The form and what is saved as they are now, for an answer that arrives later. */
  const latest = useRef({ form, saved });
  latest.current = { form, saved };
  const opened = useRef(false);
  const closed = useRef(false);
  const chose = useRef(false);
  /** The account is being asked for: a second press waits for the first. */
  const asking = useRef(false);
  // The entry as it is saved now is another than the one this was typed on: nothing is saved
  // until the person has chosen. Worked out from what is on the page, every time it is drawn.
  const conflict = editing && entryConflict(draft, saved);

  // Said after the first render, so that the notice is announced (RestoredNotice). So is the
  // notice that the entry was saved since: its region is on the page before it says anything.
  // "Save" does not wait for that: it sends nothing from the first moment (`conflict`).
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    setDrawn(true);
    if (restore) setRestored(true);
  }, [restore]);

  // What is typed and not saved is kept in this browser, with the base it was typed on as
  // it is: a page that is only loaded changes nothing of it. A closed form keeps nothing.
  useEffect(() => {
    if (!canEdit) return;
    const kept = keptOf(editing ? draft : NOTHING_TYPED, saved);
    keep(kept.values, kept.version);
  }, [canEdit, keep, editing, draft, saved]);

  // This card's text can be ended from outside while it is on the page (dropEntryText): the
  // person is removed, or the card is no longer this person's to change.
  useEffect(() => {
    if (!canEdit || !viewerId) return;
    const key = formKey(viewerId, scope);
    openForms.set(key, drop);
    return () => {
      if (openForms.get(key) === drop) openForms.delete(key);
    };
  }, [canEdit, viewerId, scope, drop]);

  // The right to change this card ended while the card was on the page (the proposal was
  // withdrawn or decided, the call closed): the form goes, with what it held, and what was
  // kept of it in the browser is removed. Nothing is written after: the hook above has been
  // told the card is nobody's (its effect runs before this one), which drops what was waiting.
  // When the right comes back (or comes for the first time: someone confirms in the app),
  // the hook opens a buffer then, and what is typed from that moment is kept.
  const could = useRef(canEdit);
  useEffect(() => {
    if (canEdit) {
      could.current = true;
      return;
    }
    if (!could.current) return;
    could.current = false;
    drop();
    if (viewerId) clearUnsaved(browserStore(), viewerId, scope);
    setDraft(NOTHING_TYPED);
    setErrors({});
    setRestored(false);
    setEditing(false);
  }, [canEdit, drop, viewerId, scope]);

  // The form takes the place of the button that opened it, and gives it back: the focus goes
  // with them, to the first field and then to the button again. After "Keep what I typed" the
  // two buttons are gone, and the focus goes to "Save", which is what that choice is for.
  useEffect(() => {
    if (editing && opened.current) {
      opened.current = false;
      nameRef.current?.focus();
    }
    if (!editing && closed.current) {
      closed.current = false;
      editRef.current?.focus();
    }
    if (editing && !conflict && chose.current) {
      chose.current = false;
      saveRef.current?.focus();
    }
  }, [editing, conflict]);

  useEffect(() => {
    if (!refused) return;
    const field = { name: nameRef, affiliation: affiliationRef, bio: bioRef, link: linkRef };
    field[refused.first].current?.focus();
  }, [refused]);

  const id = (part: string) => `entry-${person.personId}-${part}`;
  const lockedAttr = locked ? ("true" as const) : undefined;
  const changed = entryChanged(saved, form);
  const canSave = changed && !conflict && !locked;
  // A bio that is longer than the conference allows now (the limit was lowered since it was
  // saved): said on the card itself, to whoever can correct this card, with the way to do it
  // right under the note. For the owner that is every card; for someone who has confirmed,
  // their own (review of pull request 68, RC-github---amsucf-elochair-68-001).
  const over = canEdit && !editing ? bioOverLimit(config, language, person.bio) : null;
  // On the person's own card, while a part an account can fill is empty: the way to fill it.
  const own = viewerId !== null && person.personId === viewerId;
  const lacks = ACCOUNT_PARTS.some((part) => saved[part].trim() === "");

  function open() {
    if (locked) return;
    setDraft(NOTHING_TYPED);
    setErrors({});
    setRestored(false);
    announce("");
    opened.current = true;
    setEditing(true);
  }

  /** The form goes, with what was typed into it. `said`: what the status line says of it. */
  function close(said?: string) {
    setDraft(NOTHING_TYPED);
    setErrors({});
    setRestored(false);
    if (said !== undefined) announce(said);
    closed.current = true;
    setEditing(false);
  }

  /**
   * "Use what my account says": the empty parts of the person's own card (name, affiliation,
   * bio) are filled from their own account, in a form that opens with them as if they were
   * typed. Nothing is saved until they press "Save", and nothing that the card says is
   * replaced (fromAccount). It is their own account, asked for by their own session: nothing
   * of anyone's account is shown to anyone else by this (spec 05, §1.4).
   */
  async function fillFromAccount() {
    if (locked || asking.current) return;
    asking.current = true;
    const res = await api<Me>("/api/me");
    asking.current = false;
    const account = res.ok && res.data.kind === "person" ? res.data.person : null;
    if (!res.ok || !account || account.id !== person.personId) {
      return announce(t(res.status === 0 ? "verifyNetwork" : "errorGeneric"));
    }
    const { fills } = fromAccount(account, latest.current.saved, {
      language,
      defaultLanguage: config.defaultLanguage,
    });
    const filled = ACCOUNT_PARTS.filter((part) => fills[part] !== undefined);
    if (filled.length === 0) return announce(t("entryAccountNothing"));
    let next: EntryDraft = NOTHING_TYPED;
    for (const part of filled) {
      next = afterTyping(next, latest.current.saved, part, fills[part] ?? "");
    }
    setDraft(next);
    setErrors({});
    setRestored(false);
    announce(t("entryAccountFilled"));
    opened.current = true;
    setEditing(true);
  }

  /** "Keep what I typed": from here on it is typed on the entry as it is saved now. */
  function keepTyped() {
    setDraft((now) => keepingTyped(now, saved));
    setRestored(false);
    announce(t("entryKeptTyped"));
    chose.current = true;
  }

  function type(field: EntryField, value: string) {
    setDraft((now) => afterTyping(now, saved, field, value));
    setErrors((e) => {
      if (!e[field]) return e;
      const { [field]: _gone, ...rest } = e;
      return rest;
    });
  }

  /** Say what is wrong under each field, and put the focus on the first of them. */
  function refuse(found: Partial<Record<EntryField, string>>) {
    setErrors(found);
    const first = ENTRY_FIELDS.find((f) => found[f]);
    if (first) setRefused({ first });
  }

  function settle(res: ApiResult<MySubmission>, sent: EntryForm) {
    if (res.ok) {
      const now = res.data.contributors.find((c) => c.personId === person.personId);
      // Anything typed while the save was on its way stays, in a form that stays open, as
      // text typed on the entry that has just been saved.
      const left = afterSaving(latest.current.form, sent, now ? entryFormOf(now) : sent);
      onSaved(res.data);
      setErrors({});
      setRestored(false);
      setDraft(left);
      announce(t("entrySaved", { name: entryValuesOf(sent).name }));
      if (left.base === null) {
        closed.current = true;
        setEditing(false);
      }
      return;
    }
    // The proposal has changed, or this entry has: the page loads it again. What was typed
    // stays here, and is saved over nothing newer until the person has chosen to.
    if (res.error === "stale" || res.error === "entry_stale") return onStale();
    const refusals = entryRefusals(res.issues);
    if (refusals.length > 0) {
      const said: Partial<Record<EntryField, string>> = {};
      for (const { field, issue } of refusals) {
        // A rule of the conference (the bio's length) comes with its code and its numbers;
        // a value of the wrong kind comes with its path alone.
        said[field] = issue.code
          ? issueText(issue)
          : field === "name"
            ? t("entryNameInvalid", { max: LIMITS.name })
            : field === "affiliation"
              ? t("entryAffiliationInvalid", { max: LIMITS.affiliation })
              : field === "bio"
                ? t("entryBioInvalid", { max: LIMITS.bio })
                : t("entryLinkInvalid");
      }
      return refuse(said);
    }
    announce(
      res.error === "call_closed"
        ? t("editClosed")
        : res.status === 429
          ? t("signInRateLimited")
          : t(res.status === 0 ? "verifyNetwork" : "errorGeneric"),
    );
  }

  /**
   * Enter in a one-line field of this form saves nothing, as in "Add a person": a save goes
   * out by its own button alone. (In the bio, Enter is a new line.)
   */
  function keyInForm(e: KeyboardEvent<HTMLFormElement>) {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    if (e.target instanceof HTMLInputElement) e.preventDefault();
  }

  async function save() {
    // Not while the entry as it is saved is newer than what this was typed on, and the
    // person has not chosen: the server would refuse it, and nothing is sent.
    if (!canSave) return;
    const problems = entryProblems(saved, form, config, language);
    if (problems.length > 0) {
      const said: Partial<Record<EntryField, string>> = {};
      for (const p of problems) {
        said[p.field] =
          p.field === "name"
            ? t("entryNameRequired")
            : p.field === "bio"
              ? t("issue_too_many_words", { count: p.count, max: p.max })
              : p.code === "too_long"
                ? t("entryLinkTooLong", { max: LIMITS.link })
                : t("entryLinkInvalid");
      }
      return refuse(said);
    }
    const sent = form;
    // Which saved entry this was typed on: the one on the page, unless the person typed it
    // on an earlier one and has chosen to keep it (then the base is that entry's by now).
    const base = draft.base ?? revisionOf(saved);
    await run(async () => {
      const res = await api<MySubmission>(
        `/api/submissions/${submissionId}/contributors/${person.personId}/entry`,
        { method: "PUT", body: { version, base, ...entryValuesOf(sent) } },
      );
      settle(res, sent);
    });
  }

  const count = wordsLine(t, bioWords(form.bio, language), max);
  const described = (field: EntryField, ...more: string[]) =>
    [...more, errors[field] ? id(`${field}-error`) : ""].filter(Boolean).join(" ") || undefined;
  const error = (field: EntryField) =>
    errors[field] && (
      <p className="field-error" id={id(`${field}-error`)}>
        {errors[field]}
      </p>
    );
  const whySave = conflict ? id("choose-first") : changed ? undefined : id("no-changes");

  return (
    <div className="entry">
      {canEdit && (
        <RestoredNotice
          shown={editing && restored && !conflict}
          text={t("entryRestored")}
          disabled={locked}
          onDiscard={() => close()}
        />
      )}
      {/* A region that is on the page before it says anything, so that it is announced. */}
      {canEdit && (
        <div className="restored" aria-live="polite">
          {conflict && drawn && (
            <div className="notice stack entry-newer">
              <p>{t("entryNewer")}</p>
              <p className="meta">{t("entrySavedNow")}</p>
              <p className="entry-newer-name">
                <strong>{person.displayName ?? t("entryNoName")}</strong>
                {person.affiliation ? ` · ${person.affiliation}` : ""}
              </p>
              <EntryText
                id={id("saved")}
                who={who}
                bio={person.bio}
                link={person.link}
                language={language}
                counted={{
                  config,
                  savedBy: person.savedBy,
                  savedAt: person.savedAt,
                  people,
                  viewerId,
                }}
              />
              <div className="actions">
                <button
                  type="button"
                  className="secondary"
                  aria-disabled={lockedAttr}
                  onClick={() => !locked && close(t("entryUsedSaved"))}
                >
                  {t("entryUseSaved")}
                </button>
                <button
                  type="button"
                  className="secondary"
                  aria-disabled={lockedAttr}
                  onClick={() => !locked && keepTyped()}
                >
                  {t("entryKeepTyped")}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {editing ? (
        <form
          className="stack entry-form"
          noValidate
          // Nothing submits this form: the entry is saved by its button (keyInForm).
          onSubmit={(e: FormEvent) => e.preventDefault()}
          onKeyDown={keyInForm}
          aria-label={t("entryFormFor", { name: who })}
        >
          <label htmlFor={id("name")}>{`${t("entryName")} *`}</label>
          <input
            id={id("name")}
            ref={nameRef}
            value={form.name}
            maxLength={LIMITS.name}
            autoComplete="off"
            aria-required="true"
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={described("name")}
            onChange={(e) => type("name", e.target.value)}
          />
          {error("name")}
          <label htmlFor={id("affiliation")}>{t("editAffiliation")}</label>
          <input
            id={id("affiliation")}
            ref={affiliationRef}
            value={form.affiliation}
            maxLength={LIMITS.affiliation}
            autoComplete="off"
            aria-invalid={errors.affiliation ? true : undefined}
            aria-describedby={described("affiliation")}
            onChange={(e) => type("affiliation", e.target.value)}
          />
          {error("affiliation")}
          <label htmlFor={id("bio")}>{t("entryBio")}</label>
          <p className="meta" id={id("bio-help")}>
            {max ? t("entryBioHelpMax", { max }) : t("entryBioHelp")}
          </p>
          <textarea
            id={id("bio")}
            ref={bioRef}
            rows={7}
            value={form.bio}
            maxLength={LIMITS.bio}
            aria-invalid={errors.bio ? true : undefined}
            aria-describedby={described("bio", id("bio-help"), id("bio-count"))}
            onChange={(e) => type("bio", e.target.value)}
          />
          <CountLine id={id("bio-count")} text={count.text} over={count.over} />
          {error("bio")}
          <label htmlFor={id("link")}>{t("entryLink")}</label>
          <p className="meta" id={id("link-help")}>
            {t("entryLinkHelp")}
          </p>
          <input
            id={id("link")}
            ref={linkRef}
            type="url"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={form.link}
            maxLength={LIMITS.link}
            aria-invalid={errors.link ? true : undefined}
            aria-describedby={described("link", id("link-help"))}
            onChange={(e) => type("link", e.target.value)}
          />
          {error("link")}
          {/* aria-disabled, not disabled: the button keeps its place and the focus. */}
          <div className="actions">
            <button
              type="button"
              ref={saveRef}
              aria-disabled={canSave ? undefined : "true"}
              aria-describedby={whySave}
              onClick={save}
            >
              {t("entrySave")}
            </button>
            <button type="button" className="secondary" onClick={() => close()}>
              {t("entryCancel")}
            </button>
          </div>
          {conflict ? (
            <p className="meta" id={id("choose-first")}>
              {t("entryChooseFirst")}
            </p>
          ) : (
            !changed && (
              <p className="meta" id={id("no-changes")}>
                {t("entryNoChanges")}
              </p>
            )
          )}
        </form>
      ) : (
        <EntryText
          id={id("shown")}
          who={who}
          bio={person.bio}
          link={person.link}
          language={language}
          asked={config.rules.bio?.requested === true}
          counted={{
            config,
            savedBy: person.savedBy,
            savedAt: person.savedAt,
            people,
            viewerId,
          }}
        />
      )}
      {over && (
        <p className="notice" id={id("bio-over")}>
          {t("entryBioOver", { count: over.count, max: over.max, over: over.count - over.max })}
        </p>
      )}
      {canEdit && !editing && own && lacks && (
        <p className="meta" id={id("account-help")}>
          {t("entryUseAccountHelp")}
        </p>
      )}
      {((canEdit && !editing) || actions) && (
        <div className="actions entry-actions">
          {canEdit && !editing && (
            <button
              type="button"
              className="secondary"
              ref={editRef}
              aria-label={t("editActionFor", { action: t("entryEdit"), name: who })}
              aria-describedby={over ? id("bio-over") : undefined}
              aria-disabled={lockedAttr}
              onClick={open}
            >
              {t("entryEdit")}
            </button>
          )}
          {canEdit && !editing && own && lacks && (
            <button
              type="button"
              className="secondary"
              aria-describedby={id("account-help")}
              aria-disabled={lockedAttr}
              onClick={fillFromAccount}
            >
              {t("entryUseAccount")}
            </button>
          )}
          {actions}
        </div>
      )}
    </div>
  );
}

/**
 * How long the bio in the form is. It is the field's description, and is said aloud only
 * when the count crosses the limit, not on every keystroke.
 */
function CountLine({ id, text, over }: { id: string; text: string; over: boolean }) {
  const previous = useRef(over);
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    if (previous.current !== over) {
      previous.current = over;
      setAnnouncement(text);
    }
  }, [over, text]);
  return (
    <>
      <p id={id} className={`word-count${over ? " over" : ""}`}>
        {text}
      </p>
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>
    </>
  );
}
