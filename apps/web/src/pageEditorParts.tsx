import type { ConferenceConfig, PageSectionKind } from "@elochair/schema";
import { FILE_KINDS, localize, PAGE, PAGE_SECTION_KINDS } from "@elochair/schema/pure";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type PageImageView, pageImageAddress, uploadPagePicture } from "./api";
import { fieldId } from "./forms";
import { isLang, LANG_NAMES, type MessageKey, useT } from "./i18n";
import {
  type ButtonForm,
  type FormProblem,
  pathWords,
  type SectionForm,
  type Typed,
  valueWord,
} from "./pageForm";
import { wrapSelection } from "./pageText";
import { kindsText, refusalOfUpload } from "./pictures";

/*
 * The parts of the form that edits one section of a conference's page (spec 06, step 2):
 * a box per language, a few buttons for the marks of a text, a picture chosen from the
 * device with what it shows, and lists of things that are added, moved and removed with
 * buttons. Every control has a label, every problem is said at its field, and nothing here
 * needs a pointer: there is no dragging.
 */

export type FormProps = {
  /** The languages a text has a box for: the conference's own, then the site's others. */
  langs: readonly string[];
  /** The conference's main language: the one box of each text that must be filled. */
  main: string;
  problems: readonly FormProblem[];
};

const kindKey = (kind: PageSectionKind): MessageKey => `pageKind_${kind}`;
export const kindShortKey = (kind: PageSectionKind): MessageKey => `pageKindShort_${kind}`;
const problemKey = (code: FormProblem["code"]): MessageKey => `pageProblem_${code}`;
const languageName = (lang: string) => (isLang(lang) ? LANG_NAMES[lang] : lang);

/**
 * What is saved now beside what a chair typed, box by box, where someone else saved the same
 * thing while they were editing it. Nothing is replaced until the chair has chosen: to go on
 * with their own text (saving then replaces what is saved now, knowingly), or to take what is
 * saved now (their text here is dropped).
 */
export function Underneath({
  id,
  kind,
  differences,
  images,
  onKeep,
  onTake,
}: {
  id: string;
  kind?: PageSectionKind;
  /** The boxes that differ; none where there is nothing to choose. */
  differences: readonly { path: string; saved: string; yours: string }[];
  images: readonly PageImageView[];
  onKeep: () => void;
  onTake: () => void;
}) {
  const { t } = useT();
  // What was chosen is said where the choice was, and takes the focus the buttons had.
  const [chose, setChose] = useState<{ text: string; n: number } | null>(null);
  const line = useRef<HTMLParagraphElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each choice is said, also the same one twice
  useEffect(() => {
    line.current?.focus();
  }, [chose]);
  const choose = (act: () => void, said: MessageKey) => () => {
    act();
    setChose((was) => ({ text: t(said), n: (was?.n ?? 0) + 1 }));
  };
  const where = (path: string) =>
    pathWords(path, kind)
      .map((word) =>
        "key" in word ? t(word.key) : "item" in word ? String(word.item) : languageName(word.lang),
      )
      .join(" \u00b7 ");
  const held = (path: string, value: string) => {
    const word = valueWord(path, value);
    if ("text" in word) return word.text;
    if ("key" in word) return t(word.key);
    const picture = images.find((image) => image.id === word.picture);
    return picture ? t("pageDiffPicture", { name: picture.description }) : t("pageDiffPictureGone");
  };
  if (differences.length === 0) {
    return chose ? (
      <p className="status-line" role="status" tabIndex={-1} ref={line}>
        {chose.text}
      </p>
    ) : null;
  }
  return (
    <section className="notice stack wide page-underneath" aria-labelledby={`${id}-title`}>
      <h4 id={`${id}-title`} tabIndex={-1} data-focus="underneath">
        {t("pageUnderneathTitle")}
      </h4>
      <p>{t("pageUnderneath")}</p>
      <ul>
        {differences.map((d) => (
          <li key={d.path}>
            <strong>{where(d.path)}</strong>
            <dl>
              <dt>{t("pageUnderneathSaved")}</dt>
              <dd>{held(d.path, d.saved)}</dd>
              <dt>{t("pageUnderneathYours")}</dt>
              <dd>{held(d.path, d.yours)}</dd>
            </dl>
          </li>
        ))}
      </ul>
      <div className="page-underneath-choices">
        <div className="stack">
          <button
            type="button"
            onClick={choose(onKeep, "pageUnderneathKept")}
            aria-describedby={`${id}-keep`}
          >
            {t("pageUnderneathKeep")}
          </button>
          <p className="meta" id={`${id}-keep`}>
            {t("pageUnderneathKeepHint")}
          </p>
        </div>
        <div className="stack">
          <button
            type="button"
            className="secondary"
            onClick={choose(onTake, "pageUnderneathTaken")}
            aria-describedby={`${id}-take`}
          >
            {t("pageUnderneathTake")}
          </button>
          <p className="meta" id={`${id}-take`}>
            {t("pageUnderneathTakeHint")}
          </p>
        </div>
      </div>
    </section>
  );
}

/** What is wrong at one field, said under it; nothing where nothing is. */
export function Problems({ path, problems }: { path: string; problems: readonly FormProblem[] }) {
  const { t } = useT();
  const mine = problems.filter((p) => p.path === path);
  if (mine.length === 0) return null;
  return (
    <p className="field-error" id={`${fieldId(path)}-error`}>
      {mine
        .map((p) =>
          p.code === "link"
            ? t(p.link?.problem === "brackets" ? "pageProblem_link_brackets" : "pageProblem_link", {
                address: p.link?.address || "…",
              })
            : t(problemKey(p.code)),
        )
        .join(" ")}
    </p>
  );
}

const describedBy = (path: string, problems: readonly FormProblem[], hint?: string) =>
  [hint, problems.some((p) => p.path === path) ? `${fieldId(path)}-error` : undefined]
    .filter(Boolean)
    .join(" ") || undefined;

/** One line of text, the same in every language: a name, an address, an amount. */
export function Line({
  path,
  label,
  hint,
  value,
  onChange,
  problems,
  type = "text",
}: {
  path: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  problems: readonly FormProblem[];
  type?: "text" | "url" | "date";
}) {
  const id = fieldId(path);
  return (
    <div className="stack">
      <label htmlFor={id}>{label}</label>
      {hint && (
        <p className="meta" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      <input
        id={id}
        type={type}
        value={value}
        autoComplete="off"
        spellCheck={type === "text"}
        aria-invalid={problems.some((p) => p.path === path) || undefined}
        aria-describedby={describedBy(path, problems, hint ? `${id}-hint` : undefined)}
        onChange={(e) => onChange(e.target.value)}
      />
      <Problems path={path} problems={problems} />
    </div>
  );
}

/** One line of text written once per language: a box for each. */
export function Lines({
  path,
  legend,
  hint,
  value,
  onChange,
  langs,
  main,
  problems,
}: FormProps & {
  path: string;
  legend: string;
  hint?: string;
  value: Typed;
  onChange: (value: Typed) => void;
}) {
  const { t } = useT();
  return (
    <fieldset className="page-texts">
      <legend>{legend}</legend>
      {hint && <p className="meta">{hint}</p>}
      {langs.map((lang) => {
        const at = `${path}.${lang}`;
        return (
          <div key={lang} className="stack">
            <label htmlFor={fieldId(at)}>
              {languageName(lang)}
              {lang === main && <span className="meta"> · {t("pageMainLanguage")}</span>}
            </label>
            <input
              id={fieldId(at)}
              type="text"
              lang={lang}
              value={value[lang] ?? ""}
              aria-invalid={problems.some((p) => p.path === at) || undefined}
              aria-describedby={describedBy(at, problems)}
              onChange={(e) => onChange({ ...value, [lang]: e.target.value })}
            />
            <Problems path={at} problems={problems} />
          </div>
        );
      })}
    </fieldset>
  );
}

/**
 * A text with marks, written once per language: for each a box, and over it the buttons that
 * put the marks in ("Bold", "Italic", "Link", and "List" for a body). The buttons type for
 * the person; what the box holds is always plain typing they can read and change.
 */
export function Texts({
  path,
  legend,
  hint,
  value,
  onChange,
  langs,
  main,
  problems,
  list = true,
  rows = 8,
}: FormProps & {
  path: string;
  legend: string;
  hint?: string;
  value: Typed;
  onChange: (value: Typed) => void;
  /** Whether "List" is offered: not where every line is an item already. */
  list?: boolean;
  rows?: number;
}) {
  const { t } = useT();
  const boxes = useRef(new Map<string, HTMLTextAreaElement>());
  /** Where the selection goes once the box holds what a button typed. */
  const select = useRef<{ lang: string; start: number; end: number } | null>(null);
  useEffect(() => {
    const to = select.current;
    if (!to) return;
    select.current = null;
    const box = boxes.current.get(to.lang);
    box?.focus();
    box?.setSelectionRange(to.start, to.end);
  });
  const mark = (lang: string, what: "bold" | "italic" | "link" | "list") => {
    const box = boxes.current.get(lang);
    if (!box) return;
    const text = value[lang] ?? "";
    const [start, end] = [box.selectionStart, box.selectionEnd];
    if (what === "list") {
      // The line the caret is on begins an item.
      const line = text.lastIndexOf("\n", start - 1) + 1;
      onChange({ ...value, [lang]: `${text.slice(0, line)}- ${text.slice(line)}` });
      select.current = { lang, start: start + 2, end: end + 2 };
      return;
    }
    const next = wrapSelection(text, start, end, what, t("pageFormWords"));
    onChange({ ...value, [lang]: next.text });
    select.current = { lang, start: next.start, end: next.end };
  };
  return (
    <fieldset className="page-texts">
      <legend>{legend}</legend>
      {hint && <p className="meta">{hint}</p>}
      {langs.map((lang) => {
        const at = `${path}.${lang}`;
        const name = languageName(lang);
        return (
          <div key={lang} className="stack">
            <label htmlFor={fieldId(at)}>
              {name}
              {lang === main && <span className="meta"> · {t("pageMainLanguage")}</span>}
            </label>
            {/* biome-ignore lint/a11y/useSemanticElements: a toolbar of the box under it, named for its language */}
            <div
              className="page-marks"
              role="group"
              aria-label={t("pageFormMarks", { language: name })}
            >
              <button type="button" className="secondary" onClick={() => mark(lang, "bold")}>
                <strong>{t("pageFormBold")}</strong>
              </button>
              <button type="button" className="secondary" onClick={() => mark(lang, "italic")}>
                <em>{t("pageFormItalic")}</em>
              </button>
              <button type="button" className="secondary" onClick={() => mark(lang, "link")}>
                {t("pageFormLink")}
              </button>
              {list && (
                <button type="button" className="secondary" onClick={() => mark(lang, "list")}>
                  {t("pageFormList")}
                </button>
              )}
            </div>
            <textarea
              id={fieldId(at)}
              lang={lang}
              rows={rows}
              value={value[lang] ?? ""}
              ref={(el) => {
                if (el) boxes.current.set(lang, el);
                else boxes.current.delete(lang);
              }}
              aria-invalid={problems.some((p) => p.path === at) || undefined}
              aria-describedby={describedBy(at, problems)}
              onChange={(e) => onChange({ ...value, [lang]: e.target.value })}
            />
            <Problems path={at} problems={problems} />
          </div>
        );
      })}
    </fieldset>
  );
}

function Check({
  path,
  label,
  checked,
  onChange,
}: {
  path: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="choice" htmlFor={fieldId(path)}>
      <input
        id={fieldId(path)}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

/**
 * Things of one kind in an order: each in a box of its own with "Move up", "Move down" and
 * "Remove", and one button to add another. After a move the button that was pressed keeps
 * the focus, so that it can be pressed again.
 */
function Many<T>({
  path,
  legend,
  one,
  items,
  onChange,
  add,
  blank,
  most,
  children,
  problems,
}: {
  path: string;
  legend: string;
  /** What one of them is called, with its number: "Card 2". */
  one: (n: number) => string;
  items: readonly T[];
  onChange: (items: T[]) => void;
  add: string;
  blank: () => T;
  most: number;
  children: (item: T, index: number, set: (item: T) => void) => ReactNode;
  problems: readonly FormProblem[];
}) {
  const { t } = useT();
  const list = useRef<HTMLFieldSetElement>(null);
  const focus = useRef<string | null>(null);
  const [said, setSaid] = useState("");
  useEffect(() => {
    const to = focus.current;
    if (!to) return;
    focus.current = null;
    list.current?.querySelector<HTMLElement>(`[data-many="${to}"]`)?.focus();
  });
  const move = (from: number, by: -1 | 1) => {
    const to = from + by;
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    [next[from], next[to]] = [next[to] as T, next[from] as T];
    onChange(next);
    // The button that was pressed keeps the focus; at either end, the one for the other way.
    const ended = by === -1 ? to === 0 : to === items.length - 1;
    focus.current = `${path}.${to}.${(by === -1) !== ended ? "up" : "down"}`;
    setSaid(t("pageEditorMoved", { name: one(from + 1), n: to + 1, total: items.length }));
  };
  return (
    <fieldset className="page-many" ref={list}>
      <legend>{legend}</legend>
      <Problems path={path} problems={problems} />
      {items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the things have no ids; the form is redrawn whole when their order changes
        <fieldset key={i} className="page-one">
          <legend>{one(i + 1)}</legend>
          {children(item, i, (next) => onChange(items.map((old, j) => (j === i ? next : old))))}
          <p className="actions">
            <button
              type="button"
              className="secondary"
              data-many={`${path}.${i}.up`}
              disabled={i === 0}
              onClick={() => move(i, -1)}
              aria-label={`${t("pageEditorMoveUp")}: ${one(i + 1)}`}
            >
              {t("pageEditorMoveUp")}
            </button>
            <button
              type="button"
              className="secondary"
              data-many={`${path}.${i}.down`}
              disabled={i === items.length - 1}
              onClick={() => move(i, 1)}
              aria-label={`${t("pageEditorMoveDown")}: ${one(i + 1)}`}
            >
              {t("pageEditorMoveDown")}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                onChange(items.filter((_, j) => j !== i));
                focus.current = `${path}.add`;
                setSaid(t("pageEditorRemoved", { name: one(i + 1) }));
              }}
              aria-label={`${t("pageEditorRemove")}: ${one(i + 1)}`}
            >
              {t("pageEditorRemove")}
            </button>
          </p>
        </fieldset>
      ))}
      <p className="actions">
        <button
          type="button"
          className="secondary"
          data-many={`${path}.add`}
          disabled={items.length >= most}
          onClick={() => onChange([...items, blank()])}
        >
          {add}
        </button>
      </p>
      <p className="visually-hidden" role="status">
        {said}
      </p>
    </fieldset>
  );
}

/**
 * A picture for the page: one chosen from the device and added with what it shows, or one
 * the conference added before. What is added goes through the server's own pipeline, and
 * what it refuses is said here in plain words.
 */
export function PictureField({
  path,
  label,
  slug,
  value,
  images,
  onChange,
  onAdded,
  problems,
  optional = false,
}: {
  path: string;
  label: string;
  slug: string;
  value: string;
  images: readonly PageImageView[];
  onChange: (id: string) => void;
  /** A picture was added to the conference, and is this field's from now on. */
  onAdded: (image: PageImageView) => void;
  problems: readonly FormProblem[];
  optional?: boolean;
}) {
  const { t } = useT();
  const id = fieldId(path);
  const [file, setFile] = useState<File | null>(null);
  const [shows, setShows] = useState("");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const chosen = images.find((image) => image.id === value);
  // An upload can take a while, and the form is written in meanwhile. The picture is given
  // to the form as it is when the upload ends, and never to the one that began it: that
  // one would put back every box as it was then.
  const added = useRef(onAdded);
  added.current = onAdded;

  async function add() {
    if (busy) return;
    if (!file) return setRefused(t("filesNeedFile"));
    if (!shows.trim()) return setRefused(t("filesNeedDescription"));
    setBusy(true);
    setRefused("");
    const res = await uploadPagePicture({ slug, description: shows.trim(), file });
    setBusy(false);
    if (!res.ok) {
      const why = refusalOfUpload(res);
      const own: Partial<Record<string, MessageKey>> = {
        too_many_pictures: "pagePictureTooMany",
        forbidden: "pageEditorNoAccess",
        not_found: "pageEditorNoAccess",
      };
      const key = own[res.error] ?? (why.key.startsWith("files") ? why.key : "pagePictureFailed");
      return setRefused(
        t(key, {
          megabytes: PAGE.maxMegabytes,
          kinds: kindsText(t, FILE_KINDS),
          max: PAGE.maxImages,
          ...why.vars,
        }),
      );
    }
    // The form takes the new picture as its own (and, for a picture section, what was
    // written of it as the beginning of its text alternative).
    added.current({ ...res.data, addedAt: "", draft: false, published: false, previous: false });
    setFile(null);
    setShows("");
    if (input.current) input.current.value = "";
  }

  return (
    <fieldset className="page-picture-field">
      <legend>{label}</legend>
      {chosen ? (
        <div className="page-picture-chosen">
          <img
            src={pageImageAddress(slug, chosen.id, "small")}
            alt={chosen.description}
            width={chosen.width}
            height={chosen.height}
          />
          <p className="meta">{chosen.description}</p>
        </div>
      ) : (
        <p className="meta">{t("pagePictureNone")}</p>
      )}
      <Problems path={path} problems={problems} />
      {images.length > 0 && (
        <div className="stack">
          <label htmlFor={id}>{t("pagePictureUse")}</label>
          <select
            id={id}
            value={value}
            aria-describedby={describedBy(path, problems)}
            onChange={(e) => onChange(e.target.value)}
          >
            <option value="">{t(optional ? "pagePictureNone" : "pagePictureChoose")}</option>
            {images.map((image) => (
              <option key={image.id} value={image.id}>
                {image.description} ({image.width} × {image.height})
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="stack">
        <label htmlFor={`${id}-file`}>{t("pagePictureFile")}</label>
        <input
          id={`${id}-file`}
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </div>
      <div className="stack">
        <label htmlFor={`${id}-shows`}>{t("pagePictureDescribe")}</label>
        <p className="meta" id={`${id}-shows-hint`}>
          {t("pageFieldAltHint")}
        </p>
        <input
          id={`${id}-shows`}
          type="text"
          value={shows}
          aria-describedby={`${id}-shows-hint`}
          onChange={(e) => setShows(e.target.value)}
        />
      </div>
      <p className="actions">
        <button type="button" className="secondary" disabled={busy} onClick={add}>
          {t(busy ? "pagePictureAdding" : "pagePictureAdd")}
        </button>
      </p>
      <p className="field-error" role="alert">
        {refused}
      </p>
    </fieldset>
  );
}

/** A button of the page: where it leads, and its words. */
function ButtonFields({
  path,
  value,
  onChange,
  config,
  anchors,
  ...form
}: FormProps & {
  path: string;
  value: ButtonForm;
  onChange: (value: ButtonForm) => void;
  config: ConferenceConfig;
  /** The page's other sections, by anchor, with what each is called. */
  anchors: readonly { anchor: string; name: string }[];
}) {
  const { lang, t } = useT();
  const to = fieldId(`${path}.to`);
  return (
    <>
      <div className="stack">
        <label htmlFor={to}>{t("pageFieldButtonTo")}</label>
        <select
          id={to}
          value={value.to}
          onChange={(e) => onChange({ ...value, to: e.target.value as ButtonForm["to"] })}
        >
          {(["start", "format", "section", "link"] as const).map((kind) => (
            <option key={kind} value={kind}>
              {t(`pageButtonTo_${kind}`)}
            </option>
          ))}
        </select>
      </div>
      {value.to === "format" && (
        <div className="stack">
          <label htmlFor={fieldId(`${path}.format`)}>{t("pageFieldFormat")}</label>
          <select
            id={fieldId(`${path}.format`)}
            value={value.format}
            aria-describedby={describedBy(`${path}.format`, form.problems)}
            onChange={(e) => onChange({ ...value, format: e.target.value })}
          >
            <option value="">{t("pageChoose")}</option>
            {config.submissionTypes.map((type) => (
              <option key={type.key} value={type.key}>
                {localize(type.name, lang, config.defaultLanguage)}
              </option>
            ))}
          </select>
          <Problems path={`${path}.format`} problems={form.problems} />
        </div>
      )}
      {value.to === "section" && (
        <div className="stack">
          <label htmlFor={fieldId(`${path}.section`)}>{t("pageFieldSection")}</label>
          <select
            id={fieldId(`${path}.section`)}
            value={value.section}
            aria-describedby={describedBy(`${path}.section`, form.problems)}
            onChange={(e) => onChange({ ...value, section: e.target.value })}
          >
            <option value="">{t("pageChoose")}</option>
            {anchors.map((a) => (
              <option key={a.anchor} value={a.anchor}>
                {a.name} (#{a.anchor})
              </option>
            ))}
          </select>
          <Problems path={`${path}.section`} problems={form.problems} />
        </div>
      )}
      {value.to === "link" && (
        <Line
          path={`${path}.href`}
          label={t("pageFieldAddress")}
          hint={t("pageFieldAddressHint")}
          type="url"
          value={value.href}
          onChange={(href) => onChange({ ...value, href })}
          problems={form.problems}
        />
      )}
      <Lines
        {...form}
        path={`${path}.label`}
        legend={t("pageFieldButtonLabel")}
        hint={
          value.to === "start" || value.to === "format" ? t("pageFieldButtonLabelHint") : undefined
        }
        value={value.label}
        onChange={(label) => onChange({ ...value, label })}
      />
    </>
  );
}

/** The form of one section: what every section has, then what its kind has. */
export function SectionFields({
  form,
  onChange,
  slug,
  config,
  images,
  onPictureAdded,
  anchors,
  ...props
}: FormProps & {
  form: SectionForm;
  onChange: (form: SectionForm) => void;
  slug: string;
  config: ConferenceConfig;
  images: readonly PageImageView[];
  onPictureAdded: (image: PageImageView) => void;
  anchors: readonly { anchor: string; name: string }[];
}) {
  const { t } = useT();
  const none = (): Typed => Object.fromEntries(props.langs.map((lang) => [lang, ""]));
  const blankButton = (): ButtonForm => ({
    to: "start",
    label: none(),
    format: "",
    section: "",
    href: "",
  });
  const fromSettings =
    form.kind === "hero" ||
    form.kind === "formats" ||
    form.kind === "dates" ||
    form.kind === "contact";
  const headed = "heading" in form;
  return (
    <>
      <p className="meta">{t(kindKey(form.kind))}</p>
      {fromSettings && <p className="notice">{t("pageFormFromSettings")}</p>}
      {headed && (
        <Lines
          {...props}
          path="heading"
          legend={t("pageFieldHeading")}
          hint={
            form.kind === "formats" || form.kind === "dates" ? t("pageFieldHeadingOwn") : undefined
          }
          value={form.heading}
          onChange={(heading) => onChange({ ...form, heading })}
        />
      )}
      {"part" in form && (
        <Check
          path="part"
          label={t("pageFieldPart")}
          checked={form.part}
          onChange={(part) => onChange({ ...form, part })}
        />
      )}

      {form.kind === "hero" && (
        <>
          <Lines
            {...props}
            path="note"
            legend={t("pageFieldNote")}
            value={form.note}
            onChange={(note) => onChange({ ...form, note })}
          />
          <Many
            path="buttons"
            legend={t("pageFieldButtons")}
            one={(n) => t("pageOneButton", { n })}
            items={form.buttons}
            onChange={(buttons) => onChange({ ...form, buttons })}
            add={t("pageAddButton")}
            blank={blankButton}
            most={PAGE.buttons}
            problems={props.problems}
          >
            {(button, i, set) => (
              <ButtonFields
                {...props}
                path={`buttons.${i}`}
                value={button}
                onChange={set}
                config={config}
                anchors={anchors}
              />
            )}
          </Many>
        </>
      )}

      {form.kind === "text" && (
        <>
          <Lines
            {...props}
            path="label"
            legend={t("pageFieldLabel")}
            value={form.label}
            onChange={(label) => onChange({ ...form, label })}
          />
          <Texts
            {...props}
            path="body"
            legend={t("pageFieldBody")}
            hint={t("pageFieldBodyHint")}
            value={form.body}
            onChange={(body) => onChange({ ...form, body })}
            rows={12}
          />
        </>
      )}

      {form.kind === "list" && (
        <>
          <Check
            path="numbered"
            label={t("pageFieldNumbered")}
            checked={form.numbered}
            onChange={(numbered) => onChange({ ...form, numbered })}
          />
          <Check
            path="folded"
            label={t("pageFieldFolded")}
            checked={form.folded}
            onChange={(folded) => onChange({ ...form, folded })}
          />
          <Texts
            {...props}
            path="items"
            legend={t("pageFieldItems")}
            hint={t("pageFieldItemsHint")}
            value={form.items}
            onChange={(items) => onChange({ ...form, items })}
            list={false}
          />
        </>
      )}

      {form.kind === "picture" && (
        <>
          <PictureField
            path="image"
            label={t("pageFieldPicture")}
            slug={slug}
            value={form.image}
            images={images}
            onChange={(image) => {
              // What was written of the picture when it was added is where its text
              // alternative begins, in the main language, unless one is written already.
              const shows = images.find((i) => i.id === image)?.description ?? "";
              const alt = form.alt[props.main] ? form.alt : { ...form.alt, [props.main]: shows };
              onChange({ ...form, image, alt });
            }}
            onAdded={(image) => {
              onPictureAdded(image);
              const alt = form.alt[props.main]
                ? form.alt
                : { ...form.alt, [props.main]: image.description };
              onChange({ ...form, image: image.id, alt });
            }}
            problems={props.problems}
          />
          <Lines
            {...props}
            path="alt"
            legend={t("pageFieldAlt")}
            hint={t("pageFieldAltHint")}
            value={form.alt}
            onChange={(alt) => onChange({ ...form, alt })}
          />
          <Lines
            {...props}
            path="caption"
            legend={t("pageFieldCaption")}
            value={form.caption}
            onChange={(caption) => onChange({ ...form, caption })}
          />
          <Texts
            {...props}
            path="body"
            legend={t("pageFieldBodyBeside")}
            hint={t("pageFieldBodyHint")}
            value={form.body}
            onChange={(body) => onChange({ ...form, body })}
          />
        </>
      )}

      {form.kind === "logos" && (
        <Many
          path="items"
          legend={t("pageFieldLogos")}
          one={(n) => t("pageOneLogo", { n })}
          items={form.items}
          onChange={(items) => onChange({ ...form, items })}
          add={t("pageAddLogo")}
          blank={() => ({ image: "", name: "", href: "" })}
          most={PAGE.logos}
          problems={props.problems}
        >
          {(logo, i, set) => (
            <>
              <PictureField
                path={`items.${i}.image`}
                label={t("pageFieldPicture")}
                slug={slug}
                value={logo.image}
                images={images}
                onChange={(image) => set({ ...logo, image })}
                onAdded={(image) => {
                  onPictureAdded(image);
                  set({ ...logo, image: image.id, name: logo.name || image.description });
                }}
                problems={props.problems}
              />
              <Line
                path={`items.${i}.name`}
                label={t("pageFieldLogoName")}
                hint={t("pageFieldLogoNameHint")}
                value={logo.name}
                onChange={(name) => set({ ...logo, name })}
                problems={props.problems}
              />
              <Line
                path={`items.${i}.href`}
                label={t("pageFieldAddress")}
                hint={t("pageFieldAddressHint")}
                type="url"
                value={logo.href}
                onChange={(href) => set({ ...logo, href })}
                problems={props.problems}
              />
            </>
          )}
        </Many>
      )}

      {form.kind === "cards" && (
        <Many
          path="cards"
          legend={t("pageFieldCards")}
          one={(n) => t("pageOneCard", { n })}
          items={form.cards}
          onChange={(cards) => onChange({ ...form, cards })}
          add={t("pageAddCard")}
          blank={() => ({ label: none(), title: none(), lines: [] })}
          most={PAGE.cards}
          problems={props.problems}
        >
          {(card, i, set) => (
            <>
              <Lines
                {...props}
                path={`cards.${i}.title`}
                legend={t("pageFieldCardTitle")}
                value={card.title}
                onChange={(title) => set({ ...card, title })}
              />
              <Lines
                {...props}
                path={`cards.${i}.label`}
                legend={t("pageFieldCardLabel")}
                value={card.label}
                onChange={(label) => set({ ...card, label })}
              />
              <Many
                path={`cards.${i}.lines`}
                legend={t("pageFieldLines")}
                one={(n) => t("pageOneLine", { n })}
                items={card.lines}
                onChange={(lines) => set({ ...card, lines })}
                add={t("pageAddLine")}
                blank={() => ({ text: none(), amount: "" })}
                most={PAGE.cardLines}
                problems={props.problems}
              >
                {(line, j, setLine) => (
                  <>
                    <Lines
                      {...props}
                      path={`cards.${i}.lines.${j}.text`}
                      legend={t("pageFieldLineText")}
                      value={line.text}
                      onChange={(text) => setLine({ ...line, text })}
                    />
                    <Line
                      path={`cards.${i}.lines.${j}.amount`}
                      label={t("pageFieldAmount")}
                      value={line.amount}
                      onChange={(amount) => setLine({ ...line, amount })}
                      problems={props.problems}
                    />
                  </>
                )}
              </Many>
            </>
          )}
        </Many>
      )}

      {form.kind === "people" && (
        <Many
          path="people"
          legend={t("pageFieldPeople")}
          one={(n) => form.people[n - 1]?.name.trim() || t("pageOnePerson", { n })}
          items={form.people}
          onChange={(people) => onChange({ ...form, people })}
          add={t("pageAddPerson")}
          blank={() => ({ name: "", role: none(), links: [], image: "" })}
          most={PAGE.people}
          problems={props.problems}
        >
          {(person, i, set) => (
            <>
              <Line
                path={`people.${i}.name`}
                label={t("pageFieldName")}
                value={person.name}
                onChange={(name) => set({ ...person, name })}
                problems={props.problems}
              />
              <Lines
                {...props}
                path={`people.${i}.role`}
                legend={t("pageFieldRole")}
                value={person.role}
                onChange={(role) => set({ ...person, role })}
              />
              <Many
                path={`people.${i}.links`}
                legend={t("pageFieldLinks")}
                one={(n) => t("pageOneLink", { n })}
                items={person.links}
                onChange={(links) => set({ ...person, links })}
                add={t("pageAddLink")}
                blank={() => ({ label: "", href: "" })}
                most={PAGE.personLinks}
                problems={props.problems}
              >
                {(link, j, setLink) => (
                  <>
                    <Line
                      path={`people.${i}.links.${j}.label`}
                      label={t("pageFieldLinkLabel")}
                      value={link.label}
                      onChange={(label) => setLink({ ...link, label })}
                      problems={props.problems}
                    />
                    <Line
                      path={`people.${i}.links.${j}.href`}
                      label={t("pageFieldAddress")}
                      hint={t("pageFieldAddressHint")}
                      type="url"
                      value={link.href}
                      onChange={(href) => setLink({ ...link, href })}
                      problems={props.problems}
                    />
                  </>
                )}
              </Many>
              <PictureField
                path={`people.${i}.image`}
                label={t("pageFieldPersonPicture")}
                slug={slug}
                value={person.image}
                images={images}
                onChange={(image) => set({ ...person, image })}
                onAdded={(image) => {
                  onPictureAdded(image);
                  set({ ...person, image: image.id });
                }}
                problems={props.problems}
                optional
              />
            </>
          )}
        </Many>
      )}

      {form.kind === "button" && (
        <ButtonFields
          {...props}
          path="button"
          value={form.button}
          onChange={(button) => onChange({ ...form, button })}
          config={config}
          anchors={anchors}
        />
      )}

      {form.kind === "dates" && (
        <Many
          path="extra"
          legend={t("pageFieldExtra")}
          one={(n) => t("pageOneDate", { n })}
          items={form.extra}
          onChange={(extra) => onChange({ ...form, extra })}
          add={t("pageAddDate")}
          blank={() => ({ on: "", shown: none(), label: none() })}
          most={PAGE.extraDates}
          problems={props.problems}
        >
          {(date, i, set) => (
            <>
              <Line
                path={`extra.${i}.on`}
                label={t("pageFieldDay")}
                hint={t("pageFieldDayHint")}
                type="date"
                value={date.on}
                onChange={(on) => set({ ...date, on })}
                problems={props.problems}
              />
              <Lines
                {...props}
                path={`extra.${i}.label`}
                legend={t("pageFieldWhat")}
                value={date.label}
                onChange={(label) => set({ ...date, label })}
              />
              <Lines
                {...props}
                path={`extra.${i}.shown`}
                legend={t("pageFieldShown")}
                hint={t("pageFieldShownHint")}
                value={date.shown}
                onChange={(shown) => set({ ...date, shown })}
              />
            </>
          )}
        </Many>
      )}

      <Line
        path="anchor"
        label={t("pageFieldAnchor")}
        hint={t("pageFieldAnchorHint")}
        value={form.anchor}
        onChange={(anchor) => onChange({ ...form, anchor })}
        problems={props.problems}
      />
      <Lines
        {...props}
        path="menu"
        legend={t("pageFieldMenu")}
        hint={t("pageFieldMenuHint")}
        value={form.menu}
        onChange={(menu) => onChange({ ...form, menu })}
      />
    </>
  );
}

/** The kinds of section a page can have, for "Add a section": each in plain words. */
export function KindChoice({
  id,
  value,
  onChange,
  taken,
}: {
  id: string;
  value: PageSectionKind;
  onChange: (kind: PageSectionKind) => void;
  /** The kinds the page has already and can have only once. */
  taken: readonly PageSectionKind[];
}) {
  const { t } = useT();
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value as PageSectionKind)}>
      {PAGE_SECTION_KINDS.filter((kind) => !taken.includes(kind)).map((kind) => (
        <option key={kind} value={kind}>
          {t(kindKey(kind))}
        </option>
      ))}
    </select>
  );
}
