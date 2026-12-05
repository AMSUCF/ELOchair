import { asSuggested, joinTerms, openTerms, TERMS, termKey } from "@elochair/schema/pure";
import { type ReactNode, useRef, useState } from "react";
import { useT } from "./i18n";

/*
 * Two ways to answer with terms (spec 08, §1):
 *
 * - TermChoice: several from a long list, which is not shown as that many checkboxes. What is
 *   chosen is listed, each with a button that takes it away; a box finds options by what is
 *   typed (in a term or in its definition), and "Show all" shows the whole list. What is
 *   shown are checkboxes, each with its definition beside it.
 * - TermsInput: terms that are typed. Suggestions that match are offered as buttons, and
 *   taking one writes it as the list has it; whatever is typed is kept as typed.
 *
 * Both are a group of ordinary controls (a text box, buttons, checkboxes) under one legend:
 * the keyboard and a screen reader use them as they use any form, and how many options are
 * shown is said as it changes.
 */

export type TermOption = { key: string; label: string; description?: string };

/** More options than this are found by typing, not all shown at once. */
export const LONG_LIST = 8;

function Chosen({
  terms,
  onRemove,
  disabled,
}: {
  terms: readonly { key: string; label: string }[];
  onRemove: (key: string) => void;
  disabled?: boolean;
}) {
  const { t } = useT();
  if (terms.length === 0) return <p className="meta">{t("termsNone")}</p>;
  return (
    <ul className="term-chosen" aria-label={t("termsChosen")}>
      {terms.map((term) => (
        <li key={term.key}>
          <span>{term.label}</span>
          <button
            type="button"
            className="secondary term-remove"
            disabled={disabled}
            aria-label={t("termsRemove", { term: term.label })}
            onClick={() => onRemove(term.key)}
          >
            {t("termsRemoveShort")}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function TermChoice({
  id,
  legend,
  help,
  describedBy,
  options,
  chosen,
  onChange,
  max,
  find: named,
  children,
}: {
  id: string;
  legend: ReactNode;
  help?: ReactNode;
  describedBy?: string;
  options: readonly TermOption[];
  chosen: readonly string[];
  onChange: (keys: string[]) => void;
  /** The most that may be chosen, where there is a most. */
  max?: number;
  /** What the box that finds an option is called, and the line under it, where the options
   *  are not terms with definitions. */
  find?: { label: string; help: string };
  /** What follows the options: the question's error. */
  children?: ReactNode;
}) {
  const { t } = useT();
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  /** For a screen reader: which term was just taken away (its button is gone with it). */
  const [said, setSaid] = useState("");
  const find = useRef<HTMLInputElement>(null);
  const asked = termKey(query);
  // What a search shows: the terms that begin with what was typed, then those that have it,
  // then those whose definition has it. Each group in the list's own order.
  const rank = (o: TermOption) =>
    termKey(o.label).startsWith(asked)
      ? 0
      : termKey(o.label).includes(asked)
        ? 1
        : termKey(o.description ?? "").includes(asked)
          ? 2
          : 3;
  const shown = all
    ? options
    : asked === ""
      ? []
      : [0, 1, 2].flatMap((n) => options.filter((o) => rank(o) === n));
  const full = max !== undefined && chosen.length >= max;
  const toggle = (key: string, on: boolean) =>
    onChange(on ? [...chosen.filter((x) => x !== key), key] : chosen.filter((x) => x !== key));
  return (
    <fieldset id={id} tabIndex={-1} aria-describedby={describedBy} className="term-choice">
      <legend>{legend}</legend>
      {help}
      <Chosen
        terms={chosen.flatMap((key) => {
          const option = options.find((o) => o.key === key);
          return option ? [{ key, label: option.label }] : [];
        })}
        onRemove={(key) => {
          toggle(key, false);
          setSaid(t("termsRemoved", { term: options.find((o) => o.key === key)?.label ?? "" }));
          // The button that was pressed is gone: the box to find another takes the focus.
          find.current?.focus();
        }}
      />
      <div className="stack">
        <label htmlFor={`${id}-find`}>{named?.label ?? t("termsFind")}</label>
        <input
          id={`${id}-find`}
          ref={find}
          type="text"
          autoComplete="off"
          value={query}
          aria-describedby={`${id}-find-help ${id}-shown`}
          onChange={(e) => {
            setQuery(e.target.value);
            setSaid("");
          }}
          onKeyDown={(e) => {
            // Enter in this box finds; it never sends the form.
            if (e.key === "Enter") e.preventDefault();
          }}
        />
        <p className="meta" id={`${id}-find-help`}>
          {named?.help ?? t("termsFindHelp")}
        </p>
      </div>
      <p className="actions">
        <button
          type="button"
          className="secondary"
          aria-expanded={all}
          aria-controls={`${id}-options`}
          onClick={() => {
            setAll((was) => !was);
            setSaid("");
          }}
        >
          {all ? t("termsHideAll") : t("termsShowAll", { n: options.length })}
        </button>
      </p>
      <p className="meta" id={`${id}-shown`} role="status">
        {said || (all || asked !== "" ? t("termsShown", { n: shown.length }) : "")}
      </p>
      <div className="term-options" id={`${id}-options`}>
        {shown.map((o) => {
          const on = chosen.includes(o.key);
          return (
            <label key={o.key} className="choice term-option">
              <input
                type="checkbox"
                checked={on}
                disabled={full && !on}
                // Named by the term alone; its definition is its description, said once.
                aria-labelledby={`${id}-${o.key}-name`}
                aria-describedby={o.description ? `${id}-${o.key}-says` : undefined}
                onChange={(e) => toggle(o.key, e.target.checked)}
              />
              <span>
                <span className="term-name" id={`${id}-${o.key}-name`}>
                  {o.label}
                </span>
                {o.description && (
                  // The archive's own definition, in the archive's language.
                  <span className="meta term-says" id={`${id}-${o.key}-says`} lang="en">
                    {o.description}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      {full && <p className="meta">{t("termsFull", { max: max ?? 0 })}</p>}
      {children}
    </fieldset>
  );
}

export function TermsInput({
  id,
  legend,
  help,
  describedBy,
  value,
  suggestions,
  onChange,
  children,
}: {
  id: string;
  legend: ReactNode;
  help?: ReactNode;
  describedBy?: string;
  /** The answer as it is kept: its terms with "; " between them. */
  value: string;
  suggestions: readonly string[];
  onChange: (value: string) => void;
  children?: ReactNode;
}) {
  const { t } = useT();
  const [typed, setTyped] = useState("");
  /** For a screen reader, and for anyone: what the last press did. */
  const [said, setSaid] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const terms = openTerms(value);
  const has = new Set(terms.map(termKey));
  const asked = termKey(typed);
  const full = terms.length >= TERMS.max;
  const matches =
    asked === ""
      ? []
      : suggestions.filter((s) => termKey(s).includes(asked) && !has.has(termKey(s))).slice(0, 8);
  const add = (term: string) => {
    if (termKey(term) === "" || full) return;
    const given = openTerms(term).map((x) => asSuggested(x, suggestions));
    const fresh = given.filter((x) => !has.has(termKey(x)));
    onChange(joinTerms([...terms, ...given]));
    // The same term in other letters is the same term: said, not added twice.
    setSaid(
      fresh.length > 0
        ? t("termsAdded", { term: fresh.join(TERMS.separator) })
        : t("termsAlready", { term: given.join(TERMS.separator) }),
    );
    setTyped("");
    box.current?.focus();
  };
  return (
    <fieldset id={id} tabIndex={-1} aria-describedby={describedBy} className="term-choice">
      <legend>{legend}</legend>
      {help}
      <Chosen
        terms={terms.map((term) => ({ key: termKey(term), label: term }))}
        onRemove={(key) => {
          onChange(joinTerms(terms.filter((term) => termKey(term) !== key)));
          setSaid(t("termsRemoved", { term: terms.find((term) => termKey(term) === key) ?? "" }));
          box.current?.focus();
        }}
      />
      <div className="stack">
        <label htmlFor={`${id}-type`}>{t("termsType")}</label>
        <div className="term-add">
          <input
            id={`${id}-type`}
            ref={box}
            type="text"
            autoComplete="off"
            maxLength={TERMS.length}
            value={typed}
            aria-describedby={`${id}-type-help ${id}-offered`}
            onChange={(e) => {
              setTyped(e.target.value);
              setSaid("");
            }}
            onKeyDown={(e) => {
              // Enter adds what is typed; it never sends the form.
              if (e.key !== "Enter") return;
              e.preventDefault();
              add(typed);
            }}
          />
          <button
            type="button"
            className="secondary"
            aria-disabled={asked === "" || full ? "true" : undefined}
            onClick={() => add(typed)}
          >
            {t("termsAdd")}
          </button>
        </div>
        <p className="meta" id={`${id}-type-help`}>
          {t("termsTypeHelp")}
        </p>
      </div>
      <p className="meta" id={`${id}-offered`} role="status">
        {asked === ""
          ? said
          : matches.length > 0
            ? t("termsSuggestions", { n: matches.length })
            : t("termsNoSuggestion")}
      </p>
      {matches.length > 0 && (
        <ul className="term-suggestions">
          {matches.map((s) => (
            <li key={s}>
              <button type="button" className="secondary" onClick={() => add(s)}>
                {s}
              </button>
            </li>
          ))}
        </ul>
      )}
      {full && <p className="meta">{t("termsFull", { max: TERMS.max })}</p>}
      {children}
    </fieldset>
  );
}
