import type { ConferencePage, PageSection, PageSectionKind } from "@elochair/schema";
import {
  localize,
  pageImageIds,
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
import { KindChoice, kindShortKey, Lines, Problems, SectionFields } from "../pageEditorParts";
import {
  emptyForm,
  type FormProblem,
  fromForm,
  pageChanges,
  type SectionForm,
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
 * meanwhile, nothing is overwritten, and the page says so.
 */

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
  const { t } = useT();
  const conf = useApi<ConferenceDetail>(`/api/conferences/${slug}`);
  const me = useApi<Me>("/api/me");
  const at = `/api/conferences/${slug}/page`;
  const [answer, setAnswer] = useState<ApiResult<PageDraft> | null>(null);
  /**
   * The section whose form is open, or a new one of a kind. By its anchor, never by its place:
   * where the page is read again with its sections in another order, the form stays with its
   * section, and with what was typed in it.
   */
  const [open, setOpen] = useState<{ anchor: string } | { kind: PageSectionKind } | null>(null);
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
    setAnswer(await api<PageDraft>(`${at}/draft`));
    setAdded([]);
  }, [at]);
  useEffect(() => {
    setAnswer(null);
    load();
  }, [load]);
  useEffect(() => {
    const to = focusAfter.current;
    if (!to) return;
    focusAfter.current = null;
    if (to === "status") statusRef.current?.focus();
    else document.querySelector<HTMLElement>(`[data-focus="${to}"]`)?.focus();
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
    if (res.status === 409 && res.error === "stale") {
      setStale(true);
      focusAfter.current = "stale";
    } else if (res.status === 422 && Array.isArray(res.body?.problems)) {
      const problems = res.body.problems as { code: string }[];
      say(
        t("pageEditorRefused", {
          n: problems.length,
          codes: [...new Set(problems.map((p) => p.code))].join(", "),
        }),
      );
    } else say(t(res.status === 403 ? "pageEditorNoAccess" : "pageEditorFailed"));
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

  /** The top of the page stays at the top: nothing moves above it, and it does not move. */
  const fixed = (index: number) => draft.sections[index]?.kind === "hero";
  const once = draft.sections.map((s) => s.kind).filter((k) => SETTINGS_SECTION_KINDS.includes(k));
  const others = (anchor: string | null) =>
    draft.sections
      .filter((s) => s.anchor !== anchor)
      .map((s) => ({ anchor: s.anchor, name: nameOf(s) }));
  const editorOf = (target: { anchor: string } | { kind: PageSectionKind }) => {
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
          <button
            type="button"
            className="secondary"
            data-focus="stale"
            onClick={async () => {
              await load();
              setStale(false);
            }}
          >
            {t("pageStaleReload")}
          </button>
        </div>
      )}

      <section aria-labelledby="page-state" className="page-state">
        <h2 id="page-state">{t("pageStateTitle")}</h2>
        <p>
          {t(!view.published ? "pageStateNone" : differs ? "pageStateDiffers" : "pageStateSame")}
        </p>
        {asking === "publish" ? (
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
        key={`share-${view.version}`}
        draft={draft}
        langs={langs}
        main={main}
        images={images}
        busy={busy}
        onSave={async (share) => {
          const { description: _d, preview: _p, ...rest } = draft;
          if (await saveDraft({ ...rest, ...share })) say(t("pageEditorSaved"));
        }}
      />

      <Preview slug={slug} version={view.version} empty={draft.sections.length === 0} />
    </div>
  );
}

/**
 * The form of one section. What is typed and not saved is kept in this browser like every
 * form's writing (useUnsaved), under the section's own address on the page, and put back on
 * the next visit with a line that says so.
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
}) {
  const { t } = useT();
  const scope = `page:${slug}:${section ? section.anchor : `new:${kind}`}`;
  const { found, keep, drop } = useUnsaved(personId, scope);
  const [{ saved, restored }] = useState(() => {
    const base = section
      ? toForm(section, langs)
      : emptyForm(
          kind,
          langs,
          anchors.map((a) => a.anchor),
        );
    // What an earlier visit left, if it is still a form of this section's shape.
    let left: unknown = null;
    try {
      left = typeof found?.values.form === "string" ? JSON.parse(found.values.form) : null;
    } catch {
      left = null;
    }
    const usable =
      left !== null && sameShape(left, base) && (left as SectionForm).kind === base.kind;
    return { saved: base, restored: usable ? (left as SectionForm) : null };
  });
  const [form, setForm] = useState<SectionForm>(restored ?? saved);
  const [fromBefore, setFromBefore] = useState(restored !== null);
  const [problems, setProblems] = useState<FormProblem[]>([]);
  const [said, setSaid] = useState("");
  const top = useRef<HTMLFormElement>(null);

  const change = (next: SectionForm) => {
    setForm(next);
    // Kept as typed, on the version of the page it was typed on. A form that is as it was
    // saved keeps nothing.
    if (JSON.stringify(next) === JSON.stringify(saved)) drop();
    else keep({ form: JSON.stringify(next) }, version);
  };
  // The form takes the focus when it opens: its first control.
  useEffect(() => {
    top.current?.querySelector<HTMLElement>("input, textarea, select")?.focus();
  }, []);

  async function save() {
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
        shown={fromBefore}
        text={t("pageFormRestored")}
        onDiscard={() => {
          drop();
          setForm(saved);
          setFromBefore(false);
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
        <button type="submit" disabled={busy}>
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

/** What a shared link and a search engine are told: one sentence, and a picture of the page. */
function ShareForm({
  draft,
  langs,
  main,
  images,
  busy,
  onSave,
}: {
  draft: ConferencePage;
  langs: readonly string[];
  main: string;
  images: readonly PageImageView[];
  busy: boolean;
  onSave: (share: { description?: Record<string, string>; preview?: string }) => Promise<void>;
}) {
  const { t } = useT();
  const [description, setDescription] = useState<Typed>(() =>
    Object.fromEntries(langs.map((l) => [l, draft.description?.[l] ?? ""])),
  );
  const [preview, setPreview] = useState(draft.preview ?? "");
  const [problems, setProblems] = useState<FormProblem[]>([]);
  // A picture the page shows, or the one already chosen.
  const used = new Set([...pageImageIds({ sections: draft.sections }), draft.preview ?? ""]);
  const offered = images.filter((image) => used.has(image.id));
  return (
    <section aria-labelledby="page-share">
      <h2 id="page-share">{t("pageShareTitle")}</h2>
      <p className="meta">{t("pageShareHint")}</p>
      <form
        className="stack wide"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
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
          await onSave({
            ...(some ? { description: written } : {}),
            ...(preview ? { preview } : {}),
          });
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
        }}
      >
        <Lines
          path="description"
          legend={t("pageFieldDescription")}
          value={description}
          onChange={setDescription}
          langs={langs}
          main={main}
          problems={problems}
        />
        <div className="stack">
          <label htmlFor="page-share-picture">{t("pageFieldPreviewPicture")}</label>
          <select
            id="page-share-picture"
            value={preview}
            onChange={(e) => setPreview(e.target.value)}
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
          <button type="submit" className="secondary" disabled={busy}>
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
