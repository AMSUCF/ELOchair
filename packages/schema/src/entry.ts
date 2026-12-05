import type { ConferenceConfig } from "./config";
import { hasStrayInvisible } from "./invisible";
import { LIMITS } from "./limits";
import { countWords } from "./words";

/*
 * The rules for what a proposal holds about each of its people (spec 05, §1.4) that the page
 * and the server both ask: what the link may be, and how long the bio. Zod-free, so that the
 * page can say what is wrong before anything is sent; the server decides.
 */

/**
 * Why a link is refused:
 * - `too_long`: more than LIMITS.link characters;
 * - `not_https`: not one whole address that begins with "https://". That is also a host name
 *   without the scheme ("example.org/me"), another scheme ("http:", "javascript:", "mailto:"),
 *   two addresses, and an address with a space, a backslash, a control character or an
 *   invisible character in it;
 * - `credentials`: a user name or a password in the address ("https://name@example.org"),
 *   which can make an address read as another site's;
 * - `host`: a host that is no name on the web: a single word ("https://localhost"), or
 *   numbers ("https://10.0.0.1", "https://[::1]").
 */
export type EntryLinkProblem = "too_long" | "not_https" | "credentials" | "host";

const WHOLE_HTTPS = /^https:\/\/[^\s\\\p{Cc}]+$/iu;
/** A host of two or more labels whose last begins with a letter: a name, never numbers. */
const NAMED_HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?$/;

/**
 * What keeps a link from being a person's link on a proposal, or null where it can be one. The
 * link is taken as it is written: trim it first.
 */
export function entryLinkProblem(link: string): EntryLinkProblem | null {
  if (link.length > LIMITS.link) return "too_long";
  if (!WHOLE_HTTPS.test(link) || hasStrayInvisible(link)) return "not_https";
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return "not_https";
  }
  if (url.protocol !== "https:") return "not_https";
  // Whatever stands before an "@" in the part that names the host, an empty name too.
  const authority = link.slice("https://".length).split(/[/?#]/)[0] ?? "";
  if (authority.includes("@") || url.username !== "" || url.password !== "") return "credentials";
  return NAMED_HOST.test(url.hostname) ? null : "host";
}

/**
 * A bio longer than the conference allows (`rules.bio.maxWords`), with the two numbers; null
 * where it is within the limit or the conference has none. Words are counted as everywhere in
 * the app (countWords), in the language of the proposal: a bio is in whatever language its
 * person writes, and the proposal's is the one the page and the server both know.
 */
export function bioOverLimit(
  config: Pick<ConferenceConfig, "rules">,
  language: string,
  bio: string | null | undefined,
): { count: number; max: number } | null {
  const max = config.rules.bio?.maxWords;
  if (!max || !bio) return null;
  const count = countWords(bio, language);
  return count > max ? { count, max } : null;
}

/**
 * Which saved entry this is: one number made of its four values, the same wherever it is
 * worked out (the page and the server both ask this), and another as soon as any of the four
 * is another. It is how a save says what it was typed on (`base` in EntryInput): text that was
 * typed while the entry said one thing is never saved over an entry that says something else
 * by then, unless the person has seen what it says now and chosen to (spec 05, §1.4).
 * - A value that is missing, empty or all spaces is no value, whichever of those it is.
 * - Someone with no entry at all has the entry with no values.
 * - The same four values give the same number whoever saved them and whenever: nothing newer
 *   would be lost by saving over an entry that says the same.
 *
 * A number of 53 bits (cyrb53, two 32-bit hashes mixed), so that it is a whole number
 * everywhere it travels. It is no secret and no proof: it keeps people from overwriting each
 * other by accident, and whoever may save an entry may also choose to replace it.
 */
export function entryRevision(
  entry:
    | {
        name?: string | null;
        affiliation?: string | null;
        bio?: string | null;
        link?: string | null;
      }
    | null
    | undefined,
): number {
  const value = (v: string | null | undefined) => (v?.trim() ? v : null);
  const text = JSON.stringify([
    value(entry?.name),
    value(entry?.affiliation),
    value(entry?.bio),
    value(entry?.link),
  ]);
  return revisionOfText(text);
}

/**
 * The same for what ELMS records of an entity (spec 08, §2), which is saved by itself: which
 * saved values a save of them was made on. Someone of whom nothing is said has the number of
 * the empty one.
 */
export function entityRevision(
  entity:
    | {
        type?: string | null;
        country?: string | null;
        creditedAs?: string | null;
        relators?: readonly string[];
        primary?: boolean;
      }
    | null
    | undefined,
): number {
  const value = (v: string | null | undefined) => (v?.trim() ? v : null);
  return revisionOfText(
    JSON.stringify([
      value(entity?.type),
      value(entity?.country),
      value(entity?.creditedAs),
      [...(entity?.relators ?? [])],
      entity?.primary === true,
    ]),
  );
}

function revisionOfText(text: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
