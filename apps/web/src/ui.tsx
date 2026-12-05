import type { SubmissionStatus } from "@elochair/schema";
import { localizeWithLang } from "@elochair/schema/pure";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router";
import { type Lang, type MessageKey, translate, useT } from "./i18n";
import { statusKey } from "./labels";

/**
 * Set by the shell whenever the route changes; the next page heading to render takes focus.
 * Pages that load data render their heading later, so focus follows the heading, not the URL.
 */
export const FocusPending = createContext<RefObject<boolean> | null>(null);

/**
 * What a page hands the router when it changes its own address without becoming another page:
 * the chairs' list of proposals keeps its filters there. The shell then leaves the focus where
 * it is, on the control that was used, as it did when the filters were in the page alone.
 */
export const SAME_VIEW = { sameView: true } as const;
export const isSameView = (state: unknown): boolean =>
  typeof state === "object" &&
  state !== null &&
  (state as { sameView?: unknown }).sameView === true;

/**
 * The page's h1: names the document (title) and receives focus after navigation. With
 * `focusOnMount` it takes focus when it appears even without a navigation (an error page that
 * replaces a page whose heading already had focus).
 */
export function PageHeading({
  children,
  title,
  focusOnMount = false,
  className,
}: {
  children: ReactNode;
  title?: string;
  focusOnMount?: boolean;
  className?: string;
}) {
  const { t } = useT();
  const ref = useRef<HTMLHeadingElement>(null);
  const pending = useContext(FocusPending);
  // On a screen of a practice conference (spec 07), the heading is described by the banner
  // that says so: whoever lands on the heading, as a screen reader does after a navigation,
  // is told, though the banner stands before it.
  const note = useContext(PracticeNote);
  const name = title ?? (typeof children === "string" ? children : "");

  useEffect(() => {
    document.title = name && name !== t("appName") ? `${name} – ${t("appName")}` : t("appName");
  }, [name, t]);

  useEffect(() => {
    if (focusOnMount) ref.current?.focus();
  }, [focusOnMount]);

  useEffect(() => {
    if (pending?.current && ref.current) {
      pending.current = false;
      ref.current.focus();
    }
  });

  return (
    <h1 ref={ref} tabIndex={-1} className={className} aria-describedby={note ?? undefined}>
      {children}
    </h1>
  );
}

/**
 * Takes people to the part of the page that the address names ("#formats", "#reviewers"), once
 * the page is there: links lead to such parts from other pages and from the top of the same
 * one. That part takes focus as well as the view, so that reading and the keyboard go on from
 * it. The browser cannot do this by itself: the page is drawn after the address has changed.
 *
 * A part inside a block marked `data-arrive-at-start` (a format, in the formats) is shown from
 * the start of that block, so that people see where they are; the part itself is brought into
 * view only if it is not in it then.
 *
 * What it returns names another part in the address without going there: for a control that
 * shows the part in place, and keeps the focus (the chooser of the formats).
 */
export function useHashTarget(ready: boolean): (id: string) => void {
  const { hash, key, search } = useLocation();
  const navigate = useNavigate();
  /** The address the page itself is about to set: nobody is taken anywhere for that one. */
  const inPlace = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` changes with every navigation, so that taking the same link again goes there again
  useEffect(() => {
    const own = inPlace.current === hash;
    inPlace.current = null;
    if (own || !ready || hash.length < 2) return;
    const target = document.getElementById(hash.slice(1));
    if (!target) return;
    target.focus({ preventScroll: true });
    const block = target.closest("[data-arrive-at-start]");
    (block ?? target).scrollIntoView();
    if (block) target.scrollIntoView({ block: "nearest" });
  }, [ready, hash, key]);
  return useCallback(
    (id: string) => {
      const next = `#${id}`;
      if (next === hash) return;
      inPlace.current = next;
      navigate({ search, hash: next }, { replace: true });
    },
    [hash, search, navigate],
  );
}

/**
 * Configuration text in the interface language when available. Text shown in another language
 * (a fallback) is marked with its lang so screen readers pronounce it correctly.
 */
export function Localized({ text, fallback }: { text: Record<string, string>; fallback?: string }) {
  const { lang } = useT();
  const shown = localizeWithLang(text, lang, fallback);
  if (shown.lang.split("-")[0] === lang) return <>{shown.text}</>;
  return <span lang={shown.lang}>{shown.text}</span>;
}

/**
 * The conference runs in English and Spanish side by side, and its site pairs them everywhere
 * ("Key dates / Fechas clave"). The partner is the language shown as the echo of the current one.
 */
export const partnerLang = (lang: Lang): Lang => (lang === "en" ? "es" : "en");

/**
 * The second language of a pair, shown after the first in a lighter weight and accent colour.
 * It is decoration: hidden from assistive technology, so a heading is not read out twice.
 * `below` puts it on a line of its own under what it echoes, without the slash: for a sentence
 * or the label of a button, which "one / other" on one line would make hard to read.
 */
export function Echo({
  text,
  lang,
  below = false,
}: {
  text: string;
  lang: string;
  below?: boolean;
}) {
  return (
    <span className={below ? "echo echo-below" : "echo"} lang={lang} aria-hidden="true">
      {text}
    </span>
  );
}

/** Configuration text in the partner language, as an echo; nothing if it has none of its own. */
export function LocalizedEcho({
  text,
  below = false,
}: {
  text: Record<string, string>;
  below?: boolean;
}) {
  const { lang } = useT();
  const partner = partnerLang(lang);
  const echo = text[partner];
  if (!echo || echo === localizeWithLang(text, lang).text) return null;
  return <Echo text={echo} lang={partner} below={below} />;
}

/**
 * An interface text with its echo under it, as one block: "Start a proposal" over "Iniciar
 * propuesta". `mark` is a sign after the text (an arrow); it is not read out. `more` is read
 * out and not shown: what tells this link from others with the same text on the page.
 */
export function Pair({ k, mark, more }: { k: MessageKey; mark?: string; more?: string }) {
  const { lang, t } = useT();
  const partner = partnerLang(lang);
  return (
    <span className="pair">
      <span className="pair-text">
        {t(k)}
        {more && <span className="visually-hidden"> {more}</span>}
      </span>
      {mark && <span aria-hidden="true"> {mark}</span>}
      <Echo text={translate(partner, k)} lang={partner} below />
    </span>
  );
}

/**
 * A numbered section heading with its echo: "Key dates / Fechas clave ........ 02". A link to
 * its id ("#deadlines") lands on it: it can take focus, though it is no tab stop, and it shows
 * no focus ring (base.css: that is for controls).
 */
export function SectionHeading({ id, k, number }: { id: string; k: MessageKey; number?: string }) {
  const { lang, t } = useT();
  const partner = partnerLang(lang);
  return (
    <div className="section-head">
      <h2 id={id} tabIndex={-1}>
        {t(k)}
        <Echo text={translate(partner, k)} lang={partner} />
      </h2>
      {number && (
        <span className="section-number" aria-hidden="true">
          {number}
        </span>
      )}
    </div>
  );
}

/**
 * The same heading with words a conference wrote (its own page, spec 06): in the reader's
 * language, with its echo in the conference's other language where it has one.
 */
export function WrittenSectionHeading({
  id,
  text,
  fallback,
  number,
}: {
  id: string;
  text: Record<string, string>;
  fallback: string;
  number?: string;
}) {
  return (
    <div className="section-head">
      <h2 id={id} tabIndex={-1}>
        <Localized text={text} fallback={fallback} />
        <LocalizedEcho text={text} />
      </h2>
      {number && (
        <span className="section-number" aria-hidden="true">
          {number}
        </span>
      )}
    </div>
  );
}

/**
 * How a page tells the frame which conference it is showing where the address does not say
 * (the front address of a site that is about one conference): the frame then wears that
 * conference's look, as it does for an address that names it.
 */
export const FrontConference = createContext<(slug: string | null) => void>(() => {});

/**
 * A screen that belongs to a conference, and whose address does not name it (a proposal's
 * page, an invitation), says which conference that is: the frame then shows what every screen
 * of a practice conference shows (spec 07), as it does by itself for an address under
 * /c/:slug. `practice` is what the screen itself was told of the conference, for where the
 * frame may not ask (an invitation to a conference its reader cannot open yet).
 */
export type ScreenConference = { slug: string; practice: boolean };
export const ScreenOf = createContext<(of: ScreenConference | null) => void>(() => {});
export function useScreenOf(slug: string | null | undefined, practice?: boolean): void {
  const say = useContext(ScreenOf);
  useEffect(() => {
    if (!slug) return;
    say({ slug, practice: practice === true });
    return () => say(null);
  }, [say, slug, practice]);
}

/** The id of the practice banner while the frame shows one; every heading is described by it. */
export const PracticeNote = createContext<string | null>(null);

/** Whether the screen belongs to a practice conference: the frame shows its banner. */
export const useIsPractice = (): boolean => useContext(PracticeNote) !== null;

/** What marks something of a practice conference where it is listed among others. */
export function PracticeBadge({ shown }: { shown: boolean | undefined }) {
  const { t } = useT();
  return shown ? (
    <>
      {" "}
      <span className="badge practice-badge">{t("practiceBadge")}</span>
    </>
  ) : null;
}

/** What a page does once a conference's look was saved: the frame reads it again. */
export const LOOK_SAVED = "elochair:look-saved";

/** A mono micro-label above a block ("DATES", "VENUE"). */
export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="eyebrow">{children}</p>;
}

/** The id of the place in the footer where a page puts a link of its own (Shell in App.tsx). */
export const FOOTER_SLOT = "footer-slot";

/**
 * A link to another site that a page adds to the footer, beside the app's own: the website of
 * the conference the page is about. The footer belongs to the shell, so the link is drawn into
 * its slot once the page is there.
 */
export function FooterLink({ href, k }: { href: string; k: MessageKey }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById(FOOTER_SLOT)), []);
  if (!slot) return null;
  return createPortal(
    <a className="paired" href={href} rel="noreferrer">
      <Pair k={k} mark="↗" />
    </a>,
    slot,
  );
}

/** The content sheet, for pages that render a hero above it (see Shell in App.tsx). */
export function Sheet({ wide = false, children }: { wide?: boolean; children: ReactNode }) {
  return <div className={wide ? "sheet sheet-wide" : "sheet"}>{children}</div>;
}

/** One stat tile: a large value over a mono label, read together ("250–300 words"). */
export function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <li>
      <span className="stat-value">{value}</span> <span className="stat-label">{label}</span>
    </li>
  );
}

/** A submission's status, as a coloured badge. */
export function StatusBadge({ status }: { status: SubmissionStatus }) {
  const { t } = useT();
  return <span className={`badge status-${status}`}>{t(statusKey(status))}</span>;
}
