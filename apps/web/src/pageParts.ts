import type { ConferenceConfig, PageSection } from "@elochair/schema";
import { two } from "./formats";

/*
 * What a conference's own page works out before it draws anything (pageView.tsx): which
 * sections are numbered, and the order of its key dates. Pure, so that it is tested here.
 */

/**
 * The number each section of a page is given, in the page's order: "01", "02", as the call
 * numbers its sections. A section is numbered if it has a heading of its own that is no part
 * of the section above; the formats and the key dates always have one.
 */
export function numbered(sections: readonly PageSection[]): (string | undefined)[] {
  let n = 0;
  return sections.map((section) => {
    const counts =
      section.kind === "formats" ||
      section.kind === "dates" ||
      ("heading" in section &&
        section.heading !== undefined &&
        !("part" in section && section.part) &&
        !(section.kind === "list" && section.folded));
    if (!counts) return undefined;
    n += 1;
    return two(n);
  });
}

type Deadline = "submissionsOpen" | "submissionsClose" | "notification" | "finalMaterials";
type Extra = Extract<PageSection, { kind: "dates" }>["extra"][number];

/** One line of the key dates: a deadline of the settings, the conference's days, or an added date. */
export type DatedLine =
  | { kind: "deadline"; key: Deadline }
  | { kind: "conference" }
  | { kind: "added"; date: Extra; index: number };

const DEADLINES: readonly Deadline[] = [
  "submissionsOpen",
  "submissionsClose",
  "notification",
  "finalMaterials",
];

/**
 * The key dates in the order of their days: the four deadlines of the settings, each on the
 * day its call states (the day as written, on the clock it was written on), the conference's
 * first day, and each date the chairs added, on its own day. On one day, a deadline comes
 * first, then what the chairs added in their order, then the conference itself: a date added
 * for the conference's first day is read before the conference.
 */
export function keyDates(
  config: Pick<ConferenceConfig, "deadlines" | "dates">,
  extra: readonly Extra[],
): DatedLine[] {
  const lines: { day: string; rank: number; line: DatedLine }[] = [
    ...DEADLINES.map((key, i) => ({
      day: config.deadlines[key].slice(0, 10),
      rank: i,
      line: { kind: "deadline", key } as DatedLine,
    })),
    ...extra.map((date, index) => ({
      day: date.on,
      rank: DEADLINES.length + index,
      line: { kind: "added", date, index } as DatedLine,
    })),
    {
      day: config.dates.start,
      rank: Number.MAX_SAFE_INTEGER,
      line: { kind: "conference" },
    },
  ];
  return lines
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.rank - b.rank))
    .map((l) => l.line);
}
