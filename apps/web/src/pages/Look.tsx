import type { ConferenceLook } from "@elochair/schema";
import {
  accentTextFor,
  FONT_PAIR_KEYS,
  FONT_PAIRS,
  type FontPair,
  HEX_COLOUR,
  LOOK_BASE_FONTS,
  LOOK_GROUNDS,
  LOOK_THEMES,
  type LookProblem,
  type LookTheme,
  lookProblems,
} from "@elochair/schema/pure";
import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router";
import {
  type ApiResult,
  api,
  type ConferenceDetail,
  type LookView,
  type Me,
  type PageDraft,
  type PageImageView,
} from "../api";
import { type MessageKey, useT } from "../i18n";
import { chairsConference, ManageMenu } from "../manage";
import { PictureField } from "../pageEditorParts";
import { nobodySignedIn, SignInHere } from "../signIn";
import { LOOK_SAVED, Localized, PageHeading } from "../ui";
import { useApi } from "../useApi";

/*
 * "Manage conference → Look" (spec 06, step 3): an accent colour for the light and for the
 * dark theme, a pair of fonts from the app's list, and a logo for the header. What is chosen
 * is shown before it is saved, in both themes; and a colour that would make text or a button
 * fail WCAG 2.1 AA against what it sits on is not saved: the page says which pair fails, in
 * which theme, and by how much. The server measures it again.
 */

type Choices = {
  /** Whether the conference has an accent of its own; without, it wears the look's. */
  own: boolean;
  light: string;
  dark: string;
  fonts: FontPair | "";
  logo: string;
};

const themeKey = (theme: LookTheme): MessageKey =>
  theme === "light" ? "lookThemeLight" : "lookThemeDark";

export function LookPage() {
  const { slug = "" } = useParams();
  const { t } = useT();
  const conf = useApi<ConferenceDetail>(`/api/conferences/${slug}`);
  const me = useApi<Me>("/api/me");
  const at = `/api/conferences/${slug}/look`;
  const [answer, setAnswer] = useState<ApiResult<LookView> | null>(null);
  const [images, setImages] = useState<PageImageView[]>([]);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [tried, setTried] = useState(false);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const problemsRef = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<"status" | "problems" | null>(null);

  const taken = useCallback((view: LookView): Choices => {
    const ground = LOOK_GROUNDS[view.base];
    return {
      own: view.look.accent !== undefined,
      // Without an accent of its own, the boxes begin at the look's own colours.
      light: view.look.accent?.light ?? ground.light.accent,
      dark: view.look.accent?.dark ?? ground.dark.accent,
      fonts: view.look.fonts ?? "",
      logo: view.look.logo ?? "",
    };
  }, []);
  const load = useCallback(async () => {
    const [look, draft] = await Promise.all([
      api<LookView>(at),
      // The pictures the conference has added, among which a logo is chosen.
      api<PageDraft>(`/api/conferences/${slug}/page/draft`),
    ]);
    setAnswer(look);
    if (look.ok) setChoices(taken(look.data));
    if (draft.ok) setImages(draft.data.images);
  }, [at, slug, taken]);
  useEffect(() => {
    setAnswer(null);
    setChoices(null);
    load();
  }, [load]);
  useEffect(() => {
    const to = focusAfter.current;
    if (!to) return;
    focusAfter.current = null;
    (to === "status" ? statusRef : problemsRef).current?.focus();
  });

  if (me && nobodySignedIn(me)) {
    return <SignInHere title={t("lookTitle")} why={t("chairsNeedSignIn")} />;
  }
  if (!conf || !answer || !me) return <p role="status">{t("loading")}</p>;
  if (!conf.ok) return <PageHeading>{t("confNotFound")}</PageHeading>;
  // The look is read by everyone; this page is for whoever may change it.
  const chairs = chairsConference(me.ok ? me.data : null, slug);
  if (!answer.ok || !choices || !chairs) {
    return (
      <>
        <PageHeading>{t("lookTitle")}</PageHeading>
        <p role="alert">
          {t(!answer.ok && answer.status !== 403 && chairs ? "errorGeneric" : "lookNoAccess")}
        </p>
      </>
    );
  }
  const view = answer.data;
  const config = conf.data.config;
  const valid = HEX_COLOUR.test(choices.light) && HEX_COLOUR.test(choices.dark);
  const chosen: ConferenceLook = {
    ...(choices.own && valid
      ? { accent: { light: choices.light.toLowerCase(), dark: choices.dark.toLowerCase() } }
      : {}),
    ...(choices.fonts ? { fonts: choices.fonts } : {}),
    ...(choices.logo ? { logo: choices.logo } : {}),
  };
  const problems = lookProblems(chosen, view.base);
  // A change is made to the choices as they are when it lands, never to the ones a handler
  // saw when it began: a logo's upload takes a while, and what is chosen meanwhile stays.
  const set = (next: Partial<Choices>) => setChoices((was) => (was ? { ...was, ...next } : was));

  async function save(look: ConferenceLook, done: MessageKey) {
    if (busy) return;
    setBusy(true);
    const res = await api<LookView>(at, { method: "PUT", body: { version: view.version, look } });
    setBusy(false);
    focusAfter.current = "status";
    if (res.ok) {
      setAnswer(res);
      setChoices(taken(res.data));
      setTried(false);
      setMessage(t(done));
      // The frame reads the look again, and wears it.
      window.dispatchEvent(new Event(LOOK_SAVED));
      return;
    }
    if (res.status === 409) {
      // The look as it is now, with the choices left as they are, to be saved on it.
      const now = await api<LookView>(at);
      if (now.ok) setAnswer(now);
      return setMessage(t("lookStale"));
    }
    setMessage(t(res.status === 403 ? "lookNoAccess" : "lookFailed"));
  }

  return (
    <div className="look-page">
      <PageHeading title={t("lookTitle")}>{t("lookTitle")}</PageHeading>
      <p className="meta">
        <Localized text={config.title} fallback={config.defaultLanguage} />
      </p>
      <ManageMenu slug={slug} me={me.ok ? me.data : null} />
      <p className="guidelines">{t("lookGuide")}</p>
      <p className="status-line" role="status" tabIndex={-1} ref={statusRef}>
        {message}
      </p>

      <form
        className="stack wide"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          // A colour that fails is not sent: what is wrong is said, and takes the focus.
          if (problems.length > 0 || (choices.own && !valid)) {
            focusAfter.current = "problems";
            return setMessage("");
          }
          save(chosen, "lookSaved");
        }}
      >
        <fieldset>
          <legend>{t("lookAccentTitle")}</legend>
          <p className="meta">{t("lookAccentHint")}</p>
          <label className="choice" htmlFor="look-own">
            <input
              id="look-own"
              type="checkbox"
              checked={choices.own}
              onChange={(e) => set({ own: e.target.checked })}
            />
            <span>{t("lookAccentOwn")}</span>
          </label>
          {choices.own &&
            LOOK_THEMES.map((theme) => (
              <div key={theme} className="stack">
                <label htmlFor={`look-accent-${theme}`}>
                  {t(theme === "light" ? "lookAccentLight" : "lookAccentDark")}
                </label>
                <input
                  id={`look-accent-${theme}`}
                  type="color"
                  value={HEX_COLOUR.test(choices[theme]) ? choices[theme] : "#000000"}
                  onChange={(e) => set({ [theme]: e.target.value })}
                />
              </div>
            ))}
        </fieldset>

        <fieldset>
          <legend>{t("lookFontsTitle")}</legend>
          <div className="stack">
            <label htmlFor="look-fonts">{t("lookFontsLabel")}</label>
            <select
              id="look-fonts"
              value={choices.fonts}
              onChange={(e) => set({ fonts: e.target.value as FontPair | "" })}
            >
              <option value="">{t("lookFontsAsNow")}</option>
              {FONT_PAIR_KEYS.map((key) => (
                <option key={key} value={key}>
                  {t(`lookFonts_${key}`)}
                </option>
              ))}
            </select>
          </div>
        </fieldset>

        <p className="meta">{t("lookLogoHint")}</p>
        <PictureField
          path="logo"
          label={t("lookLogoTitle")}
          slug={slug}
          value={choices.logo}
          images={images}
          onChange={(logo) => set({ logo })}
          onAdded={(image) => {
            setImages((was) => [...was, image]);
            set({ logo: image.id });
          }}
          problems={[]}
          optional
        />

        <section aria-labelledby="look-preview">
          <h2 id="look-preview">{t("lookPreviewTitle")}</h2>
          <p className="meta">{t("lookPreviewHint")}</p>
          <div className="look-previews">
            {LOOK_THEMES.map((theme) => (
              <Sample
                key={theme}
                theme={theme}
                base={view.base}
                accent={
                  choices.own && valid ? choices[theme] : LOOK_GROUNDS[view.base][theme].accent
                }
                fonts={choices.fonts}
                logo={images.find((image) => image.id === choices.logo) ?? null}
                slug={slug}
              />
            ))}
          </div>
        </section>

        <div
          className={problems.length > 0 ? "notice" : undefined}
          role="alert"
          tabIndex={-1}
          ref={problemsRef}
        >
          {problems.length > 0 && (tried || choices.own) && (
            <>
              <p>
                <strong>{t("lookProblemsTitle")}</strong>
              </p>
              <ul className="look-problems">
                {problems.map((p: LookProblem) => (
                  <li key={`${p.theme}-${p.pair}`}>
                    {t(`lookProblem_${p.pair}`, {
                      theme: t(themeKey(p.theme)),
                      ratio: p.ratio.toFixed(1),
                      needed: p.needed,
                    })}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        {/* Said beside the button, before anything is saved: there is no draft of a look. */}
        <p className="meta" id="look-save-note">
          {t("lookSaveNote")}
        </p>
        <p className="actions">
          <button type="submit" disabled={busy} aria-describedby="look-save-note">
            {t("lookSave")}
          </button>
          {Object.keys(view.look).length > 0 && (
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => save({}, "lookResetDone")}
            >
              {t("lookReset")}
            </button>
          )}
        </p>
      </form>
    </div>
  );
}

/**
 * The choices as they would look in one theme: a heading and text in the fonts, a link, a
 * number and a button in the accent, on the page's background, on a card and on a shaded
 * panel. Drawn from the same values the frame wears, so that what is shown is what is saved.
 */
function Sample({
  theme,
  base,
  accent,
  fonts,
  logo,
  slug,
}: {
  theme: LookTheme;
  base: LookView["base"];
  accent: string;
  fonts: FontPair | "";
  logo: PageImageView | null;
  slug: string;
}) {
  const { t } = useT();
  const ground = LOOK_GROUNDS[base][theme];
  const on = accentTextFor(accent, ground.ink);
  // The fonts that were chosen, or, where none is, the ones the conference's look has: the
  // heading in the font of headings and the text in the font of text, either way.
  const pair = FONT_PAIRS[fonts || LOOK_BASE_FONTS[base]];
  const style = {
    background: ground.bg,
    color: ground.text,
    fontFamily: pair.text,
  } satisfies CSSProperties;
  const heading = { fontFamily: pair.display } satisfies CSSProperties;
  const words = (
    <>
      {t("lookPreviewText")}{" "}
      <span style={{ color: accent, textDecoration: "underline" }}>{t("lookPreviewLink")}</span>{" "}
      {t("lookPreviewNumber")} <span style={{ color: accent }}>01</span>
    </>
  );
  return (
    <div className="look-sample" style={style} data-theme={theme}>
      <p className="look-sample-theme">{t(themeKey(theme))}</p>
      {logo && (
        <img
          className="conference-logo"
          src={`/api/conferences/${slug}/page/images/${logo.id}`}
          alt={logo.description}
          width={logo.width}
          height={logo.height}
        />
      )}
      <p className="look-sample-heading" style={heading}>
        {t("lookPreviewHeading")}
      </p>
      <p>{words}</p>
      <p>
        <span className="look-sample-button" style={{ background: accent, color: on }}>
          {t("lookPreviewButton")}
        </span>
      </p>
      <p className="look-sample-ground" style={{ background: ground.surface }}>
        {t("lookPreviewCard")}: {words}
      </p>
      <p className="look-sample-ground" style={{ background: ground.sunken }}>
        {t("lookPreviewPanel")}: {words}
      </p>
    </div>
  );
}
