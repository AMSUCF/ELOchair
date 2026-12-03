import type { ConferenceConfig } from "@elochair/schema";
import { LIMITS, localize, ROLE_INVITATIONS } from "@elochair/schema/pure";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { api, type InvitedList, type ListRowResult, type People } from "../api";
import { Ask } from "../asking";
import { LANG_NAMES, LANGS, type Lang, useT } from "../i18n";
import { countryName, languageName } from "../names";
import {
  COLUMN_ROLES,
  type ColumnRole,
  checkRows,
  editOf,
  type Grid,
  type ListRow,
  listAsText,
  listRows,
  MOST_CELL,
  MOST_COLUMNS,
  mailLanguage,
  type RowEdit,
  type RowText,
  readList,
  recognizeList,
  sentRow,
  shortened,
  type Unsure,
  type Unusable,
  withEdit,
  withRole,
} from "../reviewerList";
import { Localized } from "../ui";

/*
 * Reviewers brought in as a list (spec 05, §1.7): a chair pastes a list of people, the page
 * shows what it understood, the chair corrects it, and one confirmed step invites them all to
 * one committee.
 *
 * Reading the list is done here, in the browser (reviewerList.ts): nothing is sent, and
 * nothing leaves the page, until the chair has confirmed. The one request that sends carries
 * the rows the chair confirmed and no others, and the server checks each of them again.
 *
 * What is sent is what is shown, always. A row is what the columns give, as they stand now,
 * with the chair's own corrections laid over it detail by detail, and nothing else.
 *
 * One press of the send button is one sending: each confirmation has an id of its own, which
 * every request for it carries. If no answer comes and the chair confirms the same list
 * again, it goes under the same id, and the server answers what happened the first time.
 */

/** How many rows are shown at first, and with each "Show more". */
const SHOWN_AT_ONCE = 50;

/** One row of the list as the page keeps it: by its place in the list that was read. */
type Kept = { key: number; row: ListRow };

/**
 * Text put into the box in one go that is longer than this is put there by the page itself,
 * not by the browser's way of typing, which takes seconds over thousands of lines. A list of
 * 500 people is well under it, and keeps the browser's own undo.
 */
const BIG_INSERTION = 50_000;

/** An id for one confirmation of a list: random, and never made twice. */
function newListId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = ((b[6] as number) & 0x0f) | 0x40;
  b[8] = ((b[8] as number) & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** What the page says once a list was sent. */
type Sent = {
  sent: number;
  /** The rows that were not sent because of the day's limit, as text to paste again. */
  back: ListRow[];
  /** The rows the server did not send for another reason, by that reason. */
  others: {
    outcome: Exclude<ListRowResult["outcome"], "sent" | "over_limit">;
    who: string;
    /** Why the server refused the row, where it did. */
    reason?: "invalid" | "cannot_be_invited" | "twice";
  }[];
};

/**
 * A row by a few words: its address, or what was typed for one, or its name. Cut short, since
 * what is no address may be any length, and a screen reader reads all of a button's name.
 */
const who = (row: ListRow, fallback: string) =>
  shortened(row.email || row.text.email || row.name || fallback);

export function PasteList({
  slug,
  config,
  people,
  onChanged,
  onClose,
}: {
  slug: string;
  config: ConferenceConfig;
  /** What the People page shows: who reviews, who is invited, how many emails are left today. */
  people: People;
  /** After something was sent, or may have been: the People page reads its lists again. */
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const { lang, t } = useT();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const [grid, setGrid] = useState<Grid | null>(null);
  const [roles, setRoles] = useState<ColumnRole[]>([]);
  /** Two columns the page could not tell apart, until the chair has changed one of them. */
  const [unsure, setUnsure] = useState<Unsure | null>(null);
  /**
   * What the chair corrected by hand, by the row's place in the list and by detail, and the
   * rows the chair removed. Whatever was not corrected follows the columns as they stand.
   */
  const [edits, setEdits] = useState<ReadonlyMap<number, RowEdit>>(new Map());
  const [removed, setRemoved] = useState<ReadonlySet<number>>(new Set());
  /** Which country the chair said a name means, where it fits several: by the name. */
  const [meant, setMeant] = useState<ReadonlyMap<string, string>>(new Map());
  const [editing, setEditing] = useState<number | null>(null);
  // A conference with one committee has nothing to choose.
  const [pool, setPool] = useState(
    config.reviewPools.length === 1 ? (config.reviewPools[0]?.key ?? "") : "",
  );
  const [poolMissing, setPoolMissing] = useState(false);
  const [mailLang, setMailLang] = useState<Lang>(lang);
  const [own, setOwn] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  /**
   * The confirmation whose answer never came: its id, and exactly what it asked for. The same
   * list confirmed again goes under the same id; anything else is a new confirmation.
   */
  const unanswered = useRef<{ id: string; asked: string } | null>(null);
  /** Said inside the open confirmation, or above the rows: what went wrong. */
  const [note, setNote] = useState("");
  /** Said where the rows are, without moving the focus: a row was removed or changed. */
  const [said, setSaid] = useState("");
  /** What happened, to be said with the numbers as they are once the page has drawn them. */
  const toSay = useRef<string | null>(null);
  const [shown, setShown] = useState(SHOWN_AT_ONCE);
  const [shownUnusable, setShownUnusable] = useState(SHOWN_AT_ONCE);
  const [sent, setSent] = useState<Sent | null>(null);
  const [copied, setCopied] = useState("");

  const textRef = useRef<HTMLTextAreaElement>(null);
  const backRef = useRef<HTMLTextAreaElement>(null);
  const poolRef = useRef<HTMLFieldSetElement>(null);
  /** The id of what takes the focus after the next render. */
  const focusAfter = useRef<string | null>(null);
  useEffect(() => {
    const id = focusAfter.current;
    if (!id) return;
    focusAfter.current = null;
    document.getElementById(id)?.focus();
  });
  // The form opens with the focus in its one field.
  useEffect(() => {
    textRef.current?.focus();
  }, []);
  // A very long text is put into the box by the page: see BIG_INSERTION.
  const pasting = grid === null && sent === null;
  useEffect(() => {
    const box = textRef.current;
    if (!pasting || !box) return;
    const take = (e: InputEvent) => {
      if (!["insertText", "insertFromPaste", "insertFromDrop"].includes(e.inputType)) return;
      const data = e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
      if (data.length < BIG_INSERTION) return;
      e.preventDefault();
      const at = box.selectionStart ?? box.value.length;
      const to = box.selectionEnd ?? at;
      setText(box.value.slice(0, at) + data + box.value.slice(to));
      setProblem("");
    };
    box.addEventListener("beforeinput", take);
    return () => box.removeEventListener("beforeinput", take);
  }, [pasting]);

  /** Who reviews already and who has an invitation to review waiting: the page shows both. */
  const known = useMemo(
    () => ({
      reviewers: new Set(people.reviewers.map((r) => r.email.toLowerCase())),
      invited: new Set(
        people.invitations
          .filter((i) => i.role === "reviewer" && i.state === "waiting")
          .map((i) => i.email.toLowerCase()),
      ),
    }),
    [people],
  );
  /** Each row as the columns give it now, without any correction. */
  const read = useMemo(
    () => (grid ? listRows(grid, roles, lang, meant) : []),
    [grid, roles, lang, meant],
  );
  const { usable, unusable } = useMemo(() => {
    const kept: Kept[] = read
      .map((row, key) => ({ key, row: withEdit(row, edits.get(key), lang, meant) }))
      .filter((k) => !removed.has(k.key));
    const why = checkRows(
      kept.map((k) => k.row),
      known,
    );
    return {
      usable: kept.filter((_, i) => why[i] === null),
      unusable: kept.flatMap((k, i) => (why[i] ? [{ ...k, why: why[i] as Unusable }] : [])),
    };
  }, [read, edits, removed, known, lang, meant]);
  /**
   * The names that fit more than one country, each once, with the countries it fits and how
   * many rows say it: asked whether or not the chair has answered, so that an answer can be
   * changed.
   */
  const countries = useMemo(() => {
    if (!grid) return [];
    const asked = new Map<
      string,
      { key: string; typed: string; candidates: string[]; n: number }
    >();
    listRows(grid, roles, lang).forEach((row, key) => {
      if (removed.has(key)) return;
      const choice = withEdit(row, edits.get(key), lang).countryChoice;
      if (!choice) return;
      const typed = withEdit(row, edits.get(key), lang).countryUnknown;
      const before = asked.get(choice.key);
      asked.set(choice.key, { ...choice, typed: before?.typed ?? typed, n: (before?.n ?? 0) + 1 });
    });
    return [...asked.values()];
  }, [grid, roles, lang, edits, removed]);

  const left = people.invitationsLeft;
  /** How many of the rows go out now: what is left of the day, and of one request. */
  const now = Math.min(usable.length, left, ROLE_INVITATIONS.listRequestRows);
  const over = usable.length - now;
  const unclear = usable.filter(
    (k) => k.row.countryUnknown !== "" || k.row.languagesUnknown.length > 0,
  ).length;
  /** Whether any row names a language an invitation can be written in. */
  const ownOffered =
    own || usable.some((k) => k.row.languages.some((code) => LANGS.includes(code as Lang)));
  const summary = t("peopleListSummary", {
    rows: usable.length + unusable.length,
    usable: usable.length,
    unusable: unusable.length,
  });
  // A change to the list is said once, after it: what happened, then the numbers as they are.
  useEffect(() => {
    if (toSay.current === null) return;
    const what = toSay.current;
    toSay.current = null;
    setSaid(what ? `${what} ${summary}` : summary);
  });
  const poolName = (key: string) => {
    const found = config.reviewPools.find((p) => p.key === key);
    return found ? localize(found.name, lang, config.defaultLanguage) : key;
  };
  const nobody = t("peopleListNoAddress");

  function readText(e: FormEvent) {
    e.preventDefault();
    const got = readList(text);
    if (!got.ok) {
      setProblem(
        got.problem === "empty"
          ? t("peopleListEmpty")
          : got.problem === "too_wide"
            ? t("peopleListTooWide", { columns: got.columns, max: MOST_COLUMNS })
            : got.problem === "too_long"
              ? t("peopleListTooLong", { characters: got.characters, max: MOST_CELL })
              : t("peopleListTooMany", { rows: got.rows, max: ROLE_INVITATIONS.listRows }),
      );
      textRef.current?.focus();
      return;
    }
    const recognized = recognizeList(got.grid, lang);
    setProblem("");
    setGrid(got.grid);
    setRoles(recognized.roles);
    setUnsure(recognized.unsure);
    setEdits(new Map());
    setMeant(new Map());
    setRemoved(new Set());
    setEditing(null);
    setShown(SHOWN_AT_ONCE);
    setShownUnusable(SHOWN_AT_ONCE);
    setNote("");
    setSaid("");
    toSay.current = null;
    setSent(null);
    // What was understood is said once: the line that says it takes the focus.
    focusAfter.current = "people-list-summary";
  }

  function startOver() {
    if (inFlight.current) return;
    setGrid(null);
    setAsking(false);
    setNote("");
    focusAfter.current = "people-list-text";
  }

  function remove(k: Kept, among: Kept[]) {
    const at = among.findIndex((x) => x.key === k.key);
    const next = among[at + 1] ?? among[at - 1];
    setRemoved((was) => new Set([...was, k.key]));
    if (editing === k.key) setEditing(null);
    toSay.current = t("peopleListRemoved", { who: who(k.row, nobody) });
    // The focus goes to the row that takes its place, or to the line that sums the list up.
    focusAfter.current = next ? `people-list-row-${next.key}-remove` : "people-list-summary";
  }

  /**
   * The chair has left a row's form. What was changed in it is kept, detail by detail; what
   * was left alone goes on following the columns.
   */
  function saveEdit(key: number, typed: RowText, shown: RowText) {
    const base = read[key];
    if (!base) return;
    const edit = editOf(base, typed, shown, edits.get(key));
    setEdits((was) => new Map([...was, [key, edit]]));
    setEditing(null);
    toSay.current = t("peopleListEdited", { who: who(withEdit(base, edit, lang, meant), nobody) });
    // Corrected, a row may have moved between the two lists: the focus follows it.
    focusAfter.current = `people-list-row-${key}-edit`;
  }

  function askToSend() {
    if (inFlight.current || now === 0) return;
    if (!pool) {
      setPoolMissing(true);
      poolRef.current?.querySelector("input")?.focus();
      return;
    }
    setNote("");
    setAsking(true);
  }

  async function send() {
    if (inFlight.current || now === 0) return;
    const sending = usable.slice(0, now);
    const held = usable.slice(now);
    inFlight.current = true;
    setBusy(true);
    setNote("");
    const asked = {
      pool,
      rows: sending.map((k) => sentRow(k.row, mailLanguage(k.row, mailLang, own))),
    };
    // One press is one sending. The id is new for this confirmation, unless it is the very
    // list whose answer never came: then it is that confirmation again, and says so.
    const text = JSON.stringify(asked);
    const id = unanswered.current?.asked === text ? unanswered.current.id : newListId();
    unanswered.current = { id, asked: text };
    const res = await api<InvitedList>(`/api/conferences/${slug}/people/invitations/list`, {
      method: "POST",
      body: { id, ...asked },
    });
    inFlight.current = false;
    setBusy(false);
    // An answer, or a refusal that says nothing was done: that confirmation is over. With no
    // answer at all (the network, or a failure of the server's) it is kept, to be asked again.
    if (res.ok || (res.status >= 400 && res.status < 500)) unanswered.current = null;
    if (!res.ok || res.data.results.length !== sending.length) {
      // The question closes, and what went wrong is said where the focus goes.
      setAsking(false);
      setNote(
        res.ok
          ? t("peopleListFailed")
          : res.status === 403
            ? t("peopleNoAccess")
            : res.status === 429
              ? t("signInRateLimited")
              : res.issues.some((i) => i.path === "pool")
                ? t("peopleListPoolGone")
                : t("peopleListFailed"),
      );
      focusAfter.current = "people-list-note";
      // Whatever happened, the People page reads its lists again: a row that was sent after
      // all is then set apart here, as someone who has an invitation waiting.
      await onChanged();
      return;
    }
    const results = res.data.results;
    const outcome: Sent = { sent: res.data.sent, back: held.map((k) => k.row), others: [] };
    const back: ListRow[] = [];
    sending.forEach((k, i) => {
      const r = results[i] as ListRowResult;
      if (r.outcome === "over_limit") back.push(k.row);
      else if (r.outcome === "refused") {
        outcome.others.push({ outcome: r.outcome, who: k.row.email, reason: r.reason });
      } else if (r.outcome !== "sent") {
        outcome.others.push({ outcome: r.outcome, who: k.row.email });
      }
    });
    outcome.back = [...back, ...outcome.back];
    setSent(outcome);
    setAsking(false);
    setGrid(null);
    setText("");
    setCopied("");
    // The line that says what was sent takes the focus as soon as it is on the page.
    focusAfter.current = "people-list-sent";
    await onChanged();
  }

  async function copyBack() {
    const value = backRef.current?.value ?? "";
    try {
      await navigator.clipboard.writeText(value);
      setCopied(t("peopleListCopied"));
    } catch {
      // No clipboard to write to (an old browser, or one that asks first): the text is selected.
      backRef.current?.focus();
      backRef.current?.select();
      setCopied(t("peopleListSelected"));
    }
  }

  /**
   * One row as it will be sent, or its form while the chair corrects it. A row is its address
   * and, under it, each detail by its name in words (so that a name taken for an affiliation
   * shows on any one row); "Edit" and "Remove" stand beside the address. What is wrong with a
   * row is said on the row, without opening anything.
   */
  const card = (k: Kept, among: Kept[], why?: Unusable) => {
    const { row } = k;
    const name = who(row, nobody);
    if (editing === k.key) {
      return (
        <li key={k.key}>
          <RowForm
            id={`people-list-row-${k.key}`}
            row={row}
            onDone={(typed) => saveEdit(k.key, typed, row.text)}
            onCancel={() => {
              setEditing(null);
              focusAfter.current = `people-list-row-${k.key}-edit`;
            }}
          />
        </li>
      );
    }
    const whyId = `people-list-row-${k.key}-why`;
    const countryId = `people-list-row-${k.key}-country-unknown`;
    const languagesId = `people-list-row-${k.key}-languages-unknown`;
    /** What is said about the row is said with its "Edit", which is what puts it right. */
    const about = [
      row.countryUnknown && countryId,
      row.languagesUnknown.length > 0 && languagesId,
      why && whyId,
    ].filter(Boolean);
    /** Each detail under its name. What cannot be used is shown by its beginning. */
    const details = [
      row.name && t("peopleListName", { value: why ? shortened(row.name, 120) : row.name }),
      row.affiliation &&
        t("peopleAffiliation", {
          value: why ? shortened(row.affiliation, 120) : row.affiliation,
        }),
      row.country && t("peopleListCountry", { country: countryName(row.country, lang) }),
      row.languages.length > 0 &&
        t("peopleListLanguages", {
          languages: row.languages.map((code) => languageName(code, lang)).join(", "),
        }),
      own &&
        !why &&
        t("peopleListMailIn", { language: LANG_NAMES[mailLanguage(row, mailLang, true)] }),
    ].filter((detail): detail is string => Boolean(detail));
    return (
      <li key={k.key}>
        <div className="paste-row">
          <p className="who">{shortened(row.email || row.text.email || nobody)}</p>
          <p className="paste-row-actions">
            <button
              type="button"
              className="secondary"
              id={`people-list-row-${k.key}-edit`}
              aria-label={t("peopleListEditFor", { who: name })}
              aria-describedby={about.length > 0 ? about.join(" ") : undefined}
              onClick={() => {
                setEditing(k.key);
                focusAfter.current = `people-list-row-${k.key}-email`;
              }}
            >
              {t("peopleListEdit")}
            </button>
            <button
              type="button"
              className="secondary"
              id={`people-list-row-${k.key}-remove`}
              aria-label={t("peopleListRemoveFor", { who: name })}
              onClick={() => remove(k, among)}
            >
              {t("peopleListRemove")}
            </button>
          </p>
        </div>
        {details.length > 0 && <p className="paste-row-details">{details.join(" · ")}</p>}
        {/* What was not understood is said at the row it is in, and never guessed. */}
        {row.countryUnknown && (
          <p className="field-error" id={countryId}>
            {row.countryChoice
              ? t("peopleListCountryChoose", {
                  typed: shortened(row.countryUnknown, 60),
                  countries: row.countryChoice.candidates
                    .map((code) => countryName(code, lang))
                    .join(", "),
                })
              : t("peopleListCountryUnknown", { typed: shortened(row.countryUnknown, 60) })}
          </p>
        )}
        {row.languagesUnknown.length > 0 && (
          <p className="field-error" id={languagesId}>
            {t("peopleListLanguagesUnknown", {
              typed: shortened(
                row.languagesUnknown.map((x) => `“${shortened(x, 60)}”`).join(", "),
                160,
              ),
            })}
          </p>
        )}
        {why && (
          <p className="field-error" id={whyId}>
            {t("peopleListLine", { line: row.line })}
            {". "}
            {t(`peopleListWhy_${why}`, { name: LIMITS.name, affiliation: LIMITS.affiliation })}
          </p>
        )}
      </li>
    );
  };

  if (sent) {
    return (
      <div className="stack wide paste-list" id="people-list-form">
        <p className="status-line" role="status" tabIndex={-1} id="people-list-sent">
          {t("peopleListSent", { sent: sent.sent })}
        </p>
        {sent.sent > 0 && <p>{t("peopleListSentNote")}</p>}
        {(["already_has_role", "already_invited", "refused"] as const).map((outcome) => {
          const them = sent.others.filter((o) => o.outcome === outcome);
          return (
            them.length > 0 && (
              <div key={outcome}>
                <p>{t(`peopleListResult_${outcome}`)}</p>
                <ul className="plain-list">
                  {them.map((o) => (
                    <li key={o.who}>
                      {o.who}
                      {o.reason && `: ${t(`peopleListRefused_${o.reason}`)}`}
                    </li>
                  ))}
                </ul>
              </div>
            )
          );
        })}
        {sent.back.length > 0 && (
          <>
            <h3>{t("peopleListBackTitle", { n: sent.back.length })}</h3>
            <p id="people-list-back-hint">{t("peopleListBackHint")}</p>
            <label htmlFor="people-list-back">{t("peopleListBackLabel")}</label>
            <textarea
              id="people-list-back"
              ref={backRef}
              readOnly
              rows={Math.min(8, sent.back.length + 1)}
              wrap="off"
              spellCheck={false}
              aria-describedby="people-list-back-hint"
              value={listAsText(sent.back, lang)}
            />
            <p className="actions">
              <button type="button" className="secondary" onClick={copyBack}>
                {t("peopleListCopy")}
              </button>
            </p>
            <p className="status-line" role="status">
              {copied}
            </p>
          </>
        )}
        <p className="actions">
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setSent(null);
              focusAfter.current = "people-list-text";
            }}
          >
            {t("peopleListAnother")}
          </button>
          <button type="button" className="secondary" onClick={onClose}>
            {t("peopleListClose")}
          </button>
        </p>
      </div>
    );
  }

  if (!grid) {
    return (
      <form className="stack wide paste-list" id="people-list-form" onSubmit={readText} noValidate>
        <p id="people-list-how">{t("peopleListHow")}</p>
        <label htmlFor="people-list-text">{t("peopleListText")}</label>
        <textarea
          id="people-list-text"
          ref={textRef}
          rows={8}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          value={text}
          aria-invalid={problem ? "true" : undefined}
          aria-describedby={
            problem
              ? "people-list-how people-list-example people-list-problem"
              : "people-list-how people-list-example"
          }
          onChange={(e) => {
            setText(e.target.value);
            setProblem("");
          }}
        />
        <p className="setting-hint" id="people-list-example">
          {t("peopleListExample")}
        </p>
        {problem && (
          <p className="field-error" id="people-list-problem">
            {problem}
          </p>
        )}
        <p className="actions">
          <button type="submit">{t("peopleListRead")}</button>
          <button type="button" className="secondary" onClick={onClose}>
            {t("peopleListClose")}
          </button>
        </p>
      </form>
    );
  }

  const sample = (col: number) =>
    grid.headings?.[col] ||
    grid.rows.map((r) => r.cells[col] ?? "").find((cell) => cell !== "") ||
    "";
  const short = (value: string) => (value.length > 40 ? `${value.slice(0, 39)}…` : value);

  return (
    <div className="stack wide paste-list" id="people-list-form">
      <h3>{t("peopleListUnderstoodTitle")}</h3>
      {/* It takes the focus when a list was read, so that what was understood is said once. */}
      <p className="status-line" tabIndex={-1} id="people-list-summary">
        {summary}
      </p>
      {grid.headings && <p className="meta">{t("peopleListHeadings")}</p>}
      {unclear > 0 && <p>{t("peopleListUnclear", { n: unclear })}</p>}

      <fieldset aria-describedby="people-list-columns-hint">
        <legend>{t("peopleListColumnsTitle")}</legend>
        <p className="setting-hint" id="people-list-columns-hint">
          {t("peopleListColumnsHint")}
        </p>
        {roles.map((role, col) => {
          const id = `people-list-column-${col}`;
          const cell = sample(col);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: a column is its place in the list
            <div key={col} className="paste-column">
              {/*
                Never decided silently: which of two columns is the name is said where the two
                are, in a line that names them, and is read with each of their selects.
              */}
              {unsure?.columns[0] === col && (
                <p className="notice" id="people-list-unsure">
                  {t(`peopleListUnsure_${unsure.taken}`, {
                    a: unsure.columns[0] + 1,
                    b: unsure.columns[1] + 1,
                  })}
                </p>
              )}
              <label htmlFor={id}>
                {cell
                  ? t("peopleListColumn", { n: col + 1, sample: `“${short(cell)}”` })
                  : t("peopleListColumnEmpty", { n: col + 1 })}
              </label>
              <select
                id={id}
                value={role}
                aria-describedby={unsure?.columns.includes(col) ? "people-list-unsure" : undefined}
                onChange={(e) => {
                  setRoles((was) => withRole(was, col, e.target.value as ColumnRole));
                  // The chair has looked at it: the page has nothing more to ask about it.
                  if (unsure?.columns.includes(col)) setUnsure(null);
                  toSay.current = "";
                }}
              >
                {COLUMN_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {t(`peopleListRole_${r}`)}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </fieldset>

      {countries.length > 0 && (
        <fieldset aria-describedby="people-list-countries-hint">
          <legend>{t("peopleListCountriesTitle")}</legend>
          <p className="setting-hint" id="people-list-countries-hint">
            {t("peopleListCountriesHint")}
          </p>
          {countries.map((asked, i) => {
            const id = `people-list-country-${i}`;
            return (
              <div key={asked.key} className="paste-column">
                <label htmlFor={id}>
                  {t("peopleListCountryAsk", { typed: shortened(asked.typed, 60), n: asked.n })}
                </label>
                <select
                  id={id}
                  value={meant.get(asked.key) ?? ""}
                  onChange={(e) => {
                    const code = e.target.value;
                    setMeant((was) => {
                      const next = new Map(was);
                      if (code) next.set(asked.key, code);
                      else next.delete(asked.key);
                      return next;
                    });
                    toSay.current = "";
                  }}
                >
                  <option value="">{t("peopleListCountryNotChosen")}</option>
                  {asked.candidates.map((code) => (
                    <option key={code} value={code}>
                      {countryName(code, lang)}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </fieldset>
      )}

      {config.reviewPools.length > 1 && (
        <fieldset
          ref={poolRef}
          aria-describedby={
            poolMissing ? "people-list-pool-hint people-list-pool-error" : "people-list-pool-hint"
          }
        >
          <legend>{t("peopleListPool")} *</legend>
          <p className="setting-hint" id="people-list-pool-hint">
            {t("peopleListPoolHint")}
          </p>
          {config.reviewPools.map((p) => (
            <label key={p.key} className="choice">
              <input
                type="radio"
                name="people-list-pool"
                value={p.key}
                checked={pool === p.key}
                onChange={() => {
                  setPool(p.key);
                  setPoolMissing(false);
                }}
              />
              <span>
                <Localized text={p.name} fallback={config.defaultLanguage} />
              </span>
            </label>
          ))}
          {poolMissing && (
            <p className="field-error" id="people-list-pool-error">
              {t("peopleListPoolRequired")}
            </p>
          )}
        </fieldset>
      )}

      <label htmlFor="people-list-lang">{t("peopleListLang")}</label>
      <select
        id="people-list-lang"
        value={mailLang}
        onChange={(e) => setMailLang(e.target.value as Lang)}
      >
        {LANGS.map((l) => (
          <option key={l} value={l}>
            {LANG_NAMES[l]}
          </option>
        ))}
      </select>
      {ownOffered && (
        <>
          <label className="choice">
            <input
              type="checkbox"
              checked={own}
              aria-describedby="people-list-own-hint"
              onChange={(e) => setOwn(e.target.checked)}
            />
            <span>{t("peopleListOwnLang")}</span>
          </label>
          <p className="choice-hint" id="people-list-own-hint">
            {t("peopleListOwnLangHint")}
          </p>
        </>
      )}

      {/* Said without moving the focus: a row was removed, or changed. */}
      <p className="status-line" role="status">
        {said}
      </p>
      <h4 className="paste-part" id="people-list-usable">
        {t("peopleListRowsTitle", { n: usable.length })}
      </h4>
      {usable.length === 0 ? (
        <p className="meta">{t("peopleListRowsNone")}</p>
      ) : (
        <ul className="roster paste-rows" aria-labelledby="people-list-usable">
          {usable.slice(0, shown).map((k) => card(k, usable))}
        </ul>
      )}
      {usable.length > shown && (
        <p className="actions">
          <button
            type="button"
            className="secondary"
            onClick={() => setShown((n) => n + SHOWN_AT_ONCE)}
          >
            {t("peopleListMore", { n: Math.min(SHOWN_AT_ONCE, usable.length - shown) })}
          </button>
        </p>
      )}

      {unusable.length > 0 && (
        <>
          <h4 className="paste-part" id="people-list-unusable">
            {t("peopleListUnusableTitle", { n: unusable.length })}
          </h4>
          <p className="meta">{t("peopleListUnusableHint")}</p>
          <ul className="roster paste-rows" aria-labelledby="people-list-unusable">
            {unusable.slice(0, shownUnusable).map((k) => card(k, unusable, k.why))}
          </ul>
          {unusable.length > shownUnusable && (
            <p className="actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setShownUnusable((n) => n + SHOWN_AT_ONCE)}
              >
                {t("peopleListMore", {
                  n: Math.min(SHOWN_AT_ONCE, unusable.length - shownUnusable),
                })}
              </button>
            </p>
          )}
        </>
      )}

      <p id="people-list-limit">
        {left === 0
          ? t("peopleListNoneToday", { perInviter: ROLE_INVITATIONS.perInviterPerDay })
          : over > 0
            ? t("peopleListOver", { n: usable.length, now, over })
            : t("peopleListLeft", { left, perInviter: ROLE_INVITATIONS.perInviterPerDay })}
      </p>
      {left === 0 && usable.length > 0 && (
        <>
          <label htmlFor="people-list-back">{t("peopleListBackLabel")}</label>
          <textarea
            id="people-list-back"
            ref={backRef}
            readOnly
            rows={Math.min(8, usable.length + 1)}
            wrap="off"
            spellCheck={false}
            value={listAsText(
              usable.map((k) => k.row),
              lang,
            )}
          />
          <p className="actions">
            <button type="button" className="secondary" onClick={copyBack}>
              {t("peopleListCopy")}
            </button>
          </p>
          <p className="status-line" role="status">
            {copied}
          </p>
        </>
      )}
      <p className="status-line" role="status" tabIndex={-1} id="people-list-note">
        {note}
      </p>
      {asking ? (
        <Ask
          level="h4"
          question={now === 1 ? t("peopleListAskOne") : t("peopleListAskMany", { n: now })}
          yes={now === 1 ? t("peopleListYesOne") : t("peopleListYesMany", { n: now })}
          busy={busy}
          note=""
          onYes={send}
          onNo={() => {
            if (inFlight.current) return;
            setAsking(false);
            setNote("");
            focusAfter.current = "people-list-send";
          }}
        >
          <p>{t("peopleListAskDoes", { committee: poolName(pool) })}</p>
          <p>
            {t(own ? "peopleListAskOwnLang" : "peopleListAskLang", {
              language: LANG_NAMES[mailLang],
            })}
          </p>
          {over > 0 && (
            <p>
              <strong>{t("peopleListAskOver", { over })}</strong>
            </p>
          )}
        </Ask>
      ) : (
        <>
          <p className="actions">
            {/* aria-disabled while nothing can be sent, so that the button keeps its place. */}
            <button
              type="button"
              id="people-list-send"
              aria-describedby="people-list-limit"
              aria-disabled={now === 0 ? "true" : undefined}
              onClick={askToSend}
            >
              {now === 1 ? t("peopleListSendOne") : t("peopleListSendMany", { n: now })}
            </button>
            <button
              type="button"
              className="secondary"
              aria-describedby="people-list-start-over"
              onClick={startOver}
            >
              {t("peopleListStartOver")}
            </button>
            <button type="button" className="secondary" onClick={onClose}>
              {t("peopleListClose")}
            </button>
          </p>
          <p className="setting-hint" id="people-list-start-over">
            {t("peopleListStartOverHint")}
          </p>
        </>
      )}
    </div>
  );
}

/**
 * One row, corrected by hand. What is typed here is read as a pasted row is: a country or a
 * language that is in no list of the app is said at the row, and left out. Nothing is sent by
 * "Done": it changes the list on the page, and only in the details that were changed here.
 */
function RowForm({
  id,
  row,
  onDone,
  onCancel,
}: {
  id: string;
  row: ListRow;
  onDone: (typed: RowText) => void;
  onCancel: () => void;
}) {
  const { t } = useT();
  const [text, setText] = useState<RowText>(row.text);
  const set = (field: keyof RowText, value: string) =>
    setText((was) => ({ ...was, [field]: value }));
  function done(e: FormEvent) {
    e.preventDefault();
    onDone(text);
  }
  const field = (
    name: keyof RowText,
    label: string,
    more: { hint?: string; max?: number } = {},
  ) => (
    <>
      <label htmlFor={`${id}-${name}`}>{label}</label>
      <input
        id={`${id}-${name}`}
        type="text"
        inputMode={name === "email" ? "email" : undefined}
        autoComplete="off"
        autoCapitalize={name === "email" ? "off" : undefined}
        spellCheck={false}
        maxLength={more.max}
        value={text[name]}
        aria-describedby={more.hint ? `${id}-${name}-hint` : undefined}
        onChange={(e) => set(name, e.target.value)}
      />
      {more.hint && (
        <p className="setting-hint" id={`${id}-${name}-hint`}>
          {more.hint}
        </p>
      )}
    </>
  );
  return (
    <form className="stack wide" onSubmit={done} noValidate>
      {field("email", t("peopleListEditEmail"), { max: MOST_CELL })}
      {field("name", t("peopleListEditName"), { max: MOST_CELL })}
      {field("affiliation", t("peopleListEditAffiliation"), { max: MOST_CELL })}
      {field("country", t("peopleListEditCountry"), { max: 200 })}
      {field("languages", t("peopleListEditLanguages"), {
        max: MOST_CELL,
        hint: t("peopleListEditLanguagesHint"),
      })}
      <p className="actions">
        <button type="submit">{t("peopleListEditDone")}</button>
        <button type="button" className="secondary" onClick={onCancel}>
          {t("peopleListEditCancel")}
        </button>
      </p>
    </form>
  );
}
