import { accentTextFor, dressedAs, FONT_PAIRS, LOOK_GROUNDS } from "@elochair/schema/pure";
import {
  type CSSProperties,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Link,
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router";
import { api, type LookView, type PracticeView, pageImageAddress } from "./api";
import { ErrorBoundary } from "./ErrorBoundary";
import { detectLang, isLang, LANG_NAMES, LANGS, LangContext, translate, useT } from "./i18n";
import { AssignmentsPage } from "./pages/Assignments";
import { CannotReviewPage } from "./pages/CannotReview";
import { ConferencePage } from "./pages/Conference";
import { DecisionsPage } from "./pages/Decisions";
import { HomePage } from "./pages/Home";
import { InvitationPage } from "./pages/Invitation";
import { LookPage } from "./pages/Look";
import { ManagePage } from "./pages/Manage";
import { ManagedPage } from "./pages/Managed";
import { MePage } from "./pages/Me";
import { MyPage } from "./pages/My";
import { MyReviewsPage } from "./pages/MyReviews";
import { NotFoundPage } from "./pages/NotFound";
import { PageEditorPage, PagePreviewPage } from "./pages/PageEditor";
import { PeoplePage } from "./pages/People";
import { RoleInvitationPage } from "./pages/RoleInvitation";
import { SettingsPage } from "./pages/Settings";
import { SignInPage } from "./pages/SignIn";
import { StartPage } from "./pages/Start";
import { SubmissionPage } from "./pages/Submission";
import { SubmissionsPage } from "./pages/Submissions";
import { TestUsersPage } from "./pages/TestUsers";
import { VerifyPage } from "./pages/Verify";
import { WorksPage } from "./pages/Works";
import { FrameMenu, type Menu, sessionChanged, useMenu, useSessionElsewhere } from "./session";
import { PageRestart } from "./signIn";
import {
  FOOTER_SLOT,
  FocusPending,
  FrontConference,
  isSameView,
  LOOK_SAVED,
  Localized,
  PageHeading,
  PracticeNote,
  type ScreenConference,
  ScreenOf,
} from "./ui";
import { useApi } from "./useApi";

export function App() {
  return (
    <Routes>
      <Route path="/" element={<ToVisitorLanguage />} />
      <Route path="/:lang" element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="c/:slug" element={<ConferencePage />} />
        <Route path="sign-in" element={<SignInPage />} />
        <Route path="auth/verify" element={<VerifyPage />} />
        <Route element={<SignedInPages />}>
          <Route path="me" element={<MePage />} />
          <Route path="my" element={<MyPage />} />
          <Route path="reviews" element={<MyReviewsPage />} />
          <Route path="c/:slug/submit" element={<StartPage />} />
          <Route path="manage" element={<ManagedPage />} />
          <Route path="c/:slug/manage" element={<ManagePage />} />
          <Route path="c/:slug/submissions" element={<SubmissionsPage />} />
          <Route path="c/:slug/settings" element={<SettingsPage />} />
          <Route path="c/:slug/page" element={<PageEditorPage />} />
          <Route path="c/:slug/page/preview" element={<PagePreviewPage />} />
          <Route path="c/:slug/look" element={<LookPage />} />
          <Route path="c/:slug/works" element={<WorksPage />} />
          <Route path="c/:slug/test-users" element={<TestUsersPage />} />
          <Route path="c/:slug/people" element={<PeoplePage />} />
          <Route path="c/:slug/assignments" element={<AssignmentsPage />} />
          <Route path="c/:slug/decisions" element={<DecisionsPage />} />
          <Route path="s/:id" element={<SubmissionPage />} />
          <Route path="s/:id/cannot-review" element={<CannotReviewPage />} />
        </Route>
        <Route path="invitation" element={<InvitationPage />} />
        <Route path="role-invitation" element={<RoleInvitationPage />} />
        {/* Any other address under a language: there is no such page, and the app says so. */}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route path="*" element={<Navigate to={`/${detectLang()}/`} replace />} />
    </Routes>
  );
}

/**
 * The site's address without a language: the same place under the visitor's language, with
 * whatever the address asked for and named after it. A link that names a section of the
 * conference's page ("/#dates", as people have published it) still leads to that section.
 */
function ToVisitorLanguage() {
  const { search, hash } = useLocation();
  return <Navigate to={`/${detectLang()}/${search}${hash}`} replace />;
}

function Layout() {
  const { lang } = useParams();
  const { pathname, search, hash } = useLocation();
  // An address under no language: the same address under the visitor's. A page's address
  // typed without its language then leads to that page, and one that names no page (a short
  // address no conference has) to "We could not find that page", with what was typed in view.
  if (!isLang(lang)) return <Navigate to={`/${detectLang()}${pathname}${search}${hash}`} replace />;
  return (
    <LangContext.Provider value={lang}>
      <Shell />
    </LangContext.Provider>
  );
}

/**
 * The pages that show a person what is theirs. Each asks who is signed in when it starts, and
 * has the sign-in form on it when nobody is (signIn.tsx). When someone then signs in on the
 * page itself, with the code from the email, the form says so (PageRestart) and the page starts
 * again: it asks everything again, for the person who is signed in now, and its heading takes
 * the focus as after a navigation. One mechanism for all of them, so that no page has to
 * remember which of its questions depend on who is asking.
 *
 * The page starts again in the same way when another tab says that someone else is signed in
 * now than this tab shows, or nobody (spec 02, §1.13). What it showed is gone at once: it asks
 * the server who is signed in now, and shows them what is theirs, or the sign-in form. What
 * was typed in it and not saved goes with it, as on a reload; where the browser keeps unsaved
 * text (useUnsaved.ts), that still belongs to whoever typed it, unless they signed out.
 *
 * The two pages of an invitation are not among them, nor is the page of a sign-in link. They
 * need nobody signed in, they hold their link's token in memory only, and they carry on when
 * someone signs in or out: each takes away by itself what it says of who is signed in.
 */
function SignedInPages() {
  const { t } = useT();
  const appName = t("appName");
  const [starts, setStarts] = useState(0);
  const focusPending = useContext(FocusPending);
  const restart = useCallback(() => {
    // The browser tab's title is the old page's too, and may be a proposal's own. It goes
    // now, with the page: the new page names itself once it has its heading (PageHeading).
    document.title = appName;
    if (focusPending) focusPending.current = true;
    setStarts((n) => n + 1);
  }, [focusPending, appName]);
  useSessionElsewhere(restart);
  return (
    <PageRestart.Provider value={restart}>
      <Outlet key={starts} />
    </PageRestart.Provider>
  );
}

const withoutLang = (pathname: string) => pathname.replace(/^\/[a-z]{2}(?=\/|$)/, "");

/** The same page in another language: swap the leading /xx segment, keep the rest. */
function pathIn(lang: string, pathname: string, search: string): string {
  return `/${lang}${withoutLang(pathname) || "/"}${search}`;
}

/**
 * Pages that open with a hero on the band and render their own sheet: home, and a conference
 * that wears a distinct identity (see docs/design/visual-identity.md). An undressed conference's
 * page renders with no hero/band at all, the same as every other plain page.
 */
const hasHero = (pathname: string) =>
  // The preview of a conference's page is drawn as the page is (spec 06, step 2).
  /^\/(?:c\/[^/]+(?:\/page\/preview)?\/?)?$/.test(withoutLang(pathname) || "/");

/** Slow glow fields and contour lines behind the header and hero. Decoration only. */
function BandArt() {
  return (
    <div className="band-art" aria-hidden="true">
      <span className="glow glow-green" />
      <span className="glow glow-teal" />
      <span className="glow glow-amber" />
      <span className="contours" />
    </div>
  );
}

/**
 * The wordmark: "ELO" plus "chair" in the accent colour, after the conference's ELO27 mark. One
 * inline element, so that it is read as the single word "ELOchair" (as flex items, the two
 * parts would be announced as two words).
 */
function Wordmark() {
  return (
    <span>
      ELO<span className="brand-tail">chair</span>
    </span>
  );
}

/**
 * In place of a page that failed to render: say so, in the interface language. Its heading takes
 * focus, since whatever had focus (often the failed page's heading) is gone.
 */
function Crashed() {
  const { lang, t } = useT();
  return (
    <>
      <PageHeading focusOnMount>{t("crashTitle")}</PageHeading>
      <p role="alert">{t("crashBody")}</p>
      <p className="actions">
        <button type="button" onClick={() => window.location.reload()}>
          {t("crashReload")}
        </button>
        <a className="button secondary" href={`/${lang}/`}>
          {t("navFront")}
        </a>
      </p>
    </>
  );
}

/** The router's last resort, for a failure outside any page (the shell itself). */
export function RootError() {
  const first = window.location.pathname.split("/")[1];
  const lang = isLang(first) ? first : detectLang();
  return (
    <main id="main" lang={lang} className="sheet">
      <h1>{translate(lang, "crashTitle")}</h1>
      <p role="alert">{translate(lang, "crashBody")}</p>
      <p>
        <a className="button" href={`/${lang}/`}>
          {translate(lang, "navFront")}
        </a>
      </p>
    </main>
  );
}

/**
 * "View as" (spec 04): while a chair's session is a test person's, one line at the top of
 * every page says who they are viewing as and at which conference, with the way back. It
 * stays in view when the page scrolls. The line is there from the start, empty, so that a
 * screen reader says its words when they arrive (role="status").
 *
 * Staying in view, it covers the top of the page, and nothing that takes focus may come to rest
 * under it (WCAG 2.2, 2.4.11 Focus Not Obscured): the top of whatever has focus is at or below
 * the bar's lower edge. Two things hold that while the bar is shown.
 *
 * The page keeps the bar's height free at its top for whatever the browser scrolls into view
 * (the root's scroll-padding-top): a control the keyboard moves to, a heading or a list of
 * problems the app focuses, a part of the page a link names. The height is the bar's own,
 * measured, and measured again whenever the bar changes size (a longer name, larger text, a
 * narrower window); it goes when the bar does.
 *
 * That room is not enough by itself, and what it leaves out is not a matter of sizes. For a
 * text field the browser brings the place where typing goes into view, not the field: it stops
 * once the first line is clear, with the field's own top edge, its border and padding, still
 * under the bar. So the rule is also held directly: whenever focus arrives on something whose
 * top is above the bar's lower edge, the page moves by exactly that much. It is done as the
 * focus arrives, when the browser has already moved the page as far as it will, on what is
 * there then: no timer, and nothing to wait for. An element taller than the room that is
 * left cannot be wholly in view; its top is clear of the bar all the same.
 */
function ActingBar({ acting, name }: { acting: Menu["acting"]; name: string }) {
  const { lang, t } = useT();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const bar = useRef<HTMLDivElement>(null);
  const shown = acting !== null;
  // Before the page's own effects run, which is when a page focuses its heading.
  useLayoutEffect(() => {
    const el = bar.current;
    if (!shown || !el) return;
    const root = document.documentElement;
    const keepRoom = () => {
      root.style.scrollPaddingTop = `${Math.ceil(el.getBoundingClientRect().height)}px`;
    };
    keepRoom();
    const resized = new ResizeObserver(keepRoom);
    resized.observe(el);
    const clearOfBar = (event: FocusEvent) => {
      const target = event.target;
      // The bar's own button is in the bar; the link that skips to the content is placed at
      // the top of the window when it has focus, and drawn in front of the bar (layout.css).
      if (!(target instanceof Element) || el.contains(target)) return;
      if (target.classList.contains("skip-link")) return;
      const under = el.getBoundingClientRect().bottom - target.getBoundingClientRect().top;
      // By whole pixels, rounded up: a page does not move by part of one, and what is left of
      // a part would be left under the bar.
      if (under > 0) window.scrollBy({ top: -Math.ceil(under), behavior: "instant" });
    };
    document.addEventListener("focusin", clearOfBar);
    return () => {
      resized.disconnect();
      document.removeEventListener("focusin", clearOfBar);
      root.style.removeProperty("scroll-padding-top");
    };
  }, [shown]);
  async function returnToYourself() {
    if (!acting || busy.current) return;
    busy.current = true;
    const ended = await api("/api/me/acting/end", { method: "POST", body: {} });
    busy.current = false;
    // 409: the acting had ended already (the chair's role was taken, or another tab returned).
    if (!ended.ok && ended.status !== 409) return setFailed(true);
    setFailed(false);
    // Who the browser is signed in as has changed: the frame and the other tabs are told,
    // and this tab goes back to where the test people are.
    sessionChanged(null);
    navigate(`/${lang}/c/${acting.slug}/test-users`);
  }
  return (
    <div className="acting-bar" role="status" ref={bar}>
      {acting && (
        <>
          <span className="acting-who">
            <strong>{t("actingAs", { name })}</strong>
            <span className="acting-where">
              {" · "}
              <Localized text={acting.title} fallback={acting.defaultLanguage} />
            </span>
            {failed && <span className="acting-failed"> {t("actingReturnFailed")}</span>}
          </span>
          <button type="button" className="acting-return" onClick={returnToYourself}>
            {t("actingReturn")}
          </button>
        </>
      )}
    </div>
  );
}

/**
 * The conference an address is under: the slug of "/<language>/c/<slug>", whatever follows
 * it and whether or not the app has a page there. Null for every other address.
 */
export function conferenceAddressed(pathname: string): string | null {
  return /^\/[a-z]{2}\/c\/([a-z0-9][a-z0-9_-]{0,63})(?:\/|$)/.exec(pathname)?.[1] ?? null;
}

/** The id of the sentence the practice banner says: every page's heading is described by it. */
const PRACTICE_BANNER = "practice-banner";

/**
 * The banner of a practice conference (spec 07): on every screen that belongs to one, before
 * the header and the page, one sentence that says this is a practice conference and that
 * nothing sent here is real or will be considered, and where the real conference is. It
 * cannot be closed. It is in the page's flow, not fixed over it: it takes no room from the
 * form at any size of text, and every screen begins with it.
 */
function PracticeBanner({ of }: { of: Extract<PracticeView, { practice: true }>["of"] }) {
  const { lang, t } = useT();
  return (
    <aside className="practice-banner" aria-label={t("practiceLabel")}>
      <p id={PRACTICE_BANNER}>
        <strong>{t("practiceBanner")}</strong>
        {of && (
          <>
            {" "}
            {t("practiceReal")}{" "}
            <Link to={`/${lang}/c/${of.slug}`} className="practice-real">
              <Localized text={of.title} fallback={of.defaultLanguage} />
            </Link>
            .
          </>
        )}
      </p>
    </aside>
  );
}

/**
 * A conference's look as the frame wears it (spec 06, step 3): its accent for each theme,
 * with the colour of the words on it, as values the style sheet takes up (look.css, which
 * knows which theme is on), and its fonts, each one the app ships. Nothing else of the frame
 * can be set by a look.
 */
function lookStyle({ base, look }: LookView): CSSProperties {
  const style: Record<string, string> = {};
  if (look.accent) {
    for (const theme of ["light", "dark"] as const) {
      style[`--look-accent-${theme}`] = look.accent[theme];
      style[`--look-accent-text-${theme}`] = accentTextFor(
        look.accent[theme],
        LOOK_GROUNDS[base][theme].ink,
      );
    }
  }
  if (look.fonts) {
    style["--font-display"] = FONT_PAIRS[look.fonts].display;
    style["--font-sans"] = FONT_PAIRS[look.fonts].text;
  }
  return style as CSSProperties;
}

function Shell() {
  const { lang, t } = useT();
  const { slug } = useParams<{ slug?: string }>();
  const location = useLocation();
  const focusPending = useRef(false);
  const lastKey = useRef(location.key);
  const lastPage = useRef(location.pathname + location.search);
  const lastPath = useRef(location.pathname);
  // slug is only set on /c/:slug routes; dressed is undefined for a plain conference, and on
  // home, which says itself whose identity it wears while it is an invitation (Home.tsx).
  const dressed = slug ? dressedAs(slug) : undefined;
  // The conference a page of the front address shows (Home.tsx), which the address does not
  // name; and the look of the conference the page is about (spec 06, step 3), read again once
  // a chair has saved it. A server from before looks has no such address: no look, then.
  const [front, setFront] = useState<string | null>(null);
  const [lookSaves, setLookSaves] = useState(0);
  useEffect(() => {
    const saved = () => setLookSaves((n) => n + 1);
    window.addEventListener(LOOK_SAVED, saved);
    return () => window.removeEventListener(LOOK_SAVED, saved);
  }, []);
  const wearer = slug ?? front;
  const lookAnswer = useApi<LookView>(wearer ? `/api/conferences/${wearer}/look` : null, lookSaves);
  const look = wearer && lookAnswer?.ok ? lookAnswer.data : null;
  // A practice conference (spec 07) says so on every screen that belongs to it. Which
  // conference a screen belongs to is in its address (/c/<slug>, whatever follows), or the
  // screen says it itself (useScreenOf: a proposal's page, an invitation). The front address
  // is never a practice conference's.
  // Read from the address itself, not from the route that matched it: an address under a
  // conference that names no page ("We could not find that page") is that conference's
  // screen too, and the route for it has no slug.
  const addressed = conferenceAddressed(location.pathname);
  const [screen, setScreen] = useState<ScreenConference | null>(null);
  const about = addressed ?? screen?.slug ?? null;
  const practiceAnswer = useApi<PracticeView>(about ? `/api/conferences/${about}/practice` : null);
  const told =
    about && practiceAnswer?.ok && practiceAnswer.data.practice ? practiceAnswer.data : null;
  // Where the server does not say (the reader may not open the conference yet), what the
  // screen itself was told stands: the banner is there, without the way to the real one.
  const practice: Extract<PracticeView, { practice: true }> | null =
    told ??
    (!addressed && screen?.practice ? { view: "practice", practice: true, of: null } : null);
  // Who is signed in, and which of their own pages have something on them.
  const menu = useMenu();
  const manages = (menu?.manages.count ?? 0) > 0;
  const links = Boolean(menu?.submissions || menu?.reviews || manages);

  // A route change (not the first load) asks the next page heading to take focus, so screen
  // reader and keyboard users land on the new content. Set during render, before child effects.
  // A move to another part of the same page ("#formats") is not a new page: the page takes
  // people to that part itself, and its heading stays out of it.
  // Nor is a page that only lists something else under the same address (the filters of the
  // chairs' list, kept in the address: SAME_VIEW): the focus stays where the person is working.
  if (lastKey.current !== location.key) {
    const page = location.pathname + location.search;
    const sameView = isSameView(location.state) && location.pathname === lastPath.current;
    if (!sameView && (page !== lastPage.current || !location.hash)) focusPending.current = true;
    lastKey.current = location.key;
    lastPage.current = page;
    lastPath.current = location.pathname;
  }

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // A bare /c/:slug route only gets its hero when that conference has a distinct identity to
  // wear; home keeps its hero regardless (slug is unset there, so `!slug` is true).
  const hero = hasHero(location.pathname) && (!slug || Boolean(dressed));
  const crashed = hero ? (
    <div className="sheet">
      <Crashed />
    </div>
  ) : (
    <Crashed />
  );

  return (
    <FocusPending.Provider value={focusPending}>
      <div
        className={hero ? "shell shell-hero" : "shell"}
        data-dressed={dressed}
        data-look={look?.look.accent ? look.base : undefined}
        style={look ? lookStyle(look) : undefined}
      >
        <BandArt />
        <a className="skip-link" href="#main">
          {t("skipToContent")}
        </a>
        <ActingBar acting={menu?.acting ?? null} name={menu?.account?.name ?? ""} />
        {practice && <PracticeBanner of={practice.of} />}
        <header className="site-header">
          <div className="nav-pill">
            <Link to={`/${lang}/`} className="brand">
              <Wordmark />
            </Link>
            {/* The conference's own mark, where its look has one: beside the site's. */}
            {look?.logo && wearer && (
              <img
                className="conference-logo"
                src={pageImageAddress(wearer, look.logo.id)}
                alt={look.logo.description}
                width={look.logo.width}
                height={look.logo.height}
              />
            )}
            {/* A person's own pages, once there is something on them (session.ts). */}
            {links && (
              <nav aria-label={t("navMain")} className="site-nav">
                {/* NavLink marks the current page (aria-current="page"). */}
                {menu?.submissions && <NavLink to={`/${lang}/my`}>{t("navMySubmissions")}</NavLink>}
                {menu?.reviews && <NavLink to={`/${lang}/reviews`}>{t("navMyReviews")}</NavLink>}
                {/* For whoever manages a conference: straight to it when there is one to
                    open, and to the list of them otherwise (spec 03, §1.9). */}
                {manages && (
                  <NavLink
                    to={
                      menu?.manages.open
                        ? `/${lang}/c/${menu.manages.open}/manage`
                        : `/${lang}/manage`
                    }
                    end
                  >
                    {t("manageTitle")}
                  </NavLink>
                )}
              </nav>
            )}
            {/* The languages and who is signed in: the right end of the header on a wide
                screen, its second row on a phone. Everything in the header is in the order
                in which it is seen, at every width, which is the order the keyboard follows. */}
            <div className="nav-end">
              <nav aria-label={t("navLanguage")} className="lang-nav">
                <ul className="lang-switch">
                  {LANGS.map((l) => (
                    <li key={l}>
                      {/* The code is what shows; the name follows it for screen readers. */}
                      <Link
                        to={pathIn(l, location.pathname, location.search)}
                        lang={l}
                        hrefLang={l}
                        title={LANG_NAMES[l]}
                        aria-current={l === lang ? "true" : undefined}
                      >
                        {l.toUpperCase()}
                        <span className="visually-hidden"> {LANG_NAMES[l]}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
              {/* Last in the header, at the right: who is signed in, by the name they gave
                  or else their address, which leads to their account; or "Sign in". Its
                  place is kept while the server says which, so nothing moves when it has. */}
              <div className="account">
                {menu?.account && (
                  <NavLink to={`/${lang}/me`}>
                    <span className="visually-hidden">{t("navAccount")}: </span>
                    <span className="account-name">{menu.account.name ?? menu.account.email}</span>
                  </NavLink>
                )}
                {menu && !menu.account && (
                  <NavLink to={`/${lang}/sign-in`}>{t("navSignIn")}</NavLink>
                )}
              </div>
            </div>
          </div>
        </header>
        {/* Hero pages render their hero and their own sheet; every other page is the sheet. */}
        <FrameMenu.Provider value={menu}>
          <FrontConference.Provider value={setFront}>
            <ScreenOf.Provider value={setScreen}>
              <PracticeNote.Provider value={practice ? PRACTICE_BANNER : null}>
                <main id="main" className={hero ? undefined : "sheet"}>
                  {/* A new page (not a language switch) gets a fresh boundary. */}
                  <ErrorBoundary key={withoutLang(location.pathname)} fallback={crashed}>
                    <Outlet />
                  </ErrorBoundary>
                </main>
              </PracticeNote.Provider>
            </ScreenOf.Provider>
          </FrontConference.Provider>
        </FrameMenu.Provider>
        <footer className="site-footer">
          <span className="contours" aria-hidden="true" />
          <div className="footer-inner">
            <p className="brand">
              <Wordmark />
            </p>
            <p>{t("footer")}</p>
            <p className="footer-links">
              <a href="https://eliterature.org" rel="noreferrer">
                {t("footerOrg")}
              </a>
              {/* A conference's page adds the link to its own site here (FooterLink in ui.tsx). */}
              <span className="footer-slot" id={FOOTER_SLOT} />
            </p>
          </div>
        </footer>
      </div>
    </FocusPending.Provider>
  );
}
