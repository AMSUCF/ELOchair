import type {
  ConferenceConfig,
  CustomField,
  IdentityHint,
  SelfIdKind,
  SubmissionType,
} from "@elochair/schema";
import {
  addedRole,
  canWithdrawIn,
  countWords,
  dressedAs,
  effectiveBlindMode,
  invitableRoles,
  LIMITS,
  localize,
  rolesOffered,
  selfIdentificationWarnings,
} from "@elochair/schema/pure";
import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useBlocker, useNavigate, useParams } from "react-router";
import {
  type ApiResult,
  api,
  type ChairSubmission,
  type Check,
  type Contributor,
  type Issue,
  type Me,
  type MySubmission,
  type Profile,
  type ReviewerSubmission,
  type Role,
} from "../api";
import { EntityCard } from "../entity";
import { dropEntryText, PersonEntry, sweepEntryTexts } from "../entries";
import { FilesField, SessionEnded, sweepPictureTexts } from "../files";
import { FormAnswers } from "../formAnswers";
import { deadlineText, hasMinimum, numberLimits, ownTime } from "../format";
import {
  cleanName,
  describedBy,
  ErrorSummary,
  FieldError,
  fieldId,
  nameRefusal,
  RestoredNotice,
} from "../forms";
import { LANG_NAMES, useT } from "../i18n";
import { baseQuestionKey, beforeColon, questionLabel, withFieldKinds } from "../issues";
import { contribStatusKey, contribTone, modeKey, selfIdKey } from "../labels";
import { capSentence, onProposal, peopleStanding, roleName, withLeadName } from "../roles";
import { nobodySignedIn, SignInHere } from "../signIn";
import { LONG_LIST, TermChoice, TermsInput } from "../terms";
import { Localized, PageHeading, StatusBadge, useScreenOf } from "../ui";
import { browserStore, clearUnsaved, type UnsavedValues } from "../unsaved";
import { type ProposalForm as Form, showsControl, withUnsaved } from "../unsavedProposal";
import { reviewScope } from "../unsavedReview";
import { useUnsaved } from "../useUnsaved";
import { ChairProposal } from "./ChairProposal";
import { AuthorDecisionSection } from "./ProposalDecision";
import { ReviewerProposal } from "./ReviewerProposal";

type ConfInfo = {
  slug: string;
  phase: string;
  config: ConferenceConfig;
  callOpen: boolean;
  /** The proposal is in a practice conference (spec 07). Absent from every other. */
  practice?: boolean;
  /**
   * The proposal on this page is a test proposal (spec 04): the call's dates and the
   * conference's phase do not bind it, so the page offers what it would in an open call.
   */
  test?: boolean;
};
/** Whether the proposal's people may change it now: the call is open, or does not bind it. */
const openFor = (conf: ConfInfo) => conf.callOpen || conf.test === true;
type SelfIdFinding = { path: string; kind: SelfIdKind };
/** Runs one request at a time for the whole editor; a repeat tap while one is pending is ignored. */
type Exclusive = <T>(work: () => Promise<T>) => Promise<T | null>;

/** A role someone can be invited as: any but the lead's (invitableRoles). */
type InviteRole = Exclude<Role, "lead">;
/** A whole address, as far as the page can tell: the server decides what it accepts. */
const WHOLE_ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** What the address check answers (packages/policy, AddressAnswer). */
type AddressAnswer =
  | "account"
  | "no_account"
  | "cannot_be_invited"
  | "test_person"
  | "test_people_only";
/** Where the check of the address in "Add a person" stands, and for which address. */
type AddressCheck =
  | { state: "idle" }
  | { state: "checking"; email: string }
  /**
   * `final`: the answer for that address, which asking again would not change. `refused`: an
   * invitation to that address would be refused (it cannot be invited, it is no test user of
   * a test proposal, or its person is on the proposal already): "Send invitation" is then
   * not available, and the answer is why.
   */
  | { state: "answered"; email: string; text: string; final: boolean; refused?: true };
const PLAIN_KEYS = [
  "title",
  "abstract",
  "trackKey",
  "topicKeys",
  "language",
  "participationMode",
] as const;

const formOf = (s: MySubmission): Form => ({
  title: s.title,
  abstract: s.abstract,
  trackKey: s.trackKey,
  topicKeys: [...s.topicKeys],
  language: s.language,
  participationMode: s.participationMode,
  fields: { ...s.fields },
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const fieldKeys = (a: Form, b: Form) => [
  ...new Set([...Object.keys(a.fields), ...Object.keys(b.fields)]),
];

/** The form paths ("title", "fields.url", …) whose values differ between two copies. */
function changedPaths(a: Form, b: Form): string[] {
  return [
    ...PLAIN_KEYS.filter((k) => !same(a[k], b[k])),
    ...fieldKeys(a, b)
      .filter((k) => !same(a.fields[k], b.fields[k]))
      .map((k) => `fields.${k}`),
  ];
}

function copyKey<K extends keyof Form>(to: Form, from: Form, key: K) {
  to[key] = from[key];
}

/** `onto` with every change that `edited` made relative to `from` applied on top of it. */
function reapply(onto: Form, from: Form, edited: Form): Form {
  const out: Form = { ...onto, topicKeys: [...onto.topicKeys], fields: { ...onto.fields } };
  for (const k of PLAIN_KEYS) if (!same(from[k], edited[k])) copyKey(out, edited, k);
  for (const k of fieldKeys(from, edited)) {
    if (same(from.fields[k], edited.fields[k])) continue;
    const v = edited.fields[k];
    if (v === undefined) delete out.fields[k];
    else out.fields[k] = v;
  }
  return out;
}

/** Where the browser keeps a proposal's unsaved changes (see unsaved.ts). */
const unsavedScope = (submissionId: string) => `submission:${submissionId}`;

/** The changed values by form path, as the browser keeps them. A cleared field is null. */
function unsavedOf(form: Form, changed: Iterable<string>): UnsavedValues {
  const out: UnsavedValues = {};
  for (const path of changed) {
    out[path] = path.startsWith("fields.")
      ? (form.fields[path.slice("fields.".length)] ?? null)
      : form[path as (typeof PLAIN_KEYS)[number]];
  }
  return out;
}

/** The same page in any interface language ("/es/s/1" and "/en/s/1" are one page). */
const withoutLang = (pathname: string) => pathname.replace(/^\/[a-z]{2}(?=\/|$)/, "");

export function SubmissionPage() {
  const { id = "" } = useParams();
  const { t } = useT();
  const [sub, setSub] = useState<MySubmission | ChairSubmission | ReviewerSubmission | null>(null);
  const [conf, setConf] = useState<ConfInfo | null>(null);
  // The page belongs to the proposal's conference: a practice conference says so here too.
  useScreenOf(conf?.slug, conf?.practice);
  const [me, setMe] = useState<Profile | null>(null);
  /** The person looking is a chair of the proposal's conference: its reviewers are theirs. */
  const [chairs, setChairs] = useState(false);
  /** They also hold the reviewer's role there: a chair may be one of a proposal's reviewers. */
  const [reviewsHere, setReviewsHere] = useState(false);
  const [missing, setMissing] = useState(false);
  /** Nobody is signed in: the page has the sign-in form on it, and nothing else. */
  const [signedOut, setSignedOut] = useState(false);

  const load = useCallback(async () => {
    const [s, k, m] = await Promise.all([
      api<MySubmission | ChairSubmission | ReviewerSubmission>(`/api/submissions/${id}`),
      api<ConfInfo>(`/api/submissions/${id}/conference`),
      api<Me>("/api/me"),
    ]);
    // Decided by who is signed in, before anything that was answered about the proposal is
    // looked at: someone who is not signed in is shown the same page for every address, one
    // that names a proposal or one that names nothing, and so learns nothing about any.
    if (nobodySignedIn(m)) {
      setSignedOut(true);
      return;
    }
    setSignedOut(false);
    if (!s.ok || !k.ok) {
      // Deleted elsewhere: what was left unsaved for it in this browser goes too.
      if (!s.ok && s.status === 404 && m.ok && m.data.kind === "person" && m.data.person) {
        clearUnsaved(browserStore(), m.data.person.id, unsavedScope(id));
        // And what a reviewer left unsaved for a proposal that is no longer theirs to read.
        clearUnsaved(browserStore(), m.data.person.id, reviewScope(id));
        // And what they had typed into the cards of its people: theirs or, as its owner,
        // anyone's. The proposal was deleted, or they were removed from it.
        sweepEntryTexts(m.data.person.id, id, []);
        // And what they wrote about a picture they had not added yet.
        sweepPictureTexts(m.data.person.id, id);
      }
      setMissing(true);
      return;
    }
    setMissing(false);
    // Read as a chair, as a reviewer or as someone invited: no card on it is theirs to
    // change, and what they typed into one while it was goes (the owner's and a co-author's
    // pages say which cards are theirs: People, ReadOnly).
    if (s.data.view !== "submitter" && m.ok && m.data.kind === "person" && m.data.person) {
      sweepEntryTexts(m.data.person.id, id, []);
    }
    setSub(s.data);
    setConf({ ...k.data, test: "test" in s.data && s.data.test === true });
    setMe(m.ok && m.data.kind === "person" ? m.data.person : null);
    // The chair and admin roles and site admins are one group; a track chair is not of it.
    setChairs(
      m.ok &&
        m.data.kind === "person" &&
        (m.data.siteAdmin ||
          m.data.roles.some(
            (r) => r.conference === k.data.slug && (r.role === "admin" || r.role === "chair"),
          )),
    );
    setReviewsHere(
      m.ok &&
        m.data.kind === "person" &&
        m.data.roles.some((r) => r.conference === k.data.slug && r.role === "reviewer"),
    );
  }, [id]);

  useEffect(() => {
    setSub(null);
    setMissing(false);
    setSignedOut(false);
    load();
  }, [load]);

  if (signedOut) return <SignInHere title={t("editSignedOutTitle")} why={t("editNeedSignIn")} />;
  if (missing) return <PageHeading>{t("editNotFound")}</PageHeading>;
  if (!sub || !conf) return <p role="status">{t("loading")}</p>;
  // A reviewer is given less than everyone else (no people, in anonymized review): its own view.
  if (sub.view === "reviewer") {
    return (
      <ReviewerProposal key={sub.id} sub={sub} config={conf.config} personId={me?.id ?? null} />
    );
  }
  // A chair reads the whole proposal: what the exports hold, on one page.
  if (sub.view === "chair") {
    return (
      <ChairProposal
        key={sub.id}
        sub={sub}
        slug={conf.slug}
        phase={conf.phase}
        config={conf.config}
        managesReviewers={chairs}
        reviewsHere={reviewsHere}
        personId={me?.id ?? null}
      />
    );
  }
  const isOwner = me !== null && sub.ownerPersonId === me.id;
  // A new copy from the server (another proposal, or a reload) starts a fresh editor.
  return isOwner ? (
    <Editor key={`${sub.id}:${sub.version}`} initial={sub} conf={conf} account={me} onGone={load} />
  ) : (
    <ReadOnly
      key={sub.id}
      sub={sub}
      conf={conf}
      personId={me?.id ?? null}
      needsName={!me?.displayName?.trim()}
      onChanged={load}
      onSaved={setSub}
    />
  );
}

function Deadline({ config, open }: { config: ConferenceConfig; open: boolean }) {
  const { lang, t } = useT();
  // Display only: whether the call is open is the server's answer (`open`), never this clock.
  const close = Date.parse(config.deadlines.submissionsClose);
  const hours = open ? Math.floor((close - Date.now()) / 3_600_000) : -1;
  // As the call states it, then on the visitor's own clock where that says something else.
  const at = deadlineText(config.deadlines.submissionsClose, lang, config.timezone, t);
  const own = ownTime(config.deadlines.submissionsClose, lang, config.timezone);
  // The second time says whose clock it is on: it may show the very hour the first does.
  const mine = own ? ` · ${t("editDeadlineYours", { when: own })}` : "";
  // Once that day has passed the line says so, in the past tense.
  const past = !open && Date.now() >= close;
  return (
    <p className="meta">
      {hours >= 0 && hours < 72 ? `${t("editDeadlineSoon", { hours })} ` : ""}
      {t(past ? "editDeadlinePast" : "editDeadline", { date: `${at}${mine}` })}
    </p>
  );
}

/**
 * Live self-identification hints, computed in the browser from what the owner already sees:
 * what the proposal says of each person (their entry), and the owner's own account, whose
 * name the entry may no longer be. Nobody else's account is known here, and none is sent for
 * this: the server looks for those when the text is saved (identityHints in packages/policy),
 * and its findings are on this page as soon as it is.
 */
function useLiveSelfId(
  form: Form,
  sub: MySubmission,
  config: ConferenceConfig,
  account: Profile | null,
) {
  const [found, setFound] = useState<SelfIdFinding[]>([]);
  useEffect(() => {
    const handle = setTimeout(() => {
      if (effectiveBlindMode(config, sub.typeKey) !== "double") return setFound([]);
      const type = config.submissionTypes.find((x) => x.key === sub.typeKey);
      const texts = [
        { path: "title", text: form.title },
        { path: "abstract", text: form.abstract },
        ...(type?.fields ?? [])
          .filter((f) => !f.identifying && typeof form.fields[f.key] === "string")
          .map((f) => ({ path: `fields.${f.key}`, text: String(form.fields[f.key]) })),
      ];
      const people: IdentityHint[] = sub.contributors.map((c) => ({
        displayName: c.displayName,
        affiliation: c.affiliation,
        email: c.email ?? "",
        orcid: null,
      }));
      if (account) {
        people.push({
          displayName: account.displayName,
          affiliation: account.affiliation,
          email: account.email,
          orcid: account.orcid,
        });
      }
      setFound(selfIdentificationWarnings(texts, people).map(({ path, kind }) => ({ path, kind })));
    }, 800);
    return () => clearTimeout(handle);
  }, [form, sub, config, account]);
  return found;
}

function SelfIdPanel({ warnings }: { warnings: SelfIdFinding[] }) {
  const { t } = useT();
  const unique = [...new Map(warnings.map((w) => [`${w.path}|${w.kind}`, w])).values()];
  return (
    <div aria-live="polite">
      {unique.length > 0 && (
        <div className="notice">
          <p>
            <strong>{t("selfIdTitle")}</strong> {t("selfIdIntro")}
          </p>
          <ul>
            {unique.map((w) => {
              const where =
                w.path === "title"
                  ? t("selfIdWhere_title")
                  : w.path === "abstract"
                    ? t("selfIdWhere_abstract")
                    : t("selfIdWhere_field");
              return <li key={`${w.path}|${w.kind}`}>{t(selfIdKey(w.kind), { where })}</li>;
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function WordCount({
  text,
  lang,
  min,
  max,
  id,
}: {
  text: string;
  lang: string;
  /** The format's minimum length, when it has one. */
  min: number | undefined;
  max: number;
  id: string;
}) {
  const { t } = useT();
  const n = countWords(text, lang);
  // With no minimum there is nothing to be under: an empty abstract is simply not there yet.
  const state = hasMinimum(min) && n < min ? "under" : n > max ? "over" : "ok";
  const label =
    state === "over"
      ? t("editWordsOver", { count: n, max })
      : !hasMinimum(min)
        ? t("editWordsMax", { count: n, max })
        : state === "under"
          ? t("editWordsUnder", { count: n, min })
          : t("editWords", { count: n, min, max });
  // Announced only when the count crosses a limit, not on every keystroke.
  const previous = useRef(state);
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    if (previous.current !== state) {
      previous.current = state;
      setAnnouncement(label);
    }
  }, [state, label]);
  return (
    <>
      <p id={id} className={`word-count ${state}`}>
        {label}
      </p>
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>
    </>
  );
}

function FieldInput({
  field,
  value,
  onChange,
  lang,
  config,
  issues,
}: {
  field: CustomField;
  value: unknown;
  onChange: (v: string | string[] | boolean | number | undefined) => void;
  lang: string;
  config: ConferenceConfig;
  issues: Issue[];
}) {
  const { t } = useT();
  const path = `fields.${field.key}`;
  const id = fieldId(path);
  const label = (
    <>
      <Localized text={field.label} fallback={config.defaultLanguage} />
      {field.required ? " *" : ""}
    </>
  );
  const help = field.help ? (
    <p className="meta" id={`${id}-help`}>
      <Localized text={field.help} fallback={config.defaultLanguage} />
    </p>
  ) : null;
  const aria = describedBy(path, issues, field.help ? `${id}-help` : "");
  // A question that takes terms (spec 08, §1.3): typed, with suggestions.
  if (field.kind === "text" && field.open) {
    return (
      <TermsInput
        id={id}
        legend={label}
        help={help}
        describedBy={aria}
        value={typeof value === "string" ? value : ""}
        suggestions={field.open.suggestions}
        onChange={onChange}
      >
        <FieldError path={path} issues={issues} />
      </TermsInput>
    );
  }
  switch (field.kind) {
    case "longtext":
      return (
        <div className="stack">
          <label htmlFor={id}>{label}</label>
          {help}
          <textarea
            id={id}
            rows={5}
            value={String(value ?? "")}
            onChange={(e) => onChange(e.target.value)}
            aria-describedby={aria}
          />
          {field.maxWords && (
            <p className="meta">
              {t("editWordsMax", {
                count: countWords(String(value ?? ""), lang),
                max: field.maxWords,
              })}
            </p>
          )}
          <FieldError path={path} issues={issues} />
        </div>
      );
    case "boolean":
      return (
        <div className="stack">
          <label className="choice">
            <input
              id={id}
              type="checkbox"
              checked={value === true}
              onChange={(e) => onChange(e.target.checked)}
              aria-describedby={aria}
            />
            <span>{label}</span>
          </label>
          {help}
          <FieldError path={path} issues={issues} />
        </div>
      );
    case "select":
      return (
        <div className="stack">
          <label htmlFor={id}>{label}</label>
          {help}
          <select
            id={id}
            value={String(value ?? "")}
            onChange={(e) => onChange(e.target.value || undefined)}
            aria-describedby={aria}
          >
            <option value="">{t("editNone")}</option>
            {(field.options ?? []).map((o) => (
              <option key={o.key} value={o.key}>
                {localize(o.label, lang, config.defaultLanguage)}
              </option>
            ))}
          </select>
          <FieldError path={path} issues={issues} />
        </div>
      );
    case "multiselect": {
      const chosen = Array.isArray(value) ? value : [];
      // A long list, or one whose terms have definitions (spec 08): what is chosen, and a
      // box that finds the rest. A short list of plain options stays the checkboxes it was.
      const options = field.options ?? [];
      if (options.length > LONG_LIST || options.some((o) => o.description)) {
        return (
          <TermChoice
            id={id}
            legend={label}
            help={help}
            describedBy={aria}
            options={options.map((o) => ({
              key: o.key,
              label: localize(o.label, lang, config.defaultLanguage),
              description: o.description
                ? localize(o.description, lang, config.defaultLanguage)
                : undefined,
            }))}
            chosen={chosen}
            onChange={onChange}
          >
            <FieldError path={path} issues={issues} />
          </TermChoice>
        );
      }
      return (
        <fieldset id={id} tabIndex={-1} aria-describedby={aria}>
          <legend>{label}</legend>
          {help}
          {(field.options ?? []).map((o) => (
            <label key={o.key} className="choice">
              <input
                type="checkbox"
                checked={chosen.includes(o.key)}
                onChange={(e) =>
                  onChange(
                    e.target.checked ? [...chosen, o.key] : chosen.filter((x) => x !== o.key),
                  )
                }
              />
              <span>{localize(o.label, lang, config.defaultLanguage)}</span>
            </label>
          ))}
          <FieldError path={path} issues={issues} />
        </fieldset>
      );
    }
    default:
      return (
        <div className="stack">
          <label htmlFor={id}>{label}</label>
          {help}
          <input
            id={id}
            type={field.kind === "url" ? "url" : field.kind === "number" ? "number" : "text"}
            inputMode={
              field.kind === "url"
                ? "url"
                : field.kind === "number"
                  ? field.integer
                    ? "numeric"
                    : "decimal"
                  : undefined
            }
            min={field.kind === "number" ? numberLimits(field).min : undefined}
            max={field.kind === "number" ? numberLimits(field).max : undefined}
            step={field.kind === "number" ? numberLimits(field).step : undefined}
            value={String(value ?? "")}
            onChange={(e) =>
              onChange(
                field.kind === "number"
                  ? e.target.value === ""
                    ? undefined
                    : Number(e.target.value)
                  : e.target.value,
              )
            }
            aria-describedby={aria}
          />
          <FieldError path={path} issues={issues} />
        </div>
      );
  }
}

function Editor({
  initial,
  conf,
  account,
  onGone,
}: {
  initial: MySubmission;
  conf: ConfInfo;
  /** The owner's own account: the live check looks for its name in the text too. */
  account: Profile | null;
  /** The proposal can no longer be read (deleted, or access lost): let the page say so. */
  onGone: () => void;
}) {
  const { lang, t } = useT();
  const navigate = useNavigate();
  const config = conf.config;
  const [sub, setSub] = useState(initial);
  const type = config.submissionTypes.find((x) => x.key === sub.typeKey) as
    | SubmissionType
    | undefined;
  const editable = openFor(conf) && (sub.status === "draft" || sub.status === "submitted");
  /** A decision on it was sent: accepted, on the waiting list, not accepted, or what follows. */
  const decided = !["draft", "submitted", "withdrawn"].includes(sub.status);
  // The editor is the owner's: their unsaved changes are kept in this browser under their id.
  const { found, keep, drop } = useUnsaved(initial.ownerPersonId, unsavedScope(initial.id));
  /** The form as the server last had it. Unsaved changes are the differences from it. */
  const [base, setBase] = useState<Form>(() => formOf(initial));
  /** Changes an earlier visit left unsaved in this browser, back on top of the server's copy. */
  const [restore] = useState(() => {
    if (!editable || !found) return null;
    const kept = withUnsaved(base, found.values, config, type);
    return changedPaths(base, kept).length > 0
      ? { form: kept, version: found.version, moved: found.version !== initial.version }
      : null;
  });
  const [form, setForm] = useState<Form>(() => restore?.form ?? base);
  /** Restored changes the owner has not saved or discarded yet; "moved": the server's copy is newer. */
  const [restored, setRestored] = useState<"same" | "moved" | null>(null);
  /** Restored onto a newer copy: the buffer keeps its old version until the owner has chosen. */
  const [heldVersion, setHeldVersion] = useState(restore?.moved ? restore.version : null);
  const [issues, setIssues] = useState<Issue[]>([]);
  /** The problems listed were found by "Submit": the list then says "before submitting". */
  const [onSubmit, setOnSubmit] = useState(false);
  /**
   * Another address was typed in "Add a person" since the problems were found: what was said
   * of the one before ("That person is already listed.") is not about it, and leaves the list.
   */
  const [retyped, setRetyped] = useState(false);
  const [message, setMessage] = useState("");
  const [stale, setStale] = useState(false);
  /**
   * A picture was refused because nobody is signed in any more: the sign-in form is on the
   * page, above the form, until its owner has signed in again.
   */
  const [sessionEnded, setSessionEnded] = useState(false);
  /** The server's check, with the version it describes. */
  const [check, setCheck] = useState<{ version: number; data: Check } | null>(null);
  const [agreed, setAgreed] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  /** Set just before navigating away on purpose (after deleting), so the guard lets it through. */
  const leaving = useRef(false);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const changed = useMemo(() => new Set(changedPaths(base, form)), [base, form]);
  const dirty = changed.size > 0;
  const unsaved = useMemo(() => unsavedOf(form, changed), [form, changed]);
  const live = useLiveSelfId(form, sub, config, account);

  // Said after the first render, so that the notice is announced. Changes made on an older
  // version get the same choice as a stale save: keep them on the latest version, or discard.
  useEffect(() => {
    if (!restore) return;
    setRestored(restore.moved ? "moved" : "same");
    if (restore.moved) setStale(true);
  }, [restore]);

  useEffect(() => {
    if (editable) keep(unsaved, heldVersion ?? sub.version);
  }, [keep, editable, unsaved, heldVersion, sub.version]);

  // Withdrawn work can no longer be edited: what was left unsaved goes with it.
  useEffect(() => {
    if (sub.status === "withdrawn") drop();
  }, [sub.status, drop]);

  const refreshCheck = useCallback(
    async (version: number) => {
      const r = await api<Check>(`/api/submissions/${initial.id}/check`);
      if (r.ok) setCheck({ version, data: r.data });
    },
    [initial.id],
  );
  useEffect(() => {
    refreshCheck(initial.version);
  }, [refreshCheck, initial.version]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // In-app navigation (header, footer and other links, the back button) asks before unsaved
  // changes are lost. Switching the interface language keeps the page, so it is not blocked.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      !leaving.current &&
      withoutLang(currentLocation.pathname) !== withoutLang(nextLocation.pathname),
  );
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm(t("editLeaveUnsaved"))) blocker.proceed();
    else blocker.reset();
  }, [blocker, t]);

  const exclusive: Exclusive = async (work) => {
    if (inFlight.current) return null;
    inFlight.current = true;
    setBusy(true);
    try {
      return await work();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  /** Apply a server answer: new state on success; issues, stale or an error otherwise. */
  function settle(res: ApiResult<MySubmission>, okMessage: string): MySubmission | null {
    if (res.ok) {
      setSub(res.data);
      setIssues([]);
      setMessage(okMessage);
      refreshCheck(res.data.version);
      return res.data;
    }
    if (res.error === "stale") setStale(true);
    else if (res.issues.length) otherIssues(res.issues);
    else setMessage(res.error === "call_closed" ? t("editClosed") : t("errorGeneric"));
    return null;
  }

  /**
   * Problems found by anything but "Submit": a save, an invitation, a role, a picture. The
   * list is then headed "Please fix the following:", since nothing is being submitted, and
   * what the status line said of an earlier step ("Saved.") does not stay beside them.
   */
  function otherIssues(found: Issue[]) {
    setOnSubmit(false);
    setRetyped(false);
    setIssues(found);
    if (found.length) setMessage("");
  }

  /** Save the form. Returns the saved submission, or null when the save did not happen. */
  async function persist(): Promise<MySubmission | null> {
    const sent = form;
    // Only the fields this format defines (the server refuses others, which no input here
    // shows), and never a files field: its pictures are saved one by one as they are added.
    const fields = type
      ? Object.fromEntries(
          Object.entries(sent.fields).filter(([k]) =>
            type.fields.some((f) => f.key === k && f.kind !== "files"),
          ),
        )
      : sent.fields;
    const res = await api<MySubmission>(`/api/submissions/${sub.id}`, {
      method: "PATCH",
      body: { version: sub.version, ...sent, fields },
    });
    const saved = settle(res, t("editSaved"));
    if (saved) {
      const fresh = formOf(saved);
      setBase(fresh);
      // Anything typed while the save was on its way stays as an unsaved change.
      setForm((current) => reapply(fresh, sent, current));
      setRestored(null);
    }
    return saved;
  }

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (stale) return;
    await exclusive(persist);
  }

  async function submit() {
    if (stale) return;
    await exclusive(async () => {
      let current = sub;
      if (dirty) {
        const saved = await persist();
        if (!saved) return;
        current = saved;
      }
      const res = await api<{ submission: MySubmission; check: Check }>(
        `/api/submissions/${current.id}/submit`,
        {
          method: "POST",
          body: {
            version: current.version,
            acceptedAgreements: config.agreements
              .filter((a) => agreed.has(a.key))
              .map((a) => ({ key: a.key, version: a.version })),
          },
        },
      );
      if (res.ok) {
        setSub(res.data.submission);
        setCheck({ version: res.data.submission.version, data: res.data.check });
        setIssues([]);
        setMessage(t("editSubmitted"));
      } else if (res.error === "stale") setStale(true);
      else if (res.issues.length) {
        setOnSubmit(true);
        setRetyped(false);
        setIssues(res.issues);
        setMessage("");
      } else setMessage(res.error === "call_closed" ? t("editClosed") : t("errorGeneric"));
    });
  }

  async function simple(path: string, okMessage: string, confirmText?: string) {
    if (stale) return;
    if (confirmText && !window.confirm(confirmText)) return;
    await exclusive(async () =>
      settle(
        await api<MySubmission>(`/api/submissions/${sub.id}${path}`, {
          method: "POST",
          body: { version: sub.version },
        }),
        okMessage,
      ),
    );
  }

  async function remove() {
    if (stale || !window.confirm(t("editDeleteConfirm"))) return;
    await exclusive(async () => {
      const res = await api(`/api/submissions/${sub.id}`, {
        method: "DELETE",
        body: { version: sub.version },
      });
      if (res.ok) {
        drop();
        // And what was typed into the cards of its people.
        sweepEntryTexts(sub.ownerPersonId, sub.id, []);
        leaving.current = true;
        navigate(`/${lang}/my`);
      } else if (res.error === "stale") setStale(true);
      else setMessage(res.error === "call_closed" ? t("editClosed") : t("errorGeneric"));
    });
  }

  /**
   * After a stale answer: load the server's copy. With `keep`, the owner's unsaved changes are
   * applied on top of it (theirs win where both changed); otherwise they are dropped.
   */
  async function reload(keep: boolean) {
    await exclusive(async () => {
      const res = await api<MySubmission>(`/api/submissions/${sub.id}`);
      if (!res.ok) {
        if (res.status === 404) onGone();
        else setMessage(res.status === 0 ? t("verifyNetwork") : t("errorGeneric"));
        return;
      }
      const fresh = formOf(res.data);
      const kept = keep && dirty;
      // Functional, so anything typed while the copy was loading is kept too.
      setForm((current) => (keep ? reapply(fresh, base, current) : fresh));
      setBase(fresh);
      setSub(res.data);
      setStale(false);
      setRestored(null);
      setHeldVersion(null);
      setIssues([]);
      setMessage(kept ? t("editReloadedKept") : t("editReloaded"));
      refreshCheck(res.data.version);
      statusRef.current?.focus();
    });
  }

  /** Back to the saved version. The notice goes away: focus moves to the line that says so. */
  function discardRestored() {
    setForm(base);
    setRestored(null);
    setMessage(t("unsavedDiscarded"));
    statusRef.current?.focus();
  }

  const abstractMin = type?.abstract.minWords;
  const abstractMax = type?.abstract.maxWords ?? 0;
  const allAgreed = config.agreements.every((a) => agreed.has(a.key));
  const cap =
    sub.status === "withdrawn" || sub.status === "rejected" ? null : check?.data.presenterCap;
  const capOver = cap ? cap.count > cap.max : false;
  // Server findings describe the saved text: drop them for text changed since (live hints cover it).
  const serverSelfId =
    check && check.version === sub.version
      ? check.data.selfIdentification.filter((w) => !changed.has(w.path))
      : [];
  const longBios = (check?.data.longBios?.length ?? 0) > 0 ? config.rules.bio?.maxWords : undefined;
  const locked = busy || stale;
  // The list of problems names the lead as the format does ("Lead artist"). One list for as
  // long as the problems are the same, so that it takes the focus once.
  // And an answer of the wrong kind is told what kind its question takes (a link, a number).
  const shownIssues = useMemo(
    () =>
      withFieldKinds(
        withLeadName(
          retyped ? issues.filter((i) => i.path !== "email") : issues,
          lang,
          config.defaultLanguage,
          type,
        ),
        type?.fields,
      ),
    [issues, retyped, lang, config.defaultLanguage, type],
  );
  // And an issue about a question by that question's label, as the form shows it: two answers
  // that are both missing are otherwise two lines of the same words. A question of the
  // format's own form and the abstract by the labels the configuration gives them, the
  // questions every format has (how the person takes part, the language, the track, the
  // topics) by the page's own.
  const question = (path: string, issue: Issue) => {
    const label = questionLabel(path, type?.fields, type?.abstract.label);
    if (label) return <Localized text={label} fallback={config.defaultLanguage} />;
    const key = baseQuestionKey(issue);
    return key && beforeColon(t(key));
  };

  return (
    <article className="editor" data-dressed={dressedAs(config.slug)}>
      <PageHeading title={sub.title || t("editUntitled")}>
        {sub.title || t("editUntitled")}
      </PageHeading>
      <p>
        <StatusBadge status={sub.status} />{" "}
        <Localized text={config.title} fallback={config.defaultLanguage} />
        {type && (
          <>
            {" · "}
            <Localized text={type.name} fallback={config.defaultLanguage} />
          </>
        )}
      </p>
      <Deadline config={config} open={openFor(conf)} />
      {!editable && (
        <p className="notice">
          {/* This is the owner's own page: a proposal they withdrew is said to be that, and
              not that only its owner can edit it. */}
          {decided
            ? t("editDecided")
            : sub.status === "withdrawn"
              ? t("editWithdrawn")
              : openFor(conf)
                ? t("editReadOnly")
                : t("editClosed")}
        </p>
      )}
      {/* Once the chairs have sent the decision: what was decided, and the reviewers' comments. */}
      <AuthorDecisionSection submissionId={sub.id} status={sub.status} />
      {stale && (
        <StalePanel
          dirty={dirty}
          restored={restored === "moved"}
          busy={busy}
          onKeep={() => reload(true)}
          onDiscard={() => reload(false)}
        />
      )}
      {sessionEnded && (
        <SessionEnded ownerPersonId={sub.ownerPersonId} onBack={() => setSessionEnded(false)} />
      )}
      <RestoredNotice
        shown={restored === "same" && dirty && !stale}
        disabled={busy}
        onDiscard={discardRestored}
      />
      <p className="status-line" role="status" tabIndex={-1} ref={statusRef}>
        {message}
      </p>
      <ErrorSummary
        issues={shownIssues}
        title={t(onSubmit ? "editErrors" : "formErrors")}
        where={question}
        // A line that leaves the list (retyped) is no new list: the focus stays in the field.
        focusOn={issues}
      />

      <form onSubmit={save} className="stack wide" noValidate>
        <label htmlFor={fieldId("title")}>{t("editTitleLabel")}</label>
        <input
          id={fieldId("title")}
          value={form.title}
          maxLength={300}
          disabled={!editable}
          onChange={(e) => set("title", e.target.value)}
          aria-describedby={describedBy("title", issues)}
        />
        <FieldError path="title" issues={issues} />

        <label htmlFor={fieldId("abstract")}>
          {type ? (
            <Localized text={type.abstract.label} fallback={config.defaultLanguage} />
          ) : (
            "Abstract"
          )}
        </label>
        <textarea
          id={fieldId("abstract")}
          rows={12}
          value={form.abstract}
          disabled={!editable}
          onChange={(e) => set("abstract", e.target.value)}
          aria-describedby={describedBy("abstract", issues, "abstract-count")}
        />
        <WordCount
          text={form.abstract}
          lang={form.language}
          min={abstractMin}
          max={abstractMax}
          id="abstract-count"
        />
        <FieldError path="abstract" issues={issues} />
        <SelfIdPanel warnings={[...live, ...serverSelfId]} />

        <label htmlFor={fieldId("language")}>{t("editLanguage")}</label>
        <select
          id={fieldId("language")}
          value={form.language}
          disabled={!editable}
          onChange={(e) => set("language", e.target.value)}
        >
          {config.languages.map((l) => (
            <option key={l} value={l} lang={l}>
              {LANG_NAMES[l as keyof typeof LANG_NAMES] ?? l}
            </option>
          ))}
        </select>

        {showsControl("participationMode", config, type) && (
          <fieldset id={fieldId("participationMode")} tabIndex={-1} disabled={!editable}>
            <legend>{t("startMode")}</legend>
            {(["in_person", "online", "undecided"] as const).map((m) => (
              <label key={m} className="choice">
                <input
                  type="radio"
                  name="mode"
                  checked={form.participationMode === m}
                  onChange={() => set("participationMode", m)}
                />
                <span>{t(modeKey(m))}</span>
              </label>
            ))}
            <FieldError path="participationMode" issues={issues} />
          </fieldset>
        )}

        {showsControl("trackKey", config, type) && (
          <>
            <label htmlFor={fieldId("trackKey")}>{t("editTrack")}</label>
            <select
              id={fieldId("trackKey")}
              value={form.trackKey ?? ""}
              disabled={!editable}
              onChange={(e) => set("trackKey", e.target.value || null)}
            >
              <option value="">{t("editNone")}</option>
              {config.tracks.map((x) => (
                <option key={x.key} value={x.key}>
                  {localize(x.name, lang, config.defaultLanguage)}
                </option>
              ))}
            </select>
          </>
        )}

        {showsControl("topicKeys", config, type) && (
          <fieldset id={fieldId("topicKeys")} tabIndex={-1} disabled={!editable}>
            <legend>{t("editTopics")}</legend>
            {config.topics.map((x) => (
              <label key={x.key} className="choice">
                <input
                  type="checkbox"
                  checked={form.topicKeys.includes(x.key)}
                  onChange={(e) =>
                    set(
                      "topicKeys",
                      e.target.checked
                        ? [...form.topicKeys, x.key]
                        : form.topicKeys.filter((k) => k !== x.key),
                    )
                  }
                />
                <span>{localize(x.label, lang, config.defaultLanguage)}</span>
              </label>
            ))}
          </fieldset>
        )}

        {(() => {
          const question = (f: CustomField) =>
            f.kind === "files" ? (
              // Pictures (spec 05, §1.5): each is saved when it is added, on its own. What is
              // typed in the rest of the form stays as it is, whatever becomes of an upload.
              <FilesField
                key={f.key}
                field={f}
                config={config}
                sub={sub}
                anonymized={effectiveBlindMode(config, sub.typeKey) === "double"}
                editable={editable}
                locked={locked}
                run={exclusive}
                issues={issues}
                onChange={(s) => {
                  setSub(s);
                  refreshCheck(s.version);
                }}
                onIssues={otherIssues}
                onStale={() => setStale(true)}
                sessionEnded={sessionEnded}
                onSessionEnded={() => setSessionEnded(true)}
              />
            ) : (
              <fieldset key={f.key} className="plain" disabled={!editable}>
                <FieldInput
                  field={f}
                  value={form.fields[f.key]}
                  lang={form.language}
                  config={config}
                  issues={shownIssues}
                  onChange={(v) => {
                    const next = { ...form.fields };
                    if (v === undefined || v === "") delete next[f.key];
                    else next[f.key] = v;
                    set("fields", next);
                  }}
                />
              </fieldset>
            );
          const fields = type?.fields ?? [];
          // What the format asks about the work in the archive's terms (spec 08) is a part
          // of its own, after the format's other questions: every question in it optional.
          const about = fields.filter((f) => f.elms);
          return (
            <>
              {fields.filter((f) => !f.elms).map(question)}
              {about.length > 0 && (
                <section aria-labelledby="about-work" className="stack wide about-work">
                  <h2 id="about-work">{t("aboutWorkTitle")}</h2>
                  <p className="guidelines">{t("aboutWorkIntro")}</p>
                  {about.map(question)}
                </section>
              )}
            </>
          );
        })()}

        {editable && (
          <button type="submit" disabled={locked || !dirty}>
            {sub.status === "draft" ? t("editSaveDraft") : t("editSaveChanges")}
          </button>
        )}
        {dirty && <p className="meta">{t("editUnsaved")}</p>}
      </form>

      <People
        sub={sub}
        config={config}
        type={type}
        editable={editable}
        locked={locked}
        run={exclusive}
        onChange={(s) => {
          setSub(s);
          refreshCheck(s.version);
        }}
        onIssues={otherIssues}
        // Another address is being typed: what was said of the one before ("That person is
        // already listed.") is not about it.
        onAddressTyped={() => setRetyped(true)}
        onStale={() => setStale(true)}
      />

      {cap && (
        <p className={capOver ? "notice" : "meta"}>
          {sub.status === "draft"
            ? t(capOver ? "capOverDraft" : "capNoteDraft", cap)
            : t(capOver ? "capOver" : "capNote", cap)}
        </p>
      )}
      {check && check.data.missingBios.length > 0 && <p className="meta">{t("missingBios")}</p>}
      {longBios !== undefined && <p className="meta">{t("longBios", { max: longBios })}</p>}

      {editable && sub.status === "draft" && (
        <section aria-labelledby="submit-heading" className="stack wide">
          <h2 id="submit-heading">{t("editSubmit")}</h2>
          {config.agreements.length > 0 && (
            <fieldset id={fieldId("agreements")} tabIndex={-1}>
              <legend>{t("editAgreements")}</legend>
              {config.agreements.map((a) => (
                <div key={a.key} className="agreement">
                  <label className="choice">
                    <input
                      type="checkbox"
                      checked={agreed.has(a.key)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setAgreed((prev) => {
                          const next = new Set(prev);
                          if (checked) next.add(a.key);
                          else next.delete(a.key);
                          return next;
                        });
                      }}
                    />
                    <span>
                      {t("editAgree", { title: localize(a.title, lang, config.defaultLanguage) })}
                    </span>
                  </label>
                  {a.text && (
                    <p className="meta">{localize(a.text, lang, config.defaultLanguage)}</p>
                  )}
                  {a.url && (
                    <a className="block-link" href={a.url} target="_blank" rel="noreferrer">
                      {t("editRead")}
                    </a>
                  )}
                </div>
              ))}
            </fieldset>
          )}
          <button type="button" disabled={locked || !allAgreed} onClick={submit}>
            {t("editSubmit")}
          </button>
          <button type="button" className="secondary" disabled={locked} onClick={remove}>
            {t("editDelete")}
          </button>
        </section>
      )}
      {editable && sub.status === "submitted" && (
        <div className="actions">
          <button
            type="button"
            className="secondary"
            disabled={locked}
            onClick={() => simple("/unsubmit", t("editSaved"))}
          >
            {t("editUnsubmit")}
          </button>
        </div>
      )}
      {/* An accepted proposal, and one on the waiting list, are withdrawn by writing too. */}
      {(sub.status === "accepted" || sub.status === "waitlisted") && (
        <p className="meta">{t("editWithdrawOver", { email: config.contactEmail })}</p>
      )}
      {sub.status === "submitted" &&
        // Withdrawing follows the phase alone (spec 02, §1.3): past it, a button would only fail.
        (conf.test || canWithdrawIn(conf.phase) ? (
          <div className="actions">
            <button
              type="button"
              className="danger"
              disabled={locked}
              onClick={() => simple("/withdraw", t("status_withdrawn"), t("editWithdrawConfirm"))}
            >
              {t("editWithdraw")}
            </button>
          </div>
        ) : (
          <p className="meta">{t("editWithdrawOver", { email: config.contactEmail })}</p>
        ))}
      <p>
        <Link className="block-link" to={`/${lang}/my`}>
          {t("navMySubmissions")}
        </Link>
      </p>
    </article>
  );
}

/**
 * Shown when a save or action was refused as stale. The form and its unsaved text stay. Also
 * shown when the page opens with unsaved changes from this browser (`restored`) that were made
 * on an older version: nothing was tapped then, so the panel is announced but takes no focus.
 */
function StalePanel({
  dirty,
  restored,
  busy,
  onKeep,
  onDiscard,
}: {
  dirty: boolean;
  restored: boolean;
  busy: boolean;
  onKeep: () => void;
  onDiscard: () => void;
}) {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const takesFocus = useRef(!restored);
  useEffect(() => {
    if (takesFocus.current) ref.current?.focus();
  }, []);
  return (
    <div className="notice stack wide" tabIndex={-1} ref={ref}>
      <p role="alert">
        {restored ? `${t("unsavedRestoredStale")} ` : ""}
        {t("editStale")} {dirty ? t("editStaleDirty") : ""}
      </p>
      {dirty ? (
        <>
          <button type="button" disabled={busy} onClick={onKeep}>
            {t("editStaleKeep")}
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={onDiscard}>
            {t("editStaleDiscard")}
          </button>
        </>
      ) : (
        <button type="button" disabled={busy} onClick={onDiscard}>
          {t("editReload")}
        </button>
      )}
    </div>
  );
}

/**
 * The people on a proposal, for its owner (spec 05, §1.1 to §1.3): how many are on it of how
 * many its format needs, "Add a person" near the top, and each person with their role under
 * the format's own name.
 */
function People({
  sub,
  config,
  type,
  editable,
  locked,
  run,
  onChange,
  onIssues,
  onAddressTyped,
  onStale,
}: {
  sub: MySubmission;
  config: ConferenceConfig;
  /** The proposal's format, if the call still has it. */
  type: SubmissionType | undefined;
  editable: boolean;
  /** A request is pending or the copy is stale: controls stay focusable but do nothing. */
  locked: boolean;
  run: Exclusive;
  onChange: (s: MySubmission) => void;
  onIssues: (i: Issue[]) => void;
  /** The address in "Add a person" was changed: a problem said of the one before is over. */
  onAddressTyped: () => void;
  onStale: () => void;
}) {
  const { lang, t } = useT();
  // The owner is the one looking: their own unsaved text is kept in this browser under their id.
  const viewerId = sub.ownerPersonId;
  /** "Add a person" was pressed: its form is open under the button. */
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [affiliation, setAffiliation] = useState("");
  const [chosenRole, setChosenRole] = useState<InviteRole | null>(null);
  const [inviteLang, setInviteLang] = useState<"en" | "es" | "pt">(lang);
  const [status, setStatus] = useState("");
  const [address, setAddress] = useState<AddressCheck>({ state: "idle" });
  const emailRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  /** The address the field holds now: an answer about any other is about nothing on the page. */
  const typed = useRef("");
  /** The check that is on its way, so that one address is asked about once. */
  const asking = useRef<{ address: string } | null>(null);
  /** Counts the times the form was closed: an answer for a form that has gone is dropped. */
  const closed = useRef(0);
  /**
   * A press began on a button that ends a stay in the address field without a question:
   * "Send invitation" (the address is on its way), or one that closes the form. A press begins
   * before the field loses the focus, whether or not the browser gives the button the focus.
   */
  const pressed = useRef(false);
  // Every press begins as a press on nothing in particular; those buttons note theirs after
  // this (their handlers run later). So a press that was begun on one of them and let go
  // elsewhere does not outlast the next press.
  useEffect(() => {
    const begin = () => {
      pressed.current = false;
    };
    document.addEventListener("pointerdown", begin, true);
    return () => document.removeEventListener("pointerdown", begin, true);
  }, []);
  const people = useMemo(
    () => [...sub.contributors].sort((a, b) => a.position - b.position),
    [sub.contributors],
  );
  // aria-disabled rather than disabled, so focus stays on the control that was used.
  const lockedAttr = locked ? ("true" as const) : undefined;
  const role = (r: Role) => roleName(t, lang, config.defaultLanguage, type, r);
  // The roles are the format's own; nobody is invited as the lead.
  const invitable = invitableRoles(type);
  const inviteRole = chosenRole && invitable.includes(chosenRole) ? chosenRole : addedRole(type);
  const standing = type ? peopleStanding(t, type, people.length, sub.status !== "draft") : null;
  const capNote = capSentence(t, lang, config, type);
  const canAdd = editable && inviteRole !== null && (standing?.canAdd ?? true);

  // What the owner typed into a card and did not save goes when the card does, or when it is
  // no longer theirs to change: someone was removed (here or in another tab), declined or
  // left, or the proposal can no longer be changed (withdrawn, decided, the call closed).
  // Every time the page knows who is on the proposal, whatever else is kept for it is ended.
  const theirs = editable ? people.map((c) => c.personId).join(" ") : "";
  useEffect(() => {
    sweepEntryTexts(viewerId, sub.id, theirs ? theirs.split(" ") : []);
  }, [viewerId, sub.id, theirs]);

  // A form that cannot be shown is closed: it does not come back by itself when there is room
  // for someone again.
  useEffect(() => {
    if (!canAdd) setAdding(false);
  }, [canAdd]);

  // Opening the form puts something new under the button that was pressed: the address field
  // takes the focus, since the address is what is asked first.
  const opened = useRef(false);
  useEffect(() => {
    if (!adding || !opened.current) return;
    opened.current = false;
    emailRef.current?.focus();
  }, [adding]);

  function typeEmail(value: string) {
    if (value.trim() !== typed.current) onAddressTyped();
    setEmail(value);
    typed.current = value.trim();
    // What was said was about the address as it was: it does not describe another.
    setAddress((now) =>
      now.state !== "idle" && now.email !== value.trim() ? { state: "idle" } : now,
    );
  }

  /**
   * Asks whether an account uses the address in the field (spec 05, §1.3). Never while it is
   * typed: when the field is left (`asked` false), or when it is asked for, by the form's own
   * button or by Enter in the field. Leaving the field with half an address says nothing;
   * asking says what is needed.
   */
  async function checkAddress(asked: boolean) {
    const now = email.trim();
    if (!WHOLE_ADDRESS.test(now)) {
      if (asked) {
        setAddress({ state: "answered", email: now, text: t("addressCheckInvalid"), final: false });
      }
      return;
    }
    // Someone who is on the proposal already, the owner among them: the page knows it from
    // the people it lists, and says so without asking the server anything. It tells the owner
    // nothing they cannot already see: these are the addresses on their own page.
    const onIt = onProposal(people, now);
    if (onIt) {
      setAddress({
        state: "answered",
        email: now,
        text: t(
          onIt.isOwner
            ? "addressCheckYou"
            : onIt.status === "confirmed"
              ? "addressCheckConfirmed"
              : "addressCheckInvited",
        ),
        final: true,
        refused: true,
      });
      return;
    }
    // One address is asked about once: not again while its answer is on its way, and not again
    // once the server has answered. Asking for it asks again where the answer did not arrive.
    if (asking.current?.address === now) return;
    const answered = address.state === "answered" && address.email === now;
    if (answered && (address.final || !asked)) return;
    const mine = { address: now };
    const form = closed.current;
    asking.current = mine;
    setAddress({ state: "checking", email: now });
    const res = await api<{ answer: AddressAnswer }>(`/api/submissions/${sub.id}/address-check`, {
      method: "POST",
      body: { email: now },
    });
    if (asking.current === mine) asking.current = null;
    // The form was closed meanwhile, or the field has moved on (another address, or the
    // invitation went out and it is empty): the answer is about nothing on the page.
    if (closed.current !== form || typed.current !== now) return;
    // An address the invitation would be refused for: said in the refusal's own words, and
    // "Send invitation" is not available while it is the address in the field.
    const refused =
      res.ok && (res.data.answer === "cannot_be_invited" || res.data.answer === "test_people_only");
    const text = res.ok
      ? res.data.answer === "cannot_be_invited" || res.data.answer === "test_people_only"
        ? t(`issue_${res.data.answer}`)
        : t(`addressCheck_${res.data.answer}`)
      : res.error === "rate_limited"
        ? t("addressCheckLimited")
        : res.error === "call_closed"
          ? t("editClosed")
          : // An address the page took for whole and the server does not take for one.
            res.error === "invalid"
            ? t("signInInvalid")
            : t(res.status === 0 ? "verifyNetwork" : "errorGeneric");
    setAddress({
      state: "answered",
      email: now,
      text,
      final: res.ok,
      ...(refused ? { refused: true as const } : {}),
    });
  }

  /**
   * Leaving the address field asks, whichever way it is left: Tab, Shift+Tab, a tap or a click
   * on anything else. (Leaving it for "Check this address" asks too, and the press that follows
   * finds the address asked about.) Two ways out ask nothing:
   * - a press on "Send invitation", or on what closes the form: the address is on its way, or
   *   the form is going;
   * - another window or tab taking the focus: the field has not been left, and is where the
   *   person comes back to.
   */
  function leftEmail() {
    if (!document.hasFocus()) return;
    const ending = pressed.current;
    pressed.current = false;
    if (!ending) checkAddress(false);
  }

  /**
   * Enter in a text field of this form sends nothing: in the address field it asks what
   * "Check this address" asks, and in the others it does nothing. The invitation is sent by
   * its own button alone, pressed or with Enter while it has the focus.
   */
  function keyInForm(e: KeyboardEvent<HTMLFormElement>) {
    const inAddress = e.target === emailRef.current;
    // A key in the address field is no press on a button: what it leads to is a leave.
    if (inAddress) pressed.current = false;
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    if (!(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    if (inAddress) checkAddress(true);
  }

  /** Closes the form. Nothing is asked for it, and an answer still on its way is dropped. */
  function closeForm() {
    pressed.current = false;
    closed.current += 1;
    asking.current = null;
    setAddress({ state: "idle" });
    setAdding(false);
  }

  async function act(
    path: string,
    method: string,
    body: Record<string, unknown>,
    ok: string,
  ): Promise<boolean> {
    if (locked) return false;
    const done = await run(async () => {
      const res = await api<MySubmission>(`/api/submissions/${sub.id}${path}`, {
        method,
        body: { version: sub.version, ...body },
      });
      if (res.ok) {
        if (res.status !== 204 && res.data) onChange(res.data);
        setStatus(ok);
        onIssues([]);
      } else if (res.error === "stale") onStale();
      else if (res.issues.length) onIssues(res.issues);
      else
        setStatus(
          res.error === "rate_limited"
            ? t("signInRateLimited")
            : res.error === "call_closed"
              ? t("editClosed")
              : t("errorGeneric"),
        );
      return res.ok;
    });
    return done === true;
  }

  /** The answer for the address in the field says that an invitation to it would be refused. */
  const sendRefused =
    address.state === "answered" && address.refused === true && address.email === email.trim();

  async function invite() {
    pressed.current = false;
    if (!email.trim() || !inviteRole || sendRefused) return;
    const ok = await act(
      "/contributors",
      "POST",
      {
        email,
        role: inviteRole,
        lang: inviteLang,
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(affiliation.trim() ? { affiliation: affiliation.trim() } : {}),
      },
      t("editInviteSent"),
    );
    if (ok) {
      typeEmail("");
      setName("");
      setAffiliation("");
      if (type && people.length + 1 >= type.team.max) {
        // That was the last person the format takes: the form and its button go, and the
        // focus goes to the line that says the invitation was sent.
        setAdding(false);
        statusRef.current?.focus();
      } else {
        // "Send invitation" is disabled once the field is empty: focus goes back to the
        // field, ready for the next address, instead of being lost.
        emailRef.current?.focus();
      }
    }
  }

  /**
   * The card goes away: focus moves to the status line, which names who was removed. What was
   * typed into the card and not saved goes with it, a write that was waiting included: the
   * card's own form ends it, so that nothing is written after.
   */
  async function remove(c: Contributor, who: string) {
    const ok = await act(
      `/contributors/${c.personId}`,
      "DELETE",
      {},
      t("editRemoved", { name: who }),
    );
    if (!ok) return;
    dropEntryText(viewerId, sub.id, c.personId);
    statusRef.current?.focus();
  }

  return (
    <section aria-labelledby="people-heading" className="stack wide">
      <h2 id="people-heading">{t("editPeople")}</h2>
      {/* What each card is, and who can change it (spec 05, §1.4): one sentence. */}
      <p className="meta">{t(editable ? "entryGuideOwner" : "entryGuideClosed")}</p>
      {/* How many people are on it, of how many the format needs or takes: said plainly, and
          as a notice while there are too few to submit. */}
      {editable && standing && (
        <p id="people-standing" className={standing.blocks ? "notice" : undefined}>
          {standing.text}
        </p>
      )}
      {canAdd && (
        <p>
          <button
            type="button"
            ref={addRef}
            aria-expanded={adding}
            aria-controls="add-person"
            onPointerDown={() => {
              if (adding) pressed.current = true;
            }}
            onClick={() => {
              if (adding) return closeForm();
              opened.current = true;
              setAdding(true);
            }}
          >
            {t("editAddPerson")}
          </button>
        </p>
      )}
      {canAdd && adding && (
        <form
          id="add-person"
          // Nothing submits this form: the invitation is sent by its button (keyInForm).
          onSubmit={(e: FormEvent) => e.preventDefault()}
          onKeyDown={keyInForm}
          className="stack card"
          noValidate
        >
          <h3>{t("editAddPerson")}</h3>
          <p className="meta">{t("editAddPersonHow")}</p>
          <label htmlFor={fieldId("email")}>{t("editEmail")}</label>
          <input
            id={fieldId("email")}
            ref={emailRef}
            type="email"
            inputMode="email"
            autoComplete="off"
            value={email}
            onChange={(e) => typeEmail(e.target.value)}
            onFocus={() => {
              pressed.current = false;
            }}
            onBlur={leftEmail}
            aria-describedby="address-check"
          />
          <button type="button" className="secondary" onClick={() => checkAddress(true)}>
            {t("editCheckAddress")}
          </button>
          {/* The answer is words, and a live region that is there before it arrives. */}
          <p className="status-line" role="status" id="address-check">
            {address.state === "checking"
              ? t("addressChecking")
              : address.state === "answered"
                ? address.text
                : ""}
          </p>
          <label htmlFor="invite-name">{t("editName")}</label>
          <input id="invite-name" value={name} onChange={(e) => setName(e.target.value)} />
          <label htmlFor="invite-affiliation">{t("editAffiliation")}</label>
          <input
            id="invite-affiliation"
            value={affiliation}
            onChange={(e) => setAffiliation(e.target.value)}
          />
          <label htmlFor="invite-role">{t("editRole")}</label>
          <select
            id="invite-role"
            value={inviteRole ?? ""}
            onChange={(e) => setChosenRole(e.target.value as InviteRole)}
          >
            {invitable.map((r) => (
              <option key={r} value={r}>
                {role(r)}
              </option>
            ))}
          </select>
          <label htmlFor="invite-lang">{t("editInviteLang")}</label>
          <select
            id="invite-lang"
            value={inviteLang}
            onChange={(e) => setInviteLang(e.target.value as "en" | "es" | "pt")}
          >
            {(["en", "es", "pt"] as const).map((l) => (
              <option key={l} value={l} lang={l}>
                {LANG_NAMES[l]}
              </option>
            ))}
          </select>
          {/* Not available while the address in the field is one the invitation would be
              refused for: the answer above says why, and is what the button is described by.
              aria-disabled, so that it keeps its place and the focus. */}
          <button
            type="button"
            disabled={!email.trim()}
            aria-disabled={sendRefused ? "true" : lockedAttr}
            aria-describedby={sendRefused ? "address-check" : undefined}
            onPointerDown={() => {
              pressed.current = true;
            }}
            onClick={invite}
          >
            {t("editInviteSend")}
          </button>
          <button
            type="button"
            className="secondary"
            onPointerDown={() => {
              pressed.current = true;
            }}
            onClick={() => {
              closeForm();
              addRef.current?.focus();
            }}
          >
            {t("editAddClose")}
          </button>
        </form>
      )}
      <ol className="people" id={fieldId("contributions")} tabIndex={-1}>
        {people.map((c: Contributor, i) => {
          const who = c.displayName ?? c.email ?? t("entryNoName");
          const named = (action: string) => t("editActionFor", { action, name: who });
          // The roles to choose from are the format's: all of them for someone who confirmed,
          // without the lead's for someone who has not. A role the format does not offer (kept
          // from before it had its own, or from another format) stays, is shown under the
          // catalog's name, and the card says to choose one that is offered.
          const offered: Role[] = c.status === "confirmed" ? rolesOffered(type) : invitable;
          const kept = !offered.includes(c.role);
          return (
            <li key={c.personId} className="card">
              {/* Who it is and where they stand, on as few lines as it takes. */}
              <p className="person-head">
                <strong>{c.displayName ?? t("entryNoName")}</strong>
                {c.isOwner && <span className="meta"> ({t("editOwnerNote")})</span>}{" "}
                <span className="badge" data-tone={contribTone(c.status)}>
                  {t(contribStatusKey(c.status))}
                </span>
                <br />
                <span className="meta">{[c.affiliation, c.email].filter(Boolean).join(" · ")}</span>
              </p>
              {editable && kept && (
                <p className="notice">
                  {t("editRoleNotOffered", { name: who, role: role(c.role) })}
                </p>
              )}
              {/* What the program will print about them, and the form that changes it. The
                  card's other controls share a row with "Edit name, bio and link". */}
              <PersonEntry
                submissionId={sub.id}
                version={sub.version}
                language={sub.language}
                config={config}
                person={c}
                who={who}
                people={people}
                viewerId={viewerId}
                canEdit={editable}
                locked={locked}
                run={run}
                onSaved={(s) => {
                  onChange(s);
                  onIssues([]);
                }}
                onStale={onStale}
                announce={setStatus}
                actions={
                  editable ? (
                    <>
                      <select
                        aria-label={named(t("editRole"))}
                        aria-disabled={lockedAttr}
                        value={c.role}
                        onChange={(e) =>
                          act(
                            `/contributors/${c.personId}`,
                            "PATCH",
                            { role: e.target.value },
                            t("editSaved"),
                          )
                        }
                      >
                        {(kept ? [c.role, ...offered] : offered).map((r) => (
                          <option key={r} value={r}>
                            {role(r)}
                          </option>
                        ))}
                      </select>
                      {i > 0 && (
                        <button
                          type="button"
                          className="secondary"
                          aria-label={named(t("editMoveUp"))}
                          aria-disabled={lockedAttr}
                          onClick={() =>
                            act(
                              `/contributors/${c.personId}`,
                              "PATCH",
                              { position: i - 1 },
                              t("editSaved"),
                            )
                          }
                        >
                          {t("editMoveUp")}
                        </button>
                      )}
                      {i < people.length - 1 && (
                        <button
                          type="button"
                          className="secondary"
                          aria-label={named(t("editMoveDown"))}
                          aria-disabled={lockedAttr}
                          onClick={() =>
                            act(
                              `/contributors/${c.personId}`,
                              "PATCH",
                              { position: i + 1 },
                              t("editSaved"),
                            )
                          }
                        >
                          {t("editMoveDown")}
                        </button>
                      )}
                      {c.status === "invited" && (
                        <button
                          type="button"
                          className="secondary"
                          aria-label={named(t("editResend"))}
                          aria-disabled={lockedAttr}
                          onClick={() =>
                            act(
                              `/contributors/${c.personId}/resend`,
                              "POST",
                              {},
                              t("editInviteSent"),
                            )
                          }
                        >
                          {t("editResend")}
                        </button>
                      )}
                      {!c.isOwner && (
                        <button
                          type="button"
                          className="danger"
                          aria-label={named(t("editRemove"))}
                          aria-disabled={lockedAttr}
                          onClick={() => remove(c, who)}
                        >
                          {t("editRemove")}
                        </button>
                      )}
                    </>
                  ) : undefined
                }
              />
              {/* What ELMS records of whoever made a work (spec 08, §2), where the format asks. */}
              {(type?.entityRoles?.length ?? 0) > 0 && (
                <EntityCard
                  submissionId={sub.id}
                  version={sub.version}
                  person={c}
                  who={who}
                  roles={type?.entityRoles ?? []}
                  canEdit={editable}
                  locked={locked}
                  run={run}
                  onSaved={(s) => {
                    onChange(s);
                    onIssues([]);
                  }}
                  onStale={onStale}
                  announce={setStatus}
                />
              )}
              {!editable && <p className="meta">{role(c.role)}</p>}
            </li>
          );
        })}
      </ol>
      <p className="status-line" role="status" tabIndex={-1} ref={statusRef}>
        {status}
      </p>
      {capNote && <p className="meta">{capNote}</p>}
    </section>
  );
}

/** What co-authors, invitees and chairs see: the proposal, and the person's own choices. */
function ReadOnly({
  sub,
  conf,
  personId,
  needsName,
  onChanged,
  onSaved,
}: {
  sub: MySubmission;
  conf: ConfInfo;
  /** The person looking: one of the proposal's people. */
  personId: string | null;
  /** The person's profile has no name yet: confirming asks for one. */
  needsName: boolean;
  onChanged: () => void;
  /** The proposal as it is after this person saved their own entry. */
  onSaved: (s: MySubmission) => void;
}) {
  const { lang, t } = useT();
  const config = conf.config;
  const [agreed, setAgreed] = useState<Set<string>>(new Set());
  const [name, setName] = useState("");
  /** Missing, or refused by the server as written. */
  const [nameError, setNameError] = useState<"required" | "invalid" | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  /** Repeat taps while a request is on its way do nothing (the buttons stay focusable). */
  const inFlight = useRef(false);
  /** After declining or leaving, the person can no longer see the proposal: a final state. */
  const [done, setDone] = useState<"declined" | "left" | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const busyAttr = busy ? ("true" as const) : undefined;
  const type = config.submissionTypes.find((x) => x.key === sub.typeKey);
  const people = [...sub.contributors].sort((a, b) => a.position - b.position);
  const withdrawn = sub.status === "withdrawn";
  // Confirming needs an open call and live work; declining and leaving are always possible.
  const canConfirm = openFor(conf) && !withdrawn;
  // Someone who has confirmed can correct what the proposal holds about them, and nobody
  // else's (spec 05, §1.4), while the proposal can still be changed.
  const entriesOpen =
    sub.view === "submitter" &&
    openFor(conf) &&
    (sub.status === "draft" || sub.status === "submitted");

  // What this person typed into their own card and did not save goes when the card is no
  // longer theirs to change: the proposal is withdrawn or decided, the call has closed, or
  // they are on it as someone invited. Nobody else's card is ever theirs.
  const mine = entriesOpen && !done && personId !== null;
  useEffect(() => {
    sweepEntryTexts(personId, sub.id, mine && personId ? [personId] : []);
  }, [personId, sub.id, mine]);

  /** Say what happened in the status line and move focus there (the buttons may go away). */
  function announce(text: string) {
    setMessage(text);
    statusRef.current?.focus();
  }

  function finish(final: "declined" | "left") {
    // No card on it is theirs to change any more: what they typed into one goes.
    sweepEntryTexts(personId, sub.id, []);
    setDone(final);
    announce(final === "declined" ? t("invDeclined") : t("invLeft"));
  }

  function refuseName(problem: "required" | "invalid") {
    setNameError(problem);
    setMessage(
      problem === "required" ? t("invNameRequired") : t("invNameInvalid", { max: LIMITS.name }),
    );
    nameRef.current?.focus();
  }

  /** One request at a time: a repeat tap while one is on its way does nothing. */
  async function exclusive<T>(work: () => Promise<T>): Promise<T | null> {
    if (inFlight.current) return null;
    inFlight.current = true;
    setBusy(true);
    try {
      return await work();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function answer(a: "confirm" | "decline") {
    if (inFlight.current) return;
    const confirm = a === "confirm";
    const displayName = cleanName(name);
    if (confirm && needsName && !displayName) return refuseName("required");
    const res = await exclusive(() =>
      api<{ answer: string }>(`/api/me/invitations/${sub.id}/answer`, {
        method: "POST",
        body: {
          answer: a,
          acceptedAgreements: confirm
            ? config.agreements
                .filter((x) => agreed.has(x.key))
                .map((x) => ({ key: x.key, version: x.version }))
            : [],
          ...(confirm && needsName ? { displayName } : {}),
        },
      }),
    );
    if (!res) return;
    if (res.ok) {
      if (!confirm) return finish("declined");
      // Confirm and the form go away when the proposal reloads: focus stays with the outcome.
      announce(t("invConfirmedInApp"));
      onChanged();
      return;
    }
    const nameProblem = nameRefusal(res.issues);
    if (nameProblem) refuseName(nameProblem);
    else if (res.issues.length) setMessage(t("issue_agreements_required"));
    else if (res.error === "call_closed")
      setMessage(withdrawn ? t("invWithdrawn") : t("invClosed"));
    else if (res.error === "already_answered") onChanged();
    else if (res.status === 429) setMessage(t("signInRateLimited"));
    else setMessage(res.status === 0 ? t("verifyNetwork") : t("errorGeneric"));
  }

  async function leave() {
    if (inFlight.current || !window.confirm(t("editLeaveConfirm"))) return;
    const res = await exclusive(() =>
      api(`/api/submissions/${sub.id}/leave`, { method: "POST", body: {} }),
    );
    if (!res) return;
    if (res.ok) finish("left");
    else setMessage(res.status === 0 ? t("verifyNetwork") : t("errorGeneric"));
  }

  return (
    <article>
      <PageHeading title={sub.title || t("editUntitled")}>
        {sub.title || t("editUntitled")}
      </PageHeading>
      {!done && (
        <>
          <p>
            <StatusBadge status={sub.status} />{" "}
            <Localized text={config.title} fallback={config.defaultLanguage} />
            {type && (
              <>
                {" · "}
                <Localized text={type.name} fallback={config.defaultLanguage} />
              </>
            )}
          </p>
          <p className="notice">
            {sub.view === "invitee"
              ? t("editInviteeIntro")
              : t(entriesOpen ? "editReadOnlyCoauthor" : "editReadOnly")}
          </p>
          {/* For a co-author who confirmed, once the chairs have sent the decision. */}
          {sub.view === "submitter" && (
            <AuthorDecisionSection submissionId={sub.id} status={sub.status} />
          )}
          <h2>{type ? localize(type.abstract.label, lang, config.defaultLanguage) : "Abstract"}</h2>
          <p className="prose" lang={sub.language}>
            {sub.abstract}
          </p>
          {/* Someone who has confirmed reads everything its owner entered on the form, as
              they read the abstract: the answers to the format's own questions, with their
              pictures. Someone who is only invited is shown what they were before. */}
          {sub.view === "submitter" && <FormAnswers sub={sub} config={config} />}
          <h2>{t("editPeople")}</h2>
          <p className="meta">
            {t(
              sub.view === "invitee"
                ? canConfirm
                  ? "entryGuideInvitee"
                  : "entryGuideClosed"
                : entriesOpen
                  ? "entryGuideCoauthor"
                  : "entryGuideClosed",
            )}
          </p>
          <ul className="people">
            {people.map((c) => {
              const who = c.displayName ?? c.email ?? t("entryNoName");
              return (
                <li key={c.personId} className="card">
                  <p>
                    <strong>{c.displayName ?? t("entryNoName")}</strong>
                    {c.isOwner && <span className="meta"> ({t("editOwnerNote")})</span>}
                    <br />
                    <span className="meta">
                      {[
                        c.affiliation,
                        roleName(t, lang, config.defaultLanguage, type, c.role),
                        t(contribStatusKey(c.status)),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </p>
                  <PersonEntry
                    submissionId={sub.id}
                    version={sub.version}
                    language={sub.language}
                    config={config}
                    person={c}
                    who={who}
                    people={people}
                    viewerId={personId}
                    canEdit={entriesOpen && personId !== null && c.personId === personId}
                    locked={busy}
                    run={exclusive}
                    onSaved={onSaved}
                    onStale={() => {
                      // Loaded again by itself: what was typed stays in the form.
                      setMessage(t("entryStale"));
                      onChanged();
                    }}
                    announce={setMessage}
                  />
                  {(type?.entityRoles?.length ?? 0) > 0 && (
                    <EntityCard
                      submissionId={sub.id}
                      version={sub.version}
                      person={c}
                      who={who}
                      roles={type?.entityRoles ?? []}
                      canEdit={entriesOpen && personId !== null && c.personId === personId}
                      locked={busy}
                      run={exclusive}
                      onSaved={onSaved}
                      onStale={() => {
                        setMessage(t("entityStale"));
                        onChanged();
                      }}
                      announce={setMessage}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="status-line" role="status" tabIndex={-1} ref={statusRef}>
        {message}
      </p>
      {done ? (
        <p>
          <Link className="block-link" to={`/${lang}/my`}>
            {t("navMySubmissions")}
          </Link>
        </p>
      ) : (
        <>
          {sub.view === "invitee" && (
            <div className="stack wide">
              {!canConfirm && (
                <p className="notice">{withdrawn ? t("invWithdrawn") : t("invClosed")}</p>
              )}
              {canConfirm && needsName && (
                <>
                  <label htmlFor="inv-name">{`${t("invYourName")} *`}</label>
                  <p className="meta" id="inv-name-help">
                    {t("invNameHelp")}
                  </p>
                  <input
                    id="inv-name"
                    ref={nameRef}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setNameError(null);
                    }}
                    autoComplete="name"
                    maxLength={LIMITS.name}
                    aria-required="true"
                    aria-invalid={nameError ? true : undefined}
                    aria-describedby={nameError ? "inv-name-help inv-name-error" : "inv-name-help"}
                  />
                  {nameError && (
                    <p className="field-error" id="inv-name-error">
                      {nameError === "invalid"
                        ? t("invNameInvalid", { max: LIMITS.name })
                        : t("invNameRequired")}
                    </p>
                  )}
                </>
              )}
              {canConfirm && config.agreements.length > 0 && (
                <fieldset>
                  <legend>{t("invAgreements")}</legend>
                  {config.agreements.map((a) => (
                    <div key={a.key} className="agreement">
                      <label className="choice">
                        <input
                          type="checkbox"
                          checked={agreed.has(a.key)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setAgreed((prev) => {
                              const next = new Set(prev);
                              if (checked) next.add(a.key);
                              else next.delete(a.key);
                              return next;
                            });
                          }}
                        />
                        <span>
                          {t("editAgree", {
                            title: localize(a.title, lang, config.defaultLanguage),
                          })}
                        </span>
                      </label>
                      {/* What is accepted is shown wherever it is accepted, as on submitting. */}
                      {a.text && (
                        <p className="meta">{localize(a.text, lang, config.defaultLanguage)}</p>
                      )}
                      {a.url && (
                        <a className="block-link" href={a.url} target="_blank" rel="noreferrer">
                          {t("editRead")}
                        </a>
                      )}
                    </div>
                  ))}
                </fieldset>
              )}
              {/* aria-disabled while a request is on its way, so focus stays on the button. */}
              {canConfirm && (
                <button
                  type="button"
                  disabled={!config.agreements.every((a) => agreed.has(a.key))}
                  aria-disabled={busyAttr}
                  onClick={() => answer("confirm")}
                >
                  {t("editConfirm")}
                </button>
              )}
              <button
                type="button"
                className="secondary"
                aria-disabled={busyAttr}
                onClick={() => answer("decline")}
              >
                {t("editDecline")}
              </button>
            </div>
          )}
          {sub.view === "submitter" && (
            <button type="button" className="secondary" aria-disabled={busyAttr} onClick={leave}>
              {t("editLeave")}
            </button>
          )}
        </>
      )}
    </article>
  );
}
