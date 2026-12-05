import { localize } from "@elochair/schema/pure";
import {
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router";
import { api, type EmailChoices, type Issue, type Me, type Profile } from "../api";
import { describedBy, ErrorSummary, FieldError, fieldId, RestoredNotice } from "../forms";
import { LANG_NAMES, type Lang, useT } from "../i18n";
import { profileProblems, profileRefusals } from "../issues";
import { conferenceRoleKey } from "../labels";
import {
  asLanguageCode,
  countryCode,
  countryName,
  countryNames,
  isLanguageCode,
  languageCode,
  languageName,
  languageNames,
  languagesTyped,
} from "../names";
import { menuChanged, sessionChanged } from "../session";
import { nobodySignedIn, SignInHere } from "../signIn";
import { PageHeading, PracticeBadge } from "../ui";
import { sortUnsaved, type Unsaved, type UnsavedValues } from "../unsaved";
import { useApi } from "../useApi";
import { forgetUnsaved, useUnsaved } from "../useUnsaved";
import { EmailChoicesSection } from "./EmailChoices";

const TEXT_KEYS = ["displayName", "affiliation", "country", "pronouns", "orcid"] as const;
const BIO_LANGS = ["en", "es", "pt"] as const;
type TextKey = (typeof TEXT_KEYS)[number];
/**
 * The form's values. `country` is the country's code once what was typed names a country, and
 * the text itself until then (names.ts); `languages` are the codes of the languages chosen.
 */
type ProfileFields = Record<TextKey, string> & {
  languages: string[];
  bios: Record<string, string>;
};
/** What one value of the form is: text, or the languages' codes. */
type Value = string | string[];
/**
 * Every value of the form by its path, in the order of the form: the fields, and "bios.en",
 * "bios.es", "bios.pt".
 */
const PATHS: readonly string[] = [
  "displayName",
  "affiliation",
  "country",
  "languages",
  "pronouns",
  "orcid",
  ...BIO_LANGS.map((l) => `bios.${l}`),
];
const bioLang = (path: string) => BIO_LANGS.find((l) => path === `bios.${l}`);
/** The most languages a profile takes (`ProfileInput` in packages/schema). */
const MAX_LANGUAGES = 10;
/** Languages as the form holds them. What the browser kept is asked this before it is used. */
const isLanguages = (v: unknown): v is string[] =>
  Array.isArray(v) &&
  v.length <= MAX_LANGUAGES &&
  new Set(v).size === v.length &&
  v.every((code) => typeof code === "string" && isLanguageCode(code));
/** Is `v` a value the form can hold at `path`? */
const fits = (path: string, v: unknown): v is Value =>
  path === "languages" ? isLanguages(v) : typeof v === "string";
const same = (a: Value | undefined, b: Value | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);
/**
 * An unsaved change that was typed on a saved value which has changed since (the profile was
 * saved somewhere else in between): the person chooses between theirs and the saved one.
 */
type Conflicts = Record<string, { mine: Value; base: Value }>;

const fieldsOf = (p: Profile | null): ProfileFields => ({
  displayName: p?.displayName ?? "",
  affiliation: p?.affiliation ?? "",
  country: p?.country ?? "",
  languages: [...new Set(p?.languages ?? [])],
  pronouns: p?.pronouns ?? "",
  orcid: p?.orcid ?? "",
  bios: { en: "", es: "", pt: "", ...(p?.bios ?? {}) },
});

/** The profile as a save sends it: trimmed, and with null for what is left empty. */
const bodyOf = (f: ProfileFields) => ({
  displayName: f.displayName.trim(),
  affiliation: f.affiliation.trim() || null,
  country: f.country || null,
  languages: f.languages,
  pronouns: f.pronouns.trim() || null,
  orcid: f.orcid.trim() || null,
  bios: Object.fromEntries(
    Object.entries(f.bios)
      .filter(([, v]) => v.trim())
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  ),
});

/** Would saving `form` change anything in the saved profile `base`? */
const differs = (base: ProfileFields, form: ProfileFields) =>
  JSON.stringify(bodyOf(base)) !== JSON.stringify(bodyOf(form));

/**
 * `chosen` with the language of `code`: as it was when that language is in it already, and null
 * when there is no language to add or no room for it.
 */
function withLanguage(chosen: string[], code: string | null): string[] | null {
  if (!code) return null;
  if (chosen.includes(code)) return chosen;
  return chosen.length < MAX_LANGUAGES ? [...chosen, code] : null;
}

/** A value of the form as a person reads it: a country and languages by name. */
function shownValue(path: string, value: Value, lang: Lang): string {
  if (typeof value !== "string") return value.map((code) => languageName(code, lang)).join(", ");
  return path === "country" ? countryName(value, lang) : value;
}

/**
 * A kept copy as the form before this one wrote it: the languages were one line of text, codes
 * between commas or spaces, kept on the saved line of text. It is read as what it was, and
 * then treated like any other kept value. A draft is never dropped for its shape.
 */
function readOlder(found: Unsaved | null): Unsaved | null {
  if (!found) return null;
  const older = (values: UnsavedValues): UnsavedValues =>
    typeof values.languages === "string"
      ? { ...values, languages: languagesTyped(values.languages).slice(0, MAX_LANGUAGES) }
      : values;
  return {
    ...found,
    values: older(found.values),
    ...(found.bases ? { bases: older(found.bases) } : {}),
  };
}

/** What differs from `base`, by form path ("affiliation", "bios.es"), as the browser keeps it. */
function unsavedOf(base: ProfileFields, form: ProfileFields): UnsavedValues {
  const out: UnsavedValues = {};
  for (const k of TEXT_KEYS) {
    if (form[k] !== base[k]) out[k] = form[k];
  }
  if (!same(form.languages, base.languages)) out.languages = form.languages;
  for (const l of BIO_LANGS) {
    if (form.bios[l] !== base.bios[l]) out[`bios.${l}`] = form.bios[l] ?? "";
  }
  return out;
}

/** The form's values by path, as the browser's buffer names them. */
function valuesOf(form: ProfileFields): Record<string, Value> {
  const out: Record<string, Value> = {};
  for (const k of TEXT_KEYS) out[k] = form[k];
  out.languages = form.languages;
  for (const l of BIO_LANGS) out[`bios.${l}`] = form.bios[l] ?? "";
  return out;
}

/**
 * After a save: the profile as the server now has it (it tidies names and codes), with whatever
 * was typed while the save was on its way kept on top as an unsaved change.
 */
function reapply(fresh: ProfileFields, sent: ProfileFields, current: ProfileFields): ProfileFields {
  const typed: UnsavedValues = {};
  const was = valuesOf(sent);
  for (const [path, value] of Object.entries(valuesOf(current))) {
    if (!same(value, was[path])) typed[path] = value;
  }
  return withUnsaved(fresh, typed);
}

/** `base` with unsaved values from the browser put back; anything else stored there is ignored. */
function withUnsaved(base: ProfileFields, values: UnsavedValues): ProfileFields {
  const out: ProfileFields = { ...base, bios: { ...base.bios } };
  for (const k of TEXT_KEYS) {
    const v = values[k];
    if (typeof v === "string") out[k] = v;
  }
  if (isLanguages(values.languages)) out.languages = values.languages;
  for (const l of BIO_LANGS) {
    const v = values[`bios.${l}`];
    if (typeof v === "string") out.bios[l] = v;
  }
  return out;
}

export function MePage() {
  const { lang, t } = useT();
  const navigate = useNavigate();
  const res = useApi<Me>("/api/me");
  // Asked for with the account, so that the page is drawn once, with everything on it.
  const choices = useApi<{ conferences: EmailChoices[] }>("/api/me/notifications");
  const [signOutFailed, setSignOutFailed] = useState(false);
  /** The profile as the last save returned it (newer than the page load). */
  const [saved, setSaved] = useState<Profile | null>(null);

  if (!res || !choices) return <p role="status">{t("loading")}</p>;
  if (nobodySignedIn(res)) return <SignInHere title={t("meTitle")} why={t("meNeedSignIn")} />;
  if (!res.ok || res.data.kind !== "person") {
    return (
      <>
        <PageHeading>{t("meTitle")}</PageHeading>
        {/* The account did not arrive: that does not say that nobody is signed in. */}
        <p role="alert">{t(!res.ok && res.status === 0 ? "verifyNetwork" : "errorGeneric")}</p>
      </>
    );
  }
  const me = res.data;
  const person = saved ?? me.person;
  async function signOut() {
    const out = await api("/api/auth/logout", { method: "POST", body: {} });
    if (out.ok) {
      // Unsaved text must not wait in this browser for whoever uses it next.
      if (person) forgetUnsaved(person.id);
      sessionChanged(null);
      navigate(`/${lang}/`);
    } else setSignOutFailed(true);
  }
  return (
    <>
      <PageHeading>{t("meTitle")}</PageHeading>
      <dl className="details">
        <div>
          <dt>{t("meEmail")}</dt>
          <dd>{person?.email}</dd>
        </div>
        <div>
          <dt>{t("meName")}</dt>
          <dd>{person?.displayName || t("meNotSet")}</dd>
        </div>
      </dl>
      <h2>{t("meRoles")}</h2>
      {me.roles.length === 0 ? (
        <p>{t("meNoRoles")}</p>
      ) : (
        <ul>
          {me.roles.map((r) => (
            <li key={`${r.conference}-${r.role}`}>
              {/* The conference by its title and a committee or a track by its name, as
                  every other page calls them: not by the short names the addresses use. */}
              {r.title ? localize(r.title, lang, r.defaultLanguage) : r.conference}
              <PracticeBadge shown={r.practice} />: {t(conferenceRoleKey(r.role))}
              {r.scope.length > 0 &&
                ` (${(r.scopeNames ?? r.scope.map((key) => ({ key, name: null })))
                  .map((s) => (s.name ? localize(s.name, lang, r.defaultLanguage) : s.key))
                  .join(", ")})`}
            </li>
          ))}
        </ul>
      )}
      {choices.ok ? (
        <EmailChoicesSection conferences={choices.data.conferences} />
      ) : (
        <p role="alert">{t("emailsLoadFailed")}</p>
      )}
      <ProfileForm initial={me.person} onSaved={setSaved} />
      <button type="button" onClick={signOut}>
        {t("meSignOut")}
      </button>
      <p role="alert" className="status-line">
        {signOutFailed ? t("meSignOutFailed") : ""}
      </p>
    </>
  );
}

function ProfileForm({
  initial,
  onSaved,
}: {
  initial: Profile | null;
  onSaved: (p: Profile) => void;
}) {
  const { lang, t } = useT();
  const { found, keep } = useUnsaved(initial?.id ?? null, "profile");
  /** The form as it was last loaded or saved. Unsaved changes are the differences from it. */
  const [base, setBase] = useState(() => fieldsOf(initial));
  /**
   * What an earlier visit left unsaved in this browser. A profile has no versions, so each change
   * was kept with the saved value it was typed on: where that is still the saved value, the
   * change goes back into the form; where the profile was saved somewhere else since, it is a
   * conflict, and the form shows the saved text until the person has chosen. What the form
   * before this one kept is read first as what it was (readOlder); a value of another kind
   * than the form holds there is left out.
   */
  const [start] = useState(() => {
    const sorted = sortUnsaved(readOlder(found), valuesOf(base));
    const kept = withUnsaved(base, sorted.restore);
    const conflicts: Conflicts = {};
    for (const [path, { mine, base: typedOn }] of Object.entries(sorted.conflicts)) {
      if (PATHS.includes(path) && fits(path, mine) && fits(path, typedOn)) {
        conflicts[path] = { mine, base: typedOn };
      }
    }
    return { form: kept, restored: Object.keys(unsavedOf(base, kept)).length > 0, conflicts };
  });
  const [form, setForm] = useState(start.form);
  const [conflicts, setConflicts] = useState<Conflicts>(start.conflicts);
  const [restored, setRestored] = useState(false);
  /** The notices are said after the first render, so that they are announced. */
  const [announced, setAnnounced] = useState(false);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  /**
   * The country's field while it is typed in, letter for letter. The form holds what that text
   * stands for (a code as soon as it names a country), and the field shows the country's name
   * again once it is left.
   */
  const [typing, setTyping] = useState<string | null>(null);
  /** What is typed in the languages' field and is not yet a language of the list. */
  const [adding, setAdding] = useState("");
  /** For a screen reader: which language was just added or removed. */
  const [said, setSaid] = useState("");
  const statusRef = useRef<HTMLParagraphElement>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const chosenRef = useRef<HTMLUListElement>(null);
  /** Is the mouse button down? A tap is that too: the page hears a finger as a mouse button. */
  const pressed = useRef(false);
  /** A change the person makes. Whatever the status line said ("Profile saved.") is over. */
  const edit = (change: (f: ProfileFields) => ProfileFields) => {
    setForm(change);
    setMessage("");
  };
  const set = (key: TextKey, value: string) => edit((f) => ({ ...f, [key]: value }));
  const unsaved = useMemo(() => unsavedOf(base, form), [base, form]);
  /**
   * Is there something to save? What a save would send differs from the saved profile, or text
   * waits in the languages' field. Changes that the browser kept and put back count, and a space
   * at the end of a line does not.
   */
  const changed = useMemo(() => differs(base, form), [base, form]) || adding.trim() !== "";
  const full = form.languages.length >= MAX_LANGUAGES;
  const countries = useMemo(() => countryNames(lang), [lang]);
  /** The languages to suggest: those that are not chosen yet. */
  const languages = useMemo(
    () => languageNames(lang).filter((n) => !form.languages.includes(languageCode(n, lang) ?? "")),
    [lang, form.languages],
  );
  /**
   * What the browser keeps: each unsaved change with the saved value it was made on. A conflict
   * stays in it as it was found, on the value it was typed on, until the person has chosen: it
   * is not in the form, and must not be lost with the next reload.
   */
  const buffer = useMemo(() => {
    const saved = valuesOf(base);
    const values: UnsavedValues = { ...unsaved };
    const bases: UnsavedValues = {};
    for (const path of Object.keys(unsaved)) bases[path] = saved[path] ?? "";
    for (const [path, { mine, base: typedOn }] of Object.entries(conflicts)) {
      values[path] = mine;
      bases[path] = typedOn;
    }
    return { values, bases };
  }, [base, unsaved, conflicts]);

  useEffect(() => {
    if (start.restored) setRestored(true);
    setAnnounced(true);
  }, [start]);

  useEffect(() => {
    keep(buffer.values, null, buffer.bases);
  }, [keep, buffer]);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (e.button === 0) pressed.current = true;
    };
    const up = () => {
      pressed.current = false;
    };
    window.addEventListener("mousedown", down, true);
    window.addEventListener("mouseup", up, true);
    return () => {
      window.removeEventListener("mousedown", down, true);
      window.removeEventListener("mouseup", up, true);
    };
  }, []);

  /** Back to the saved profile. The notice goes away: focus moves to the line that says so. */
  function discardRestored() {
    setForm(base);
    setTyping(null);
    setAdding("");
    setRestored(false);
    setIssues([]);
    setMessage(t("unsavedDiscarded"));
    statusRef.current?.focus();
  }

  /** The person chose their own text: it goes into the form as an unsaved change, to review. */
  function keepMine() {
    const mine: UnsavedValues = {};
    for (const [path, conflict] of Object.entries(conflicts)) mine[path] = conflict.mine;
    setForm((f) => withUnsaved(f, mine));
    setTyping(null);
    setConflicts({});
    setMessage(t("profileConflictKept"));
    statusRef.current?.focus();
  }

  /** The person chose the saved version: their text from before is discarded. */
  function keepSaved() {
    setConflicts({});
    setMessage(t("unsavedDiscarded"));
    statusRef.current?.focus();
  }

  const labelOf = (path: string) => {
    const l = bioLang(path);
    if (l) return t("profileBio", { lang: LANG_NAMES[l] });
    const labels: Record<string, string> = {
      displayName: t("profileName"),
      affiliation: t("profileAffiliation"),
      country: t("profileCountry"),
      languages: t("profileLanguages"),
      pronouns: t("profilePronouns"),
      orcid: t("profileOrcid"),
    };
    return labels[path] ?? path;
  };

  /**
   * Add the language that `text` stands for to the list, and empty the field for the next one:
   * a language of the list by its name or its code and, with `byCode`, whatever has the form of
   * a language code, for a language that is in no list. False when `text` is neither, or the
   * list is full: the text then stays where it is.
   */
  function addLanguage(text: string, byCode = false): boolean {
    const code = languageCode(text, lang) ?? (byCode ? asLanguageCode(text) : null);
    const chosen = withLanguage(form.languages, code);
    if (!code || !chosen) return false;
    edit((f) => ({ ...f, languages: chosen }));
    setAdding("");
    setSaid(t("profileLanguageAdded", { language: languageName(code, lang) }));
    return true;
  }

  /**
   * A name picked from the suggestions is added at once. What is typed waits in the field, in
   * sight, for Enter or the Add button: typing alone adds nothing, so that "Malay" is not taken
   * before "Malayalam" is written, nor the code "no" before "Norwegian". A browser says that a
   * suggestion was picked by the kind of the event, or (Chrome) by an event that has no kind;
   * typing always has one.
   */
  function typeLanguage(e: ChangeEvent<HTMLInputElement>) {
    const text = e.target.value;
    const kind = (e.nativeEvent as InputEvent).inputType;
    const picked = kind === undefined || kind === "insertReplacementText";
    if (picked && addLanguage(text)) return;
    setAdding(text);
    // An edit like any other: whatever the status line said ("Profile saved.") is over.
    setMessage("");
  }

  /**
   * Enter in the field, or the Add button: what is typed is added, a language that is in no
   * list by its code. Text that is neither a name nor a code stays, and the page says what the
   * field takes, as it says its other errors.
   */
  function addTyped() {
    if (!adding.trim() || addLanguage(adding, true)) return;
    setIssues((now) => [
      ...now.filter((i) => i.path !== "languages"),
      { path: "languages", code: "choose_language" },
    ]);
    setMessage("");
  }

  /** Enter in the languages' field adds what is typed there, and saves nothing. */
  function enterLanguage(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" || e.nativeEvent.isComposing || !adding.trim()) return;
    e.preventDefault();
    addTyped();
  }

  /**
   * Add `left`, the text the field was left with, if it is still what waits there and the
   * field is still left. Anything else in the field was typed since, and what is typed is never
   * added by itself.
   */
  function addLeft(left: string) {
    if (adding === left && document.activeElement !== addRef.current) addLanguage(left);
  }
  const waiting = useRef(addLeft);
  waiting.current = addLeft;

  /**
   * When the field is left, a name or a code of the list that waits in it is added: nothing
   * complete is left waiting. Left by a press on something else, it is added in the moment the
   * press is let go, and not before: a row added at once would move what is being pressed away
   * from under the press, which would then do nothing. It is that very text or nothing, and no
   * timer has a part in it: a timer may run late, after the next language was typed into the
   * field, and that text would be added though nobody asked for it.
   */
  function leaveLanguages() {
    const left = adding;
    if (!languageCode(left, lang)) return;
    if (!pressed.current) addLanguage(left);
    else window.addEventListener("mouseup", () => waiting.current(left), { once: true });
  }

  /**
   * Take a language off the list. Its button goes with it, so the focus moves first: to the
   * next language's button, or the one before, or the field when none is left. (Not always to
   * the field: on a phone that would open the keyboard after every one removed.)
   */
  function removeLanguage(code: string) {
    const buttons = [...(chosenRef.current?.querySelectorAll("button") ?? [])];
    const at = form.languages.indexOf(code);
    (buttons[at + 1] ?? buttons[at - 1] ?? addRef.current)?.focus();
    edit((f) => ({ ...f, languages: f.languages.filter((c) => c !== code) }));
    setSaid(t("profileLanguageRemoved", { language: languageName(code, lang) }));
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    // Nothing to save, or a save is on its way: nothing is sent. Enter in a field comes here too.
    if (busy || !changed) return;
    // No name, or an ORCID iD that has not the form of one: said here, each in its own words.
    const problems: Issue[] = profileProblems(form);
    // A country is sent as its code. Text that names none is not sent; a code that was saved
    // before the field had its list, and has no name here, stays as long as it is not changed.
    if (form.country && form.country !== base.country && !countryCode(form.country, lang)) {
      problems.push({ path: "country", code: "choose_country" });
    }
    // Text still waiting in the languages' field. A language of the list is taken as chosen
    // (the field adds it when it is left, and not every browser leaves a field for a button).
    // Anything else is said, never dropped in silence; a code of no list is not guessed at.
    const chosen = adding.trim()
      ? withLanguage(form.languages, languageCode(adding, lang))
      : form.languages;
    if (!chosen) problems.push({ path: "languages", code: "choose_language" });
    if (!chosen || problems.length > 0) {
      setIssues(problems);
      setMessage("");
      return;
    }
    const sent = { ...form, languages: chosen };
    setForm(sent);
    setAdding("");
    setIssues([]);
    // The text that waited named a language that was chosen already: nothing has changed.
    if (!differs(base, sent)) return;
    setBusy(true);
    const res = await api<Profile>("/api/me/profile", { method: "PUT", body: bodyOf(sent) });
    setBusy(false);
    if (res.ok) {
      if (res.data) onSaved(res.data);
      // The saved profile is what the server answers with, not what was typed: an unsaved change
      // is kept with the saved value it was made on, and the two are compared after a reload.
      const fresh = res.data ? fieldsOf(res.data) : sent;
      setBase(fresh);
      // Anything typed while the save was on its way stays as an unsaved change.
      setForm((current) => reapply(fresh, sent, current));
      setTyping(null);
      setRestored(false);
      setMessage(t("profileSaved"));
      // The frame shows the name: it asks for it again.
      menuChanged();
    } else {
      // One line for each value the server refused, saying what that value takes.
      const body = res.body as { issues?: { path: string; message: string }[] } | null;
      setIssues(profileRefusals(body?.issues ?? []));
      setMessage(body?.issues?.length ? "" : t("errorGeneric"));
    }
  }

  const field = (
    key: "displayName" | "affiliation" | "pronouns" | "orcid",
    label: string,
    extra: Record<string, string> = {},
  ) => (
    <>
      <label htmlFor={fieldId(key)}>{label}</label>
      <input
        id={fieldId(key)}
        value={form[key]}
        onChange={(e) => set(key, e.target.value)}
        aria-describedby={describedBy(key, issues)}
        {...extra}
      />
      <FieldError path={key} issues={issues} />
    </>
  );

  return (
    <form onSubmit={save} className="stack wide" noValidate>
      <h2>{t("profileTitle")}</h2>
      <RestoredNotice
        shown={restored && Object.keys(unsaved).length > 0}
        onDiscard={discardRestored}
      />
      <ConflictNotice
        conflicts={announced ? conflicts : {}}
        labelOf={labelOf}
        onKeepMine={keepMine}
        onKeepSaved={keepSaved}
      />
      <ErrorSummary issues={issues} title={t("formErrors")} />
      {field("displayName", t("profileName"), { autoComplete: "name" })}
      {field("affiliation", t("profileAffiliation"), { autoComplete: "organization" })}
      {/* The browser's own field with suggestions: the names are offered as the person types,
          and one that is typed to its end counts as much as one that is picked. */}
      <label htmlFor={fieldId("country")}>{t("profileCountry")}</label>
      <input
        id={fieldId("country")}
        list="country-names"
        autoComplete="country-name"
        value={typing ?? countryName(form.country, lang)}
        onChange={(e) => {
          const text = e.target.value;
          setTyping(text);
          set("country", countryCode(text, lang) ?? text.trim());
        }}
        onBlur={() => setTyping(null)}
        aria-describedby={describedBy("country", issues, "country-help")}
      />
      <datalist id="country-names">
        {countries.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <p id="country-help" className="meta">
        {t("profileCountryHelp")}
      </p>
      <FieldError path="country" issues={issues} />
      <label htmlFor={fieldId("languages")}>{t("profileLanguages")}</label>
      {/* At the limit the field takes no more, and the line under it says why. It is read-only
          and not disabled, so that it keeps the focus it may have. */}
      <div className="with-button">
        <input
          id={fieldId("languages")}
          ref={addRef}
          list="language-names"
          autoComplete="off"
          value={adding}
          readOnly={full}
          onChange={typeLanguage}
          onKeyDown={enterLanguage}
          onBlur={leaveLanguages}
          aria-describedby={describedBy("languages", issues, "languages-help")}
        />
        <button
          type="button"
          className="secondary"
          aria-label={t("profileLanguageAdd")}
          aria-disabled={full ? "true" : undefined}
          onClick={() => {
            addTyped();
            addRef.current?.focus();
          }}
        >
          {t("profileAdd")}
        </button>
      </div>
      <datalist id="language-names">
        {languages.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <p id="languages-help" className="meta">
        {t(full ? "profileLanguagesFull" : "profileLanguagesHelp", { max: MAX_LANGUAGES })}
      </p>
      <p className="meta">{t("profileLanguagesMail")}</p>
      <FieldError path="languages" issues={issues} />
      {form.languages.length > 0 && (
        <ul className="chosen" aria-label={t("profileLanguagesChosen")} ref={chosenRef}>
          {form.languages.map((code) => (
            <li key={code}>
              <span>{languageName(code, lang)}</span>
              <button
                type="button"
                className="secondary"
                aria-label={t("profileLanguageRemove", { language: languageName(code, lang) })}
                onClick={() => removeLanguage(code)}
              >
                {t("profileRemove")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="visually-hidden" role="status">
        {said}
      </p>
      {field("pronouns", t("profilePronouns"))}
      {field("orcid", t("profileOrcid"))}
      {BIO_LANGS.map((l) => (
        <div key={l} className="stack">
          <label htmlFor={`bio-${l}`}>{t("profileBio", { lang: LANG_NAMES[l] })}</label>
          <textarea
            id={`bio-${l}`}
            lang={l}
            rows={4}
            value={form.bios[l] ?? ""}
            onChange={(e) => edit((f) => ({ ...f, bios: { ...f.bios, [l]: e.target.value } }))}
            aria-describedby="bio-help"
          />
        </div>
      ))}
      <p id="bio-help" className="meta">
        {t("profileBioHelp")}
      </p>
      {/* With nothing to save the button stays where it is, so that the page does not jump, and
          the line under it says why it does nothing. It is aria-disabled and not disabled: it
          keeps its place in the tab order, where a screen reader reads that line with it, and
          it keeps the focus after a save. */}
      <button
        type="submit"
        aria-disabled={busy || !changed ? "true" : undefined}
        aria-describedby="profile-save-state"
      >
        {t("profileSave")}
      </button>
      <p id="profile-save-state" className="meta">
        {t(busy ? "profileSaving" : changed ? "editUnsaved" : "profileNoChanges")}
      </p>
      <p className="status-line" role="status" tabIndex={-1} ref={statusRef}>
        {message}
      </p>
    </form>
  );
}

/**
 * Says that unsaved changes from this browser were typed on a profile that has been saved
 * somewhere else since, shows them, and asks which to keep. Until the person has chosen, the
 * form holds the saved text and saving sends none of these. The outer element is always
 * rendered, so that the notice is announced when it appears; it takes no focus.
 */
function ConflictNotice({
  conflicts,
  labelOf,
  onKeepMine,
  onKeepSaved,
}: {
  conflicts: Conflicts;
  labelOf: (path: string) => string;
  onKeepMine: () => void;
  onKeepSaved: () => void;
}) {
  const { lang, t } = useT();
  const paths = PATHS.filter((path) => conflicts[path]);
  const mine = (path: string) => shownValue(path, conflicts[path]?.mine ?? "", lang);
  return (
    <div className="restored" aria-live="polite">
      {paths.length > 0 && (
        <div className="notice stack wide">
          <p>{t("profileConflict")}</p>
          <ul>
            {paths.map((path) => (
              <li key={path}>
                <strong>{labelOf(path)}:</strong>{" "}
                {mine(path) ? (
                  <span lang={bioLang(path)}>{mine(path)}</span>
                ) : (
                  t("profileConflictEmpty")
                )}
              </li>
            ))}
          </ul>
          <button type="button" onClick={onKeepMine}>
            {t("profileConflictKeep")}
          </button>
          <button type="button" className="secondary" onClick={onKeepSaved}>
            {t("profileConflictDiscard")}
          </button>
        </div>
      )}
    </div>
  );
}
