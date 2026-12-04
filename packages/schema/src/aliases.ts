/*
 * A conference's short addresses (the user tests' follow-up of 2026-12-04, item 13): names such
 * as "elo27", listed in its configuration (`aliases`), each of which is an address of its own
 * at the top of the site ("/elo27") that the server answers with a redirect to the
 * conference's page. The conference's slug is not one of them and never changes: it is in
 * every stored address, export and email. Zod-free: the configuration's schema, the server
 * and the pages read this one definition.
 */

/** The most short addresses one conference has. */
export const MOST_ALIASES = 5;

/**
 * The first parts of an address that are the app's own, or that the server it runs behind
 * answers itself: no conference may take one as a short address. The languages the site is
 * shown in; what the server answers at the top of the site ("api", "assets", "healthz"); the
 * pages every language has ("c", "s", "me", …), which are not first parts today and are kept
 * free so that they never have to be told apart from a conference; and a few names a web
 * server or a deployment claims ("mail" is the practice copy's mailbox).
 *
 * Two tests hold this list to the routes there are: every first part the server's own routes
 * name (apps/server/src/aliases.test.ts), and every part the app's router names
 * (apps/web/src/aliases.test.ts), is in it. A new route with a new first word fails one of
 * them until the word is added here.
 */
export const RESERVED_SEGMENTS: readonly string[] = [
  // The languages of the site.
  "en",
  "es",
  "pt",
  // The server's own.
  "api",
  "assets",
  "healthz",
  // The pages of the app, under every language.
  "c",
  "s",
  "me",
  "my",
  "reviews",
  "manage",
  "auth",
  "sign-in",
  "invitation",
  "role-invitation",
  // What a web server, a browser or a deployment may claim at the top of a site.
  "mail",
  "static",
  "public",
  "admin",
  "login",
  "favicon",
  "robots",
  "index",
  "www",
];

export const isReservedSegment = (segment: string): boolean =>
  RESERVED_SEGMENTS.includes(segment.toLowerCase());

/** What a short address is written as: a machine key (lower-case letters, digits, "_"). */
export const ALIAS = /^[a-z][a-z0-9_]{0,63}$/;

/** A conference as the others see it for this: its slug and its short addresses. */
export type Addressed = { slug: string; aliases?: readonly string[] };

export type AliasConflict = {
  /** The position of the alias in the configuration's list. */
  index: number;
  alias: string;
  /**
   * Another conference's short address, or a conference's slug (its own among them); and, at
   * position -1, the conference's own slug where another conference holds it as a short
   * address (`slug_is_alias`: a conference cannot be made under such a slug).
   */
  code: "alias_taken" | "alias_is_slug" | "slug_is_alias";
};

/**
 * Which of a conference's short addresses it may not have because of what the conferences
 * there are already hold: one that another conference has, and one that is a conference's
 * slug, another's or its own. `others` are the other conferences (one with the same slug is
 * the conference itself as it is stored, and is left out). What a configuration can tell by
 * itself (a reserved word, a name listed twice) is its schema's to refuse.
 */
export function aliasConflicts(config: Addressed, others: readonly Addressed[]): AliasConflict[] {
  const rest = others.filter((o) => o.slug !== config.slug);
  const out: AliasConflict[] = [];
  if (rest.some((o) => (o.aliases ?? []).includes(config.slug))) {
    out.push({ index: -1, alias: config.slug, code: "slug_is_alias" });
  }
  (config.aliases ?? []).forEach((alias, index) => {
    if (alias === config.slug || rest.some((o) => o.slug === alias)) {
      out.push({ index, alias, code: "alias_is_slug" });
    } else if (rest.some((o) => (o.aliases ?? []).includes(alias))) {
      out.push({ index, alias, code: "alias_taken" });
    }
  });
  return out;
}

/**
 * The language a visitor is taken to from a short address: the first of the site's languages
 * among the ones their browser asks for (the `Accept-Language` header, best first, as the
 * front page chooses from the browser's own list), else the conference's main language if
 * the site has it, else English.
 */
export function visitorLanguage(
  acceptLanguage: string | null | undefined,
  mainLanguage: string,
): "en" | "es" | "pt" {
  const site = (code: string) => {
    const base = code.trim().toLowerCase().split("-")[0];
    return base === "en" || base === "es" || base === "pt" ? base : null;
  };
  const asked = (acceptLanguage ?? "")
    .split(",")
    .map((part, order) => {
      const [code = "", ...params] = part.split(";");
      const q = params.map((p) => /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(p)?.[1]).find(Boolean);
      const weight = q === undefined ? 1 : Number(q);
      return { code, order, weight: Number.isFinite(weight) ? weight : 0 };
    })
    .filter((x) => x.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.order - b.order);
  for (const { code } of asked) {
    const lang = site(code);
    if (lang) return lang;
  }
  return site(mainLanguage) ?? "en";
}
