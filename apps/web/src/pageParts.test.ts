import type { PageSection } from "@elochair/schema";
import { describe, expect, it } from "vitest";
import { keyDates, numbered } from "./pageParts";

const line = (en: string) => ({ en });
const body = { en: [{ type: "p" as const, runs: [{ text: "x" }] }] };

describe("a conference's own page", () => {
  it("numbers the sections that have a heading of their own, the formats and the key dates, and no part of a section, folded list, or section without a heading", () => {
    const sections: PageSection[] = [
      { kind: "logos", anchor: "partners", items: [] },
      { kind: "text", anchor: "theme", heading: line("Call"), body },
      { kind: "text", anchor: "ai", heading: line("A statement"), part: true, body },
      { kind: "list", anchor: "refs", heading: line("References"), folded: true, items: [] },
      { kind: "formats", anchor: "submit" },
      { kind: "button", anchor: "go", button: { to: "start" } },
      { kind: "dates", anchor: "dates", extra: [] },
      { kind: "text", anchor: "plain", body },
      { kind: "people", anchor: "team", heading: line("Committee"), people: [] },
      { kind: "contact", anchor: "contact" },
    ];
    expect(numbered(sections)).toEqual([
      undefined,
      "01",
      undefined,
      undefined,
      "02",
      undefined,
      "03",
      undefined,
      "04",
      undefined,
    ]);
  });

  it("puts the key dates in the order of their days: the settings' deadlines, the conference, and each date the chairs added in its place", () => {
    const config = {
      deadlines: {
        submissionsOpen: "2031-01-11T00:00:00-05:00",
        submissionsClose: "2031-02-14T23:59:00-12:00",
        notification: "2031-04-30T23:59:00-05:00",
        finalMaterials: "2031-05-31T23:59:00-05:00",
      },
      dates: { start: "2031-08-03", end: "2031-08-06" },
    };
    const added = (on: string, label: string) => ({ on, label: line(label) });
    const order = keyDates(config, [
      added("2031-08-03", "The day before"),
      added("2031-05-01", "Registration opens"),
      added("2031-06-01", "Programme"),
      added("2030-12-01", "Long before"),
      added("2031-09-01", "Afterwards"),
    ]).map((l) =>
      l.kind === "deadline" ? l.key : l.kind === "conference" ? "conference" : l.date.label.en,
    );
    expect(order).toEqual([
      "Long before",
      "submissionsOpen",
      "submissionsClose",
      "notification",
      "Registration opens",
      "finalMaterials",
      "Programme",
      // A date added for the conference's first day comes before the conference itself.
      "The day before",
      "conference",
      "Afterwards",
    ]);
    expect(keyDates(config, []).map((l) => l.kind)).toEqual([
      "deadline",
      "deadline",
      "deadline",
      "deadline",
      "conference",
    ]);
  });
});
