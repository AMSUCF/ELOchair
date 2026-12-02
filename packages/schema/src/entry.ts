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
