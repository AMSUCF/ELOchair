import type { ConferencePage, PageSection, PageSectionKind } from "@elochair/schema";
import {
  localize,
  pageImageIds,
  publishNotes,
  publishProblems,
  SETTINGS_SECTION_KINDS,
  textLanguagesFor,
} from "@elochair/schema/pure";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import {
  type ApiResult,
  api,
  type ConferenceDetail,
  type Me,
  type PageDraft,
  type PageImageView,
} from "../api";
import { fieldId, RestoredNotice } from "../forms";
import { LANG_NAMES, LANGS, type MessageKey, useT } from "../i18n";
import { ManageMenu } from "../manage";
import {
  KindChoice,
  kindShortKey,
  Lines,
  Problems,
  SectionFields,
  Underneath,
} from "../pageEditorParts";
import {
  buttonsLeadingTo,
  emptyForm,
  type FormProblem,
  formDifferences,
  fromForm,
  incompleteKey,
  pageChanges,
  refusalWords,
  type SectionForm,
  sameForm,
  sameShape,
  sectionName,
  type Typed,
  toForm,
} from "../pageForm";
import { OwnPage } from "../pageView";
import { nobodySignedIn, SignInHere } from "../signIn";
import { Localized, PageHeading, useHashTarget } from "../ui";
import { useApi } from "../useApi";
import { useUnsaved } from "../useUnsaved";

/*
 * "Manage conference → Conference page" (spec 06, step 2): the sections of the conference's
 * own page, in order, each with Edit, Move up, Move down and Remove; "Add a section"; a
 * preview of the draft as a visitor will see it; Publish, with what it would change; and
 * "Bring back the previous page".
 *
 * Every change is saved in the draft at once and is public only when it is published. A save
 * names the version of the page it was made on: where another chair has changed the page
 * meanwhile, nothing is overwritten, and the page says so. Once the page is loaded as it is
 * now, a form that is open is held against what is saved now (useTyped): where the same thing
 * was saved by someone else, the chair is shown both and chooses before anything is replaced.
 */

/** Which form is open: a section's, by its anchor, or a new section's, of a kind. */
type Open =
  | { anchor: string }
  /** `again`: what was typed in a section that someone else removed meanwhile. */
  | { kind: PageSectionKind; again?: SectionForm }
  | null;

type Asking = "publish" | "restore" | "reset" | { remove: string } | null;

/** What a section is called in the editor: its heading or menu name, else its kind and anchor. */
function useSectionNames(main: string) {
  const { lang, t } = useT();
  return useCallback(
    (section: PageSection) =>
      sectionName(section, lang, main) ??
      t("pageEditorUnnamed", { kind: t(kindShortKey(section.kind)), anchor: section.anchor }),
    [lang, main, t],
  );
}

export function PageEditorPage() {
  const { slug = "" } = useParams();
  const { lang, t } = useT();
  const conf = useApi<ConferenceDetail>(`/api/conferences/${slug}`);
  const me = useApi<Me>("/api/me");
  const at = `/api/conferences/${slug}/page`;
  const [answer, setAnswer] = useState<ApiResult<PageDraft> | null>(null);
  /**
   * The section whose form is open, or a new one of a kind. By its anchor, never by its place:
   * where the page is read again with its sections in another order, the form stays with its
   * section, and with what was typed in it.
   */
  const [open, setOpen] = useState<Open>(null);
  /**
   * What is typed and not saved in the form that is open, and how to stop keeping it under
   * that form's own name in this browser; null where nothing is typed.
   */
  const typedIn = useRef<{ form: SectionForm; forget: () => void } | null>(null);
  const [adding, setAdding] = useState<PageSectionKind>("text");
  const [asking, setAsking] = useState<Asking>(null);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [message, setMessage] = useState("");
  /** Pictures added on this visit, before the page has read its pictures again. */
  const [added, setAdded] = useState<PageImageView[]>([]);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  /** What takes the focus once the page is drawn again: the status line, or a control. */
  const focusAfter = useRef<string | null>(null);

  const load = useCallback(async () => {
    const res = await api<PageDraft>(`${at}/draft`);
    setAnswer(res);
    setAdded([]);
    return res;
  }, [at]);
  useEffect(() => {
    setAnswer(null);
    load();
  }, [load]);
  useEffect(() => {
    const to = focusAfter.current;
    if (!to) return;
    focusAfter.current = null;
    // To a control, or to what is said where the control is not there.
    const control =
      to === "status" ? null : document.querySelector<HTMLElement>(`[data-focus="${to}"]`);
    (control ?? statusRef.current)?.focus();
  });

  const main = conf?.ok ? conf.data.config.defaultLanguage : "en";
  const nameOf = useSectionNames(main);
  const langs = useMemo(() => (conf?.ok ? textLanguagesFor(conf.data.config) : []), [conf]);

  // Nobody is signed in: the sign-in form, as on the conference's other management pages.
  if (me && nobodySignedIn(me)) {
    return <SignInHere title={t("pageEditorTitle")} why={t("chairsNeedSignIn")} />;
  }
  if (!conf || !answer || !me) return <p role="status">{t("loading")}</p>;
  if (!conf.ok) return <PageHeading>{t("confNotFound")}</PageHeading>;
  if (!answer.ok) {
    return (
      <>
        <PageHeading>{t("pageEditorTitle")}</PageHeading>
        <p role="alert">{t(answer.status === 403 ? "pageEditorNoAccess" : "errorGeneric")}</p>
      </>
    );
  }
  const view = answer.data;
  const config = conf.data.config;
  const draft = view.draft;
  const personId = me.ok && me.data.kind === "person" ? (me.data.person?.id ?? null) : null;
  const images = [...view.images, ...added.filter((a) => !view.images.some((i) => i.id === a.id))];
  const changes = pageChanges(view.published, draft);
  // Something to publish: the draft says something the public page does not.
  const differs = !view.draftIsPublished && (changes.sections.length > 0 || changes.share);

  const say = (text: string, focus = "status") => {
    setMessage(text);
    focusAfter.current = focus;
  };

  /** Send a change, and take the page as the server then has it. Says what went wrong. */
  async function send(
    path: "draft" | "publish" | "restore" | "reset",
    body: Record<string, unknown>,
  ): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    const res = await api<PageDraft>(`${at}/${path}`, {
      method: path === "draft" ? "PUT" : "POST",
      body: { version: view.version, ...body },
    });
    setBusy(false);
    if (res.ok) {
      setAnswer(res);
      setAdded([]);
      setStale(false);
      return true;
    }
    const why = refusalWords(res);
    if (why === "stale") {
      setStale(true);
      focusAfter.current = "stale";
    } else say(t(why.key, why.vars));
    return false;
  }
  const saveDraft = (page: ConferencePage) => send("draft", { page });

  async function move(index: number, by: -1 | 1) {
    const to = index + by;
    const section = draft.sections[index];
    if (!section || to < 0 || to >= draft.sections.length) return;
    const sections = [...draft.sections];
    [sections[index], sections[to]] = [sections[to] as PageSection, section];
    if (await saveDraft({ ...draft, sections })) {
      // The button that was pressed keeps the focus, to be pressed again; where the section
      // can go no further that way, the button for the other way takes it.
      const ended =
        by === -1 ? to === 0 || sections[to - 1]?.kind === "hero" : to === sections.length - 1;
      say(
        t("pageEditorMoved", { name: nameOf(section), n: to + 1, total: sections.length }),
        `${section.anchor}:${(by === -1) !== ended ? "up" : "down"}`,
      );
    }
  }

  async function remove(anchor: string) {
    const section = draft.sections.find((s) => s.anchor === anchor);
    if (!section) return;
    const sections = draft.sections.filter((s) => s.anchor !== anchor);
    if (await saveDraft({ ...draft, sections })) {
      setAsking(null);
      say(t("pageEditorRemoved", { name: nameOf(section) }));
    }
  }

  async function act(step: "publish" | "restore" | "reset", done: MessageKey) {
    if (await send(step, {})) {
      setAsking(null);
      setOpen(null);
      say(t(done));
    }
  }

  /** The page as it is now, after someone else changed it; the form that is open stays open. */
  async function reload() {
    const was =
      open !== null && "anchor" in open
        ? draft.sections.find((s) => s.anchor === open.anchor)
        : undefined;
    const res = await load();
    setStale(false);
    if (res.ok && was && !res.data.draft.sections.some((s) => s.anchor === was.anchor)) {
      // The section whose form is open is no longer on the page. What was typed in it is
      // not lost: it is the beginning of a new section, which saving puts back.
      const left = typedIn.current;
      // It is kept from now on as the new section's text, and no longer under the name of
      // the section that is gone: there it would wait for a section of that name.
      left?.forget();
      typedIn.current = null;
      setOpen(left ? { kind: left.form.kind, again: left.form } : null);
      say(t(left ? "pageSectionGone" : "pageSectionGoneEmpty", { name: nameOf(was) }));
      return;
    }
    // To the form's own notice where the same thing was saved meanwhile, else to this line.
    say(t("pageReloaded"), "underneath");
  }

  const missing = publishProblems(draft);
  const buttonWords = (words: Record<string, string> | undefined) =>
    (words ? localize(words, lang, main) : "") || t("pageKindShort_button");

  /** The top of the page stays at the top: nothing moves above it, and it does not move. */
  const fixed = (index: number) => draft.sections[index]?.kind === "hero";
  const once = draft.sections.map((s) => s.kind).filter((k) => SETTINGS_SECTION_KINDS.includes(k));
  const others = (anchor: string | null) =>
    draft.sections
      .filter((s) => s.anchor !== anchor)
      .map((s) => ({ anchor: s.anchor, name: nameOf(s) }));
  const editorOf = (target: NonNullable<Open>) => {
    const found =
      "anchor" in target ? draft.sections.findIndex((s) => s.anchor === target.anchor) : -1;
    const index = found === -1 ? null : found;
    const section = index === null ? null : (draft.sections[index] ?? null);
    const kind = "kind" in target ? target.kind : section?.kind;
    if (!kind) return null;
    return (
      <SectionEditor
        key={section ? section.anchor : `new:${kind}`}
        slug={slug}
        personId={personId}
        version={view.version}
        section={section}
        kind={kind}
        langs={langs}
        main={main}
        config={config}
        images={images}
        anchors={others(section?.anchor ?? null)}
        busy={busy}
        initial={"again" in target ? target.again : undefined}
        onTyped={(form, forget) => {
          typedIn.current = form ? { form, forget } : null;
        }}
        onPictureAdded={(image) => setAdded((was) => [...was, image])}
        onCancel={() => {
          setOpen(null);
          focusAfter.current = section ? `${section.anchor}:edit` : "add";
        }}
        onSave={async (made) => {
          const sections =
            index === null
              ? // A new top of the page goes to the top; anything else to the end.
                made.kind === "hero"
                ? [made, ...draft.sections]
                : [...draft.sections, made]
              : draft.sections.map((old, i) => (i === index ? made : old));
          // A button that led to this section by its old address follows it to the new one.
          const renamed = section && section.anchor !== made.anchor ? section.anchor : null;
          const page: ConferencePage = renamed
            ? (JSON.parse(JSON.stringify({ ...draft, sections }), (key, value) =>
                key === "section" && value === renamed ? made.anchor : value,
              ) as ConferencePage)
            : { ...draft, sections };
          const saved = await saveDraft(page);
          if (saved) {
            setOpen(null);
            say(t("pageEditorSaved"), `${made.anchor}:edit`);
          }
          return saved;
        }}
      />
    );
  };

  return (
    <div className="page-editor">
      <PageHeading title={t("pageEditorTitle")}>{t("pageEditorTitle")}</PageHeading>
      <p className="meta">
        <Localized text={config.title} fallback={config.defaultLanguage} />
      </p>
      <ManageMenu slug={slug} me={me.ok ? me.data : null} />
      <p className="guidelines">{t("pageEditorGuide")}</p>

      <p className="status-line" role="status" tabIndex={-1} ref={statusRef}>
        {message}
      </p>
      {stale && (
        <div className="notice stack wide" role="alert">
          <p>{t("pageStale")}</p>
          <button type="button" className="secondary" data-focus="stale" onClick={reload}>
            {t("pageStaleReload")}
          </button>
        </div>
      )}

      <section aria-labelledby="page-state" className="page-state">
        <h2 id="page-state">{t("pageStateTitle")}</h2>
        <p>
          {t(!view.published ? "pageStateNone" : differs ? "pageStateDiffers" : "pageStateSame")}
        </p>
        {asking === "publish" && missing.length > 0 ? (
          <div className="notice stack wide">
            <p>{t(incompleteKey(missing))}</p>
            <p className="actions">
              <button
                type="button"
                className="secondary"
                data-focus="confirm"
                onClick={() => {
                  setAsking(null);
                  focusAfter.current = "publish";
                }}
              >
                {t("pageEditorClose")}
              </button>
            </p>
          </div>
        ) : asking === "publish" ? (
          <div className="notice stack wide">
            {!view.published && (
              <p>{t(draft.sections.length > 0 ? "pagePublishFirst" : "pagePublishEmpty")}</p>
            )}
            {view.published && (
              <>
                <p>{t("pagePublishSummary")}</p>
                <ul className="page-changes">
                  {changes.sections.map((change) => (
                    <li key={`${change.what}-${change.anchor}`}>
                      {t(`pageChange_${change.what}`, { name: nameOf(change.section) })}
                    </li>
                  ))}
                  {changes.share && <li>{t("pageChange_share")}</li>}
                </ul>
              </>
            )}
            {/* What a call usually shows and this page does not: said, and the chairs' to decide. */}
            {publishNotes(draft).map((note) => (
              <p key={note} className="page-publish-note">
                {t(`pagePublishNote_${note}`)}
              </p>
            ))}
            <p className="actions">
              <button
                type="button"
                disabled={busy}
                data-focus="confirm"
                onClick={() => act("publish", "pagePublished")}
              >
                {t("pagePublishConfirm")}
              </button>
              <button type="button" className="secondary" onClick={() => setAsking(null)}>
                {t("pageEditorCancel")}
              </button>
            </p>
          </div>
        ) : asking === "restore" || asking === "reset" ? (
          <div className="notice stack wide">
            <p>{t(asking === "restore" ? "pageRestoreAsk" : "pageResetAsk")}</p>
            <p className="actions">
              <button
                type="button"
                disabled={busy}
                data-focus="confirm"
                onClick={() =>
                  asking === "restore"
                    ? act("restore", "pageRestored")
                    : act("reset", "pageResetDone")
                }
              >
                {t(asking === "restore" ? "pageRestoreYes" : "pageResetYes")}
              </button>
              <button type="button" className="secondary" onClick={() => setAsking(null)}>
                {t("pageEditorCancel")}
              </button>
            </p>
          </div>
        ) : (
          <p className="actions">
            <button
              type="button"
              disabled={!differs || busy}
              data-focus="publish"
              onClick={() => {
                setAsking("publish");
                focusAfter.current = "confirm";
              }}
            >
              {t("pagePublish")}
            </button>
            {view.hasPrevious && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setAsking("restore");
                  focusAfter.current = "confirm";
                }}
              >
                {t("pageRestore")}
              </button>
            )}
            {view.published && differs && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setAsking("reset");
                  focusAfter.current = "confirm";
                }}
              >
                {t("pageReset")}
              </button>
            )}
          </p>
        )}
      </section>

      <section aria-labelledby="page-sections">
        <h2 id="page-sections">{t("pageEditorSections")}</h2>
        {draft.sections.length === 0 && <p>{t("pageEditorEmpty")}</p>}
        {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the role with the markers */}
        <ol className="page-sections" role="list" ref={listRef}>
          {draft.sections.map((section, i) => {
            const name = nameOf(section);
            const editing = open !== null && "anchor" in open && open.anchor === section.anchor;
            const removing = typeof asking === "object" && asking?.remove === section.anchor;
            const leading = removing ? buttonsLeadingTo(draft, section.anchor) : [];
            return (
              <li key={section.anchor} className="card">
                <h3>
                  <span className="page-section-number" aria-hidden="true">
                    {i + 1}
                  </span>{" "}
                  {editing ? t("pageEditorEditing", { name }) : name}
                </h3>
                <p className="meta">
                  {t(kindShortKey(section.kind))} · #{section.anchor}
                </p>
                {editing ? (
                  editorOf({ anchor: section.anchor })
                ) : removing && leading.length > 0 ? (
                  // A button of the page leads here: it would lead nowhere. Which button,
                  // where it is, and what to do, before anything is sent.
                  <div className="notice stack wide">
                    <p>{t("pageEditorRemoveLed", { name })}</p>
                    <ul className="page-changes">
                      {leading.map((led) => (
                        <li key={`${led.in.anchor}:${JSON.stringify(led.button)}`}>
                          {t("pageEditorRemoveLedBy", {
                            button: buttonWords(led.button.label),
                            section: nameOf(led.in),
                          })}
                        </li>
                      ))}
                    </ul>
                    <p>{t("pageEditorRemoveLedDo")}</p>
                    <p className="actions">
                      {[...new Map(leading.map((led) => [led.in.anchor, led.in])).values()].map(
                        (inside, n) => (
                          <button
                            type="button"
                            key={inside.anchor}
                            data-focus={n === 0 ? "confirm" : undefined}
                            onClick={() => {
                              setAsking(null);
                              setOpen({ anchor: inside.anchor });
                            }}
                          >
                            {t("pageEditorRemoveLedEdit", { section: nameOf(inside) })}
                          </button>
                        ),
                      )}
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => {
                          setAsking(null);
                          focusAfter.current = `${section.anchor}:remove`;
                        }}
                      >
                        {t("pageEditorClose")}
                      </button>
                    </p>
                  </div>
                ) : removing ? (
                  <div className="notice stack wide">
                    <p>{t("pageEditorRemoveAsk", { name })}</p>
                    <p className="actions">
                      <button
                        type="button"
                        className="danger"
                        disabled={busy}
                        data-focus="confirm"
                        onClick={() => remove(section.anchor)}
                      >
                        {t("pageEditorRemoveYes")}
                      </button>
                      <button type="button" className="secondary" onClick={() => setAsking(null)}>
                        {t("pageEditorCancel")}
                      </button>
                    </p>
                  </div>
                ) : (
                  <p className="actions">
                    <button
                      type="button"
                      className="secondary"
                      data-focus={`${section.anchor}:edit`}
                      disabled={open !== null}
                      onClick={() => setOpen({ anchor: section.anchor })}
                      aria-label={`${t("pageEditorEdit")}: ${name}`}
                    >
                      {t("pageEditorEdit")}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      data-focus={`${section.anchor}:up`}
                      disabled={busy || open !== null || i === 0 || fixed(i) || fixed(i - 1)}
                      onClick={() => move(i, -1)}
                      aria-label={`${t("pageEditorMoveUp")}: ${name}`}
                    >
                      {t("pageEditorMoveUp")}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      data-focus={`${section.anchor}:down`}
                      disabled={
                        busy || open !== null || i === draft.sections.length - 1 || fixed(i)
                      }
                      onClick={() => move(i, 1)}
                      aria-label={`${t("pageEditorMoveDown")}: ${name}`}
                    >
                      {t("pageEditorMoveDown")}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      data-focus={`${section.anchor}:remove`}
                      disabled={open !== null}
                      onClick={() => {
                        setAsking({ remove: section.anchor });
                        focusAfter.current = "confirm";
                      }}
                      aria-label={`${t("pageEditorRemove")}: ${name}`}
                    >
                      {t("pageEditorRemove")}
                    </button>
                  </p>
                )}
              </li>
            );
          })}
        </ol>

        {open !== null && "kind" in open ? (
          <div className="card">
            <h3>
              {t("pageEditorNew")}: {t(kindShortKey(open.kind))}
            </h3>
            {editorOf(open)}
          </div>
        ) : (
          <div className="stack page-add">
            <label htmlFor="page-add-kind">{t("pageEditorAddKind")}</label>
            <KindChoice
              id="page-add-kind"
              value={once.includes(adding) ? "text" : adding}
              onChange={setAdding}
              taken={once}
            />
            <p className="actions">
              <button
                type="button"
                className="secondary"
                data-focus="add"
                disabled={open !== null}
                onClick={() => setOpen({ kind: once.includes(adding) ? "text" : adding })}
              >
                {t("pageEditorAddButton")}
              </button>
            </p>
          </div>
        )}
      </section>

      <ShareForm
        slug={slug}
        personId={personId}
        version={view.version}
        draft={draft}
        langs={langs}
        main={main}
        images={images}
        busy={busy}
        onSave={async (share) => {
          const { description: _d, preview: _p, ...rest } = draft;
          const saved = await saveDraft({ ...rest, ...share });
          if (saved) say(t("pageEditorSaved"));
          return saved;
        }}
      />

      <Preview slug={slug} version={view.version} empty={draft.sections.length === 0} />
    </div>
  );
}

/**
 * A form of the page, beside what is saved (`now`). What is typed and not saved is kept in
 * this browser like every form's writing (useUnsaved), together with what it was typed over,
 * and put back on the next visit.
 *
 * What is saved can change while the form is open, or between two visits: another chair saved
 * the same thing. Then:
 *
 * - nothing was typed here, or what was typed is what is saved now: the form follows;
 * - the two differ (`differences`): nothing is replaced until the chair has chosen, to go on
 *   with their own text (`keepMine`: a save then replaces what is saved now, knowingly) or to
 *   take what is saved now (`takeSaved`).
 */
function useTyped<F extends object>({
  personId,
  scope,
  version,
  now,
  fits,
  initial,
  same = sameForm,
}: {
  personId: string | null;
  scope: string;
  version: number;
  now: F;
  /** Whether what an earlier visit left can be put back in this form. */
  fits: (left: unknown) => boolean;
  /** What the form begins with where that is not what is saved: text carried over to it. */
  initial?: F;
  same?: (a: F, b: F) => boolean;
}) {
  const { found, keep, drop } = useUnsaved(personId, scope);
  const [start] = useState(() => {
    const read = (value: unknown): F | null => {
      try {
        const left: unknown = typeof value === "string" ? JSON.parse(value) : null;
        return left !== null && fits(left) ? (left as F) : null;
      } catch {
        return null;
      }
    };
    const left = initial ? null : read(found?.values.form);
    // What it was typed over. Where that is not what is saved now, someone saved since.
    return { left, base: (left ? read(found?.values.base) : null) ?? now };
  });
  const [base, setBase] = useState<F>(start.base);
  const [form, setForm] = useState<F>(start.left ?? initial ?? now);
  const [fromBefore, setFromBefore] = useState(start.left !== null);
  const moved = !same(now, base);
  const typed = !same(form, base);
  const underneath = moved && typed && !same(form, now);
  useEffect(() => {
    if (!moved || underneath) return;
    setBase(now);
    if (typed) {
      drop();
      setFromBefore(false);
    } else setForm(now);
  }, [moved, underneath, typed, now, drop]);
  const write = (next: F, over: F) => {
    if (same(next, over)) drop();
    else keep({ form: JSON.stringify(next), base: JSON.stringify(over) }, version);
  };
  // Text that was carried over is kept like text that was typed here.
  const carried = useRef(initial ?? null);
  useEffect(() => {
    if (!carried.current) return;
    keep({ form: JSON.stringify(carried.current), base: JSON.stringify(start.base) }, version);
    carried.current = null;
  }, [keep, start, version]);
  const settle = () => {
    setForm(now);
    setBase(now);
    setFromBefore(false);
    drop();
  };
  return {
    form,
    typed,
    fromBefore,
    /** The boxes where what is saved now differs from what was typed: a choice is owed. */
    differences: underneath ? formDifferences(now, form) : [],
    change(next: F) {
      setForm(next);
      write(next, base);
    },
    keepMine() {
      setBase(now);
      write(form, now);
    },
    takeSaved: settle,
    discard: settle,
    drop,
  };
}

/**
 * The form of one section. What is typed and not saved is kept under the section's own
 * address on the page, and put back on the next visit with a line that says so (useTyped).
 */
function SectionEditor({
  slug,
  personId,
  version,
  section,
  kind,
  langs,
  main,
  config,
  images,
  anchors,
  busy,
  onSave,
  onCancel,
  onPictureAdded,
  initial,
  onTyped,
}: {
  slug: string;
  personId: string | null;
  version: number;
  section: PageSection | null;
  kind: PageSectionKind;
  langs: readonly string[];
  main: string;
  config: ConferenceDetail["config"];
  images: readonly PageImageView[];
  anchors: readonly { anchor: string; name: string }[];
  busy: boolean;
  onSave: (section: PageSection) => Promise<boolean>;
  onCancel: () => void;
  onPictureAdded: (image: PageImageView) => void;
  /** What was typed in a section that is no longer on the page: this new one begins with it. */
  initial?: SectionForm;
  /**
   * What is typed here and not saved, each time it changes (null where nothing is), and how
   * to stop keeping it in this browser.
   */
  onTyped: (typed: SectionForm | null, forget: () => void) => void;
}) {
  const { t } = useT();
  const scope = `page:${slug}:${section ? section.anchor : `new:${kind}`}`;
  // A new section begins empty, with an anchor that was free when its form was opened.
  const [blank] = useState(() =>
    emptyForm(
      kind,
      langs,
      anchors.map((a) => a.anchor),
    ),
  );
  // The section as it is saved now: it changes under the form when the page is read again.
  const now = useMemo(() => (section ? toForm(section, langs) : blank), [section, langs, blank]);
  const kept = useTyped<SectionForm>({
    personId,
    scope,
    version,
    now,
    initial,
    // What an earlier visit left, if it is still a form of this section's shape.
    fits: (left) => sameShape(left, now) && (left as SectionForm).kind === now.kind,
  });
  const { form, change, drop } = kept;
  const waits = kept.differences.length > 0;
  const [problems, setProblems] = useState<FormProblem[]>([]);
  const [said, setSaid] = useState("");
  const top = useRef<HTMLFormElement>(null);

  // The form takes the focus when it opens: its first control. Where it opens with text
  // from an earlier visit over a section someone saved since, what tells them so comes first.
  useEffect(() => {
    top.current
      ?.querySelector<HTMLElement>('[data-focus="underneath"], input, textarea, select')
      ?.focus();
  }, []);
  useEffect(() => {
    onTyped(kept.typed ? form : null, drop);
  });

  async function save() {
    // Nothing is replaced while the chair has not chosen between the two.
    if (waits) return;
    const made = fromForm(form, {
      main,
      others: anchors.map((a) => a.anchor),
      formats: config.submissionTypes.map((type) => type.key),
    });
    setProblems(made.problems);
    if (!made.section) {
      setSaid(t("pageEditorToFix", { n: made.problems.length }));
      // To the first field that needs putting right.
      const first = made.problems[0];
      requestAnimationFrame(() => {
        if (first) document.getElementById(fieldId(first.path))?.focus();
      });
      return;
    }
    setSaid("");
    if (await onSave(made.section)) drop();
  }

  return (
    <form
      ref={top}
      className="stack wide page-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      // Enter in a one-line box saves nothing: a section is saved by its button.
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
      }}
    >
      <RestoredNotice
        shown={kept.fromBefore}
        text={t("pageFormRestored")}
        onDiscard={() => {
          kept.discard();
          setProblems([]);
        }}
      />
      <Underneath
        id={`underneath-${form.anchor}`}
        kind={form.kind}
        differences={kept.differences}
        images={images}
        onKeep={kept.keepMine}
        onTake={() => {
          kept.takeSaved();
          setProblems([]);
        }}
      />
      <SectionFields
        form={form}
        onChange={change}
        slug={slug}
        config={config}
        images={images}
        onPictureAdded={onPictureAdded}
        anchors={anchors}
        langs={langs}
        main={main}
        problems={problems}
      />
      <p className="field-error" role="alert">
        {said}
      </p>
      <p className="actions">
        <button type="submit" disabled={busy || waits}>
          {t("pageFormSave")}
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            drop();
            onCancel();
          }}
        >
          {t("pageEditorCancel")}
        </button>
      </p>
    </form>
  );
}

type ShareValues = { description: Typed; preview: string };
/** Spaces around a sentence are not part of it: what is saved has none. */
const tidyShare = (share: ShareValues): ShareValues => ({
  description: Object.fromEntries(
    Object.entries(share.description).map(([lang, words]) => [lang, words.trim()]),
  ),
  preview: share.preview,
});
const sameShare = (a: ShareValues, b: ShareValues) => sameForm(tidyShare(a), tidyShare(b));

/**
 * What a shared link and a search engine are told: one sentence, and a picture of the page.
 * What is typed here and not saved is kept the way the section forms keep theirs (useTyped):
 * it stays while sections are saved, moved and removed, and is put back on the next visit.
 */
function ShareForm({
  slug,
  personId,
  version,
  draft,
  langs,
  main,
  images,
  busy,
  onSave,
}: {
  slug: string;
  personId: string | null;
  version: number;
  draft: ConferencePage;
  langs: readonly string[];
  main: string;
  images: readonly PageImageView[];
  busy: boolean;
  onSave: (share: { description?: Record<string, string>; preview?: string }) => Promise<boolean>;
}) {
  const { t } = useT();
  const now = useMemo<ShareValues>(
    () => ({
      description: Object.fromEntries(langs.map((l) => [l, draft.description?.[l] ?? ""])),
      preview: draft.preview ?? "",
    }),
    [draft.description, draft.preview, langs],
  );
  const kept = useTyped<ShareValues>({
    personId,
    scope: `page:${slug}:share`,
    version,
    now,
    fits: (left) => sameShape(left, now),
    same: sameShare,
  });
  const { description, preview } = kept.form;
  const waits = kept.differences.length > 0;
  const [problems, setProblems] = useState<FormProblem[]>([]);
  // A picture the page shows, or the one already chosen.
  const used = new Set([
    ...pageImageIds({ sections: draft.sections }),
    draft.preview ?? "",
    preview,
  ]);
  const offered = images.filter((image) => used.has(image.id));
  return (
    <section aria-labelledby="page-share">
      <h2 id="page-share">{t("pageShareTitle")}</h2>
      <p className="meta">{t("pageShareHint")}</p>
      <form
        className="stack wide page-share-form"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          // Nothing is replaced while the chair has not chosen between the two.
          if (waits) return;
          const written = Object.fromEntries(
            Object.entries(description)
              .map(([l, words]) => [l, words.trim()] as const)
              .filter(([, words]) => words !== ""),
          );
          const some = Object.keys(written).length > 0;
          if (some && !(main in written)) {
            return setProblems([{ path: `description.${main}`, code: "main_language" }]);
          }
          setProblems([]);
          const saved = await onSave({
            ...(some ? { description: written } : {}),
            ...(preview ? { preview } : {}),
          });
          if (saved) kept.drop();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
        }}
      >
        <RestoredNotice
          shown={kept.fromBefore}
          text={t("pageFormRestored")}
          onDiscard={() => {
            kept.discard();
            setProblems([]);
          }}
        />
        <Underneath
          id="underneath-share"
          differences={kept.differences}
          images={images}
          onKeep={kept.keepMine}
          onTake={() => {
            kept.takeSaved();
            setProblems([]);
          }}
        />
        <Lines
          path="description"
          legend={t("pageFieldDescription")}
          value={description}
          onChange={(next) => kept.change({ description: next, preview })}
          langs={langs}
          main={main}
          problems={problems}
        />
        <div className="stack">
          <label htmlFor="page-share-picture">{t("pageFieldPreviewPicture")}</label>
          <select
            id="page-share-picture"
            value={preview}
            onChange={(e) => kept.change({ description, preview: e.target.value })}
          >
            <option value="">{t("pagePictureNone")}</option>
            {offered.map((image) => (
              <option key={image.id} value={image.id}>
                {image.description}
              </option>
            ))}
          </select>
          <Problems path="preview" problems={problems} />
        </div>
        <p className="actions">
          <button type="submit" className="secondary" disabled={busy || waits}>
            {t("pageShareSave")}
          </button>
        </p>
      </form>
    </section>
  );
}

/**
 * The draft as a visitor will see it, in a frame of the site's own: at a phone's width or as
 * wide as the page, in each language. It is the page a visitor gets, drawn from the draft.
 */
function Preview({ slug, version, empty }: { slug: string; version: number; empty: boolean }) {
  const { lang, t } = useT();
  const [width, setWidth] = useState<"phone" | "wide">("phone");
  const [shown, setShown] = useState<string>(lang);
  const address = `/${shown}/c/${slug}/page/preview`;
  return (
    <section aria-labelledby="page-preview" className="page-preview">
      <h2 id="page-preview">{t("pagePreview")}</h2>
      <p className="meta">{t("pagePreviewHint")}</p>
      {empty ? (
        <p>{t("pagePreviewEmpty")}</p>
      ) : (
        <>
          <div className="page-preview-controls">
            <fieldset className="plain">
              <legend>{t("pagePreviewSize")}</legend>
              <p className="actions">
                {(["phone", "wide"] as const).map((size) => (
                  <button
                    key={size}
                    type="button"
                    className="secondary"
                    aria-pressed={width === size}
                    onClick={() => setWidth(size)}
                  >
                    {t(size === "phone" ? "pagePreviewPhone" : "pagePreviewWide")}
                  </button>
                ))}
              </p>
            </fieldset>
            <fieldset className="plain">
              <legend>{t("pagePreviewLanguage")}</legend>
              <p className="actions">
                {LANGS.map((l) => (
                  <button
                    key={l}
                    type="button"
                    className="secondary"
                    lang={l}
                    aria-pressed={shown === l}
                    onClick={() => setShown(l)}
                  >
                    {LANG_NAMES[l]}
                  </button>
                ))}
              </p>
            </fieldset>
          </div>
          <p>
            <Link className="block-link" to={address}>
              {t("pagePreviewOpen")}
            </Link>
          </p>
          <div className="page-preview-frame" data-width={width}>
            {/* The address carries the version, so that the frame is read again after a save. */}
            <iframe title={t("pagePreview")} src={`${address}?v=${version}`} loading="lazy" />
          </div>
        </>
      )}
    </section>
  );
}

/**
 * The draft, drawn as the public page is drawn: for the editor's frame, and on a page of its
 * own. For the conference's chairs, in person; a line over it says that it is not public.
 */
export function PagePreviewPage() {
  const { slug = "" } = useParams();
  const { lang, t } = useT();
  const conf = useApi<ConferenceDetail>(`/api/conferences/${slug}`);
  const me = useApi<Me>("/api/me");
  const draft = useApi<PageDraft>(`/api/conferences/${slug}/page/draft`);
  const moveTo = useHashTarget(Boolean(conf?.ok && draft?.ok && me));
  if (me && nobodySignedIn(me)) {
    return (
      <div className="sheet">
        <SignInHere title={t("pagePreview")} why={t("chairsNeedSignIn")} />
      </div>
    );
  }
  if (!conf || !draft || !me) {
    return (
      <div className="sheet">
        <p role="status">{t("loading")}</p>
      </div>
    );
  }
  if (!conf.ok || !draft.ok || draft.data.draft.sections.length === 0) {
    return (
      <div className="sheet">
        <PageHeading>{t("pagePreview")}</PageHeading>
        <p role="alert">
          {t(
            !conf.ok
              ? "confNotFound"
              : !draft.ok
                ? draft.status === 403
                  ? "pageEditorNoAccess"
                  : "errorGeneric"
                : "pagePreviewEmpty",
          )}
        </p>
      </div>
    );
  }
  const pictures = Object.fromEntries(
    draft.data.images.map((i) => [i.id, { width: i.width, height: i.height }]),
  );
  return (
    <>
      <p className="page-preview-bar" role="note">
        {t("pagePreviewBar")}{" "}
        <Link to={`/${lang}/c/${slug}/page`} target="_top">
          {t("pagePreviewBack")}
        </Link>
      </p>
      <OwnPage
        detail={conf.data}
        page={draft.data.draft}
        pictures={pictures}
        moveTo={moveTo}
        title={`${t("pagePreview")}: ${localize(conf.data.config.title, lang, conf.data.config.defaultLanguage)}`}
      />
    </>
  );
}
