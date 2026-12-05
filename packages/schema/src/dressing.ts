/**
 * Which conferences wear a distinct visual identity (fonts, contour art, palette — see
 * docs/design/visual-identity.md), beyond the app's shared default look. Hand-maintained and
 * deliberately separate from the `conferences` registry: conference *content* is always
 * server-fetched, never bundled into the client, and this lookup needs to stay that way too —
 * it only ever returns a key, never config data.
 */
import { PRACTICE_SUFFIX } from "./practice";

const DRESSED = new Map<string, string>([
  ["elo2027", "elo2027"],
  // apps/server/src/fixtures.ts's seedOpenCall() clones elo2027 under this slug for dev/e2e use.
  ["elo2027-open", "elo2027"],
  // seedCallPage() does the same for the conference whose own page is ELO 2027's call (spec 06).
  ["elo2027-page", "elo2027"],
]);

/**
 * The identity key a conference's pages should wear, if any. Pure; safe for the browser bundle.
 *
 * A practice copy (spec 07) that is named after its source, "<source>-practice", wears what
 * its source wears: it is a copy, and looks like one. It is told apart by its banner, never
 * by its look.
 */
export function dressedAs(slug: string): string | undefined {
  return (
    DRESSED.get(slug) ??
    (slug.endsWith(PRACTICE_SUFFIX)
      ? DRESSED.get(slug.slice(0, -PRACTICE_SUFFIX.length))
      : undefined)
  );
}
