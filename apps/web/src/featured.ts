import type { ConferenceSummary } from "./api";

/** Later phases of a live conference come first; a draft or an archived one last. */
const PHASE_RANK: Record<ConferenceSummary["phase"], number> = {
  cfp_open: 7,
  reviewing: 6,
  deciding: 5,
  confirming: 4,
  scheduling: 3,
  published: 2,
  draft: 1,
  archived: 0,
};

/**
 * The conference the front page features: the one whose call is open (the server says), else
 * the one furthest from the archive, else the most recent.
 *
 * Never a practice conference (spec 07): where someone is shown one in the list (they hold a
 * role in it), it is among the others, marked, and the front page is a real conference's.
 */
export function pickFeatured(all: readonly ConferenceSummary[]): ConferenceSummary | undefined {
  return all
    .filter((k) => !k.practice)
    .sort(
      (a, b) =>
        Number(b.callOpen) - Number(a.callOpen) ||
        PHASE_RANK[b.phase] - PHASE_RANK[a.phase] ||
        b.year - a.year,
    )[0];
}
