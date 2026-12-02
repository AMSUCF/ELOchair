import type { ConferenceConfig } from "@elochair/schema";
import { entryLinkProblem, LIMITS } from "@elochair/schema/pure";
import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { type ApiResult, api, type Contributor, type MySubmission } from "./api";
import {
  bioWords,
  ENTRY_FIELDS,
  type EntryField,
  type EntryForm,
  entryChanged,
  entryFormOf,
  entryProblems,
  entryRefusals,
  entryScope,
  entryValuesOf,
  entryVersion,
  unsavedOfEntry,
  withUnsavedEntry,
} from "./entryForm";
import { formatDateTime } from "./format";
import { RestoredNotice, useIssueText } from "./forms";
import { useT } from "./i18n";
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
 * A person's bio and link as they are saved, to read. `counted` adds the bio's length in
 * words against the conference's limit, and who last saved the entry, which are for the
 * proposal's people and its chairs; `asked` says "No bio yet." where there is none.
 */
export function EntryText({
  bio,
  link,
  language,
  counted,
  asked = false,
}: {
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
  return (
    <>
      {bio ? (
        <p className="entry-bio">{bio}</p>
      ) : (
        asked && <p className="meta">{t("entryNoBio")}</p>
      )}
      {counted && words && <p className={`word-count${words.over ? " over" : ""}`}>{words.text}</p>}
      {link &&
        (href ? (
          <p className="entry-link">
            <a className="block-link" href={href} target="_blank" rel="noreferrer">
              {link}
            </a>
          </p>
        ) : (
          <p className="entry-link">{link}</p>
        ))}
      {counted?.savedAt && (
        <p className="meta entry-saved">
          {counted.savedBy !== null && counted.savedBy === counted.viewerId
            ? t("entrySavedByYou", { when })
            : saver
              ? t("entrySavedBy", { name: saver.displayName ?? saver.email ?? "—", when })
              : t("entrySavedAt", { when })}
        </p>
      )}
    </>
  );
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
  const savedVersion = entryVersion(person);
  const { found, keep } = useUnsaved(
    canEdit ? viewerId : null,
    entryScope(submissionId, person.personId),
  );
  /** What an earlier visit left unsaved in this browser, back on top of the saved entry. */
  const [restore] = useState(() => {
    if (!canEdit || !found) return null;
    const form = withUnsavedEntry(saved, found.values);
    return Object.keys(unsavedOfEntry(saved, form)).length > 0
      ? { form, moved: found.version !== savedVersion }
      : null;
  });
  const [editing, setEditing] = useState(restore !== null);
  const [form, setForm] = useState<EntryForm>(restore?.form ?? saved);
  const [restored, setRestored] = useState<"same" | "moved" | null>(null);
  const [errors, setErrors] = useState<Partial<Record<EntryField, string>>>({});
  /** A save was refused at these fields: the first of them takes the focus, once. */
  const [refused, setRefused] = useState<{ first: EntryField } | null>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const affiliationRef = useRef<HTMLInputElement>(null);
  const bioRef = useRef<HTMLTextAreaElement>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  /** The form as it is now, for an answer that arrives later. */
  const latest = useRef(form);
  latest.current = form;
  const opened = useRef(false);
  const closed = useRef(false);

  // Said after the first render, so that the notice is announced (RestoredNotice).
  useEffect(() => {
    if (restore) setRestored(restore.moved ? "moved" : "same");
  }, [restore]);

  // What is typed and not saved is kept in this browser; a closed form keeps nothing.
  useEffect(() => {
    if (canEdit) keep(editing ? unsavedOfEntry(saved, form) : {}, savedVersion);
  }, [canEdit, keep, editing, saved, form, savedVersion]);

  // The form takes the place of the button that opened it, and gives it back: the focus goes
  // with them, to the first field and then to the button again.
  useEffect(() => {
    if (editing && opened.current) {
      opened.current = false;
      nameRef.current?.focus();
    }
    if (!editing && closed.current) {
      closed.current = false;
      editRef.current?.focus();
    }
  }, [editing]);

  useEffect(() => {
    if (!refused) return;
    const field = { name: nameRef, affiliation: affiliationRef, bio: bioRef, link: linkRef };
    field[refused.first].current?.focus();
  }, [refused]);

  const id = (part: string) => `entry-${person.personId}-${part}`;
  const lockedAttr = locked ? ("true" as const) : undefined;
  const changed = entryChanged(saved, form);

  function open() {
    if (locked) return;
    setForm(saved);
    setErrors({});
    setRestored(null);
    announce("");
    opened.current = true;
    setEditing(true);
  }

  function close() {
    setForm(saved);
    setErrors({});
    setRestored(null);
    closed.current = true;
    setEditing(false);
  }

  function type(field: EntryField, value: string) {
    setForm((f) => ({ ...f, [field]: value }));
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
      onSaved(res.data);
      setErrors({});
      setRestored(null);
      announce(t("entrySaved", { name: entryValuesOf(sent).name }));
      // Anything typed while the save was on its way stays, in a form that stays open.
      const since = ENTRY_FIELDS.some((f) => latest.current[f] !== sent[f]);
      if (!since) {
        closed.current = true;
        setEditing(false);
      }
      return;
    }
    if (res.error === "stale") return onStale();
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
    if (locked || !changed) return;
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
    await run(async () => {
      const res = await api<MySubmission>(
        `/api/submissions/${submissionId}/contributors/${person.personId}/entry`,
        { method: "PUT", body: { version, ...entryValuesOf(sent) } },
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

  return (
    <div className="entry">
      {canEdit && (
        <RestoredNotice
          shown={editing && restored !== null}
          text={t(restored === "moved" ? "entryRestoredMoved" : "entryRestored")}
          disabled={locked}
          onDiscard={close}
        />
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
              aria-disabled={locked || !changed ? "true" : undefined}
              aria-describedby={changed ? undefined : id("no-changes")}
              onClick={save}
            >
              {t("entrySave")}
            </button>
            <button type="button" className="secondary" onClick={close}>
              {t("entryCancel")}
            </button>
          </div>
          {!changed && (
            <p className="meta" id={id("no-changes")}>
              {t("entryNoChanges")}
            </p>
          )}
        </form>
      ) : (
        <>
          <EntryText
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
          {canEdit && (
            <p>
              <button
                type="button"
                className="secondary"
                ref={editRef}
                aria-label={t("editActionFor", { action: t("entryEdit"), name: who })}
                aria-disabled={lockedAttr}
                onClick={open}
              >
                {t("entryEdit")}
              </button>
            </p>
          )}
        </>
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
