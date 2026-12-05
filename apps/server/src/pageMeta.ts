import {
  localize,
  MAIL_LANGUAGES,
  type MailLang,
  pageShare,
  singleConference,
  visitorLanguage,
} from "@elochair/schema";
import { and, eq } from "drizzle-orm";
import type { Db } from "./db/client";
import { pageImages } from "./db/schema";
import { listConferences } from "./repo";
import { loadPublishedPage } from "./services/page";

/*
 * What a shared link and a search engine are told of the front address and of a conference's
 * page (spec 06, §1.8). The app is drawn in the browser, and whoever reads a link's preview
 * runs no script: so the server writes the title, the description, the canonical address and
 * the Open Graph and Twitter tags into the document it sends, from the PUBLISHED page and the
 * conference's settings. Never from a draft, and nothing of a conference that is still one.
 *
 * Everything written into the document is escaped here (escapeHtml), whatever it holds: a
 * conference's title and a page's description are text that chairs typed.
 *
 * A practice conference (spec 07) is said to be none of a crawler's business: every address
 * under it says `noindex, nofollow`, in the document and in a header (app.ts), and its page
 * carries its name as the title and nothing else: no description of its own, no picture, no
 * canonical address, nothing for a shared link.
 */

const APP_NAME = "ELOchair";

/** What a practice conference tells a crawler, in its documents and in a header of them. */
export const ROBOTS_HIDDEN = "noindex, nofollow";

/** What is said of an address under a practice conference: that it is not to be indexed. */
export type HiddenMeta = {
  noindex: true;
  /** The language and the title of its own page; null at every other address under it. */
  lang: MailLang | null;
  title: string | null;
  /** Whether the answer depends on the visitor's languages (the address named none). */
  varies: boolean;
};

export type PageMeta = {
  noindex?: undefined;
  lang: MailLang;
  /** The document's title, as the app itself names the page once it is drawn. */
  title: string;
  /** The title a shared link shows: the conference and its theme. */
  shareTitle: string;
  description: string;
  /** The one address of the page, in this language. */
  canonical: string;
  /** The same page in each language of the site, and where a visitor's language is chosen. */
  alternates: { lang: string; href: string }[];
  /** The picture the chairs chose for shared links, if the published page names one. */
  image: { href: string; width: number; height: number; alt: string } | null;
  /** Whether the answer depends on the visitor's languages (the address named none). */
  varies: boolean;
};

/** "/", "/en", "/en/", "/en/c/slug", "/c/slug": the front address and a conference's page. */
const ADDRESS = new RegExp(
  `^/(?:(${MAIL_LANGUAGES.join("|")})(?:/|$))?(?:c/([a-z0-9][a-z0-9_-]{0,63})/?)?$`,
);
/** Every address under a conference: its page, and each screen that is addressed by it. */
const UNDER = new RegExp(
  `^/(?:(?:${MAIL_LANGUAGES.join("|")})/)?c/([a-z0-9][a-z0-9_-]{0,63})(?:/.*)?$`,
);

/** What a visitor without scripts is told, in each language of the site. */
const NEEDS_SCRIPTS: Record<MailLang, string> = {
  en: "This page needs JavaScript to show the call and the forms. Please turn it on, or open the page in another browser.",
  es: "Esta página necesita JavaScript para mostrar la convocatoria y los formularios. Actívalo o abre la página en otro navegador.",
  pt: "Esta página precisa de JavaScript para mostrar a chamada e os formulários. Ative-o ou abra a página noutro navegador.",
};

/**
 * What to say of the page at an address, or null where the address is neither the front
 * address of a site that is about one conference nor the page of a conference that is public.
 */
export async function pageMeta(
  db: Db,
  origin: string,
  pathname: string,
  acceptLanguage: string | undefined,
): Promise<PageMeta | HiddenMeta | null> {
  const at = ADDRESS.exec(pathname);
  const under = UNDER.exec(pathname)?.[1];
  if (!at && !under) return null;
  const all = await listConferences(db);
  if (!at) {
    // A screen under a conference says nothing of itself, unless the conference is a
    // practice conference: then it says that it is not to be indexed.
    const about = all.find((one) => one.slug === under);
    return about?.practiceOf && about.phase !== "draft"
      ? { noindex: true, lang: null, title: null, varies: false }
      : null;
  }
  const [, named, slug] = at;
  const single = singleConference(all);
  const k = all.find((one) => one.slug === (slug ?? single));
  // A draft conference does not exist for the public, and neither does its page.
  if (!k || k.phase === "draft") return null;
  const lang =
    (named as MailLang | undefined) ?? visitorLanguage(acceptLanguage, k.config.defaultLanguage);
  if (k.practiceOf) {
    return {
      noindex: true,
      lang,
      title: `${localize(k.config.title, lang, k.config.defaultLanguage)} – ${APP_NAME}`,
      varies: named === undefined,
    };
  }
  const page = await loadPublishedPage(db, k.id);
  const share = pageShare(k.config, page, lang);
  // One conference: its page is the front address, and that is its one address.
  const path = single === k.slug ? "/" : `/c/${k.slug}`;
  const inLang = (l: string) => `${origin}/${l}${path === "/" ? "/" : path}`;
  let image: PageMeta["image"] = null;
  if (page?.preview) {
    const [row] = await db
      .select({ width: pageImages.width, height: pageImages.height, alt: pageImages.description })
      .from(pageImages)
      .where(and(eq(pageImages.id, page.preview), eq(pageImages.conferenceId, k.id)));
    if (row) {
      image = { ...row, href: `${origin}/api/conferences/${k.slug}/page/images/${page.preview}` };
    }
  }
  return {
    lang,
    title: `${share.title} – ${APP_NAME}`,
    shareTitle: share.title,
    description: share.description,
    canonical: inLang(lang),
    alternates: [
      ...MAIL_LANGUAGES.map((l) => ({ lang: l as string, href: inLang(l) })),
      { lang: "x-default", href: `${origin}${path}` },
    ],
    image,
    varies: named === undefined,
  };
}

/** Text as it may stand in an HTML document, in an element or in a quoted attribute. */
export const escapeHtml = (text: string): string =>
  text.replace(
    /[&<>"']/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch,
  );

/**
 * The app's document with what is said of one page written into its head, and one paragraph
 * for a visitor without scripts in its body. The document is the app's own (apps/web's
 * index.html, as built); every value is escaped.
 */
export function withMeta(html: string, meta: PageMeta | HiddenMeta): string {
  const e = escapeHtml;
  if (meta.noindex) {
    // A practice conference: not to be indexed, and nothing for a shared link to show.
    const { lang, title } = meta;
    const named = lang ? html.replace(/<html lang="[^"]*"/, () => `<html lang="${e(lang)}"`) : html;
    const titled = title
      ? named.replace(/<title>[^<]*<\/title>/, () => `<title>${e(title)}</title>`)
      : named;
    return titled.replace(
      "</head>",
      () => `  <meta name="robots" content="${ROBOTS_HIDDEN}" />\n  </head>`,
    );
  }
  const tags = [
    `<link rel="canonical" href="${e(meta.canonical)}" />`,
    ...meta.alternates.map(
      (a) => `<link rel="alternate" hreflang="${e(a.lang)}" href="${e(a.href)}" />`,
    ),
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${e(APP_NAME)}" />`,
    `<meta property="og:locale" content="${e(meta.lang)}" />`,
    `<meta property="og:url" content="${e(meta.canonical)}" />`,
    `<meta property="og:title" content="${e(meta.shareTitle)}" />`,
    `<meta property="og:description" content="${e(meta.description)}" />`,
    ...(meta.image
      ? [
          `<meta property="og:image" content="${e(meta.image.href)}" />`,
          `<meta property="og:image:width" content="${meta.image.width}" />`,
          `<meta property="og:image:height" content="${meta.image.height}" />`,
          `<meta property="og:image:alt" content="${e(meta.image.alt)}" />`,
        ]
      : []),
    `<meta name="twitter:card" content="${meta.image ? "summary_large_image" : "summary"}" />`,
    `<meta name="twitter:title" content="${e(meta.shareTitle)}" />`,
    `<meta name="twitter:description" content="${e(meta.description)}" />`,
    ...(meta.image ? [`<meta name="twitter:image" content="${e(meta.image.href)}" />`] : []),
  ].join("\n    ");
  const without = `<noscript><h1>${e(meta.shareTitle)}</h1><p>${e(meta.description)}</p><p>${e(NEEDS_SCRIPTS[meta.lang])}</p></noscript>`;
  // A function for each replacement: "$&" in a title must stay the text it is.
  return html
    .replace(/<html lang="[^"]*"/, () => `<html lang="${e(meta.lang)}"`)
    .replace(/<title>[^<]*<\/title>/, () => `<title>${e(meta.title)}</title>`)
    .replace(
      /<meta name="description"[^>]*>/,
      () => `<meta name="description" content="${e(meta.description)}" />`,
    )
    .replace("</head>", () => `  ${tags}\n  </head>`)
    .replace('<div id="root"></div>', () => `<div id="root"></div>\n    ${without}`);
}
