import { describe, expect, it } from "vitest";
import type { ConferenceSummary } from "./api";
import { pickFeatured } from "./featured";

const k = (slug: string, more: Partial<ConferenceSummary> = {}): ConferenceSummary => ({
  slug,
  phase: "cfp_open",
  year: 2027,
  title: { en: slug },
  theme: { en: "A theme" },
  location: { en: "Somewhere" },
  modality: "hybrid",
  dates: { start: "2027-08-03", end: "2027-08-06" },
  placeholder: false,
  callOpen: false,
  callState: "closed",
  ...more,
});

describe("the conference the front page features", () => {
  it("is the one whose call is open, else the one furthest from the archive, else the most recent", () => {
    expect(pickFeatured([])).toBeUndefined();
    expect(
      pickFeatured([k("old", { phase: "archived" }), k("open", { callOpen: true })])?.slug,
    ).toBe("open");
    expect(
      pickFeatured([k("late", { phase: "published" }), k("early", { phase: "reviewing" })])?.slug,
    ).toBe("early");
    expect(pickFeatured([k("a", { year: 2026 }), k("b", { year: 2027 })])?.slug).toBe("b");
  });

  it("is never a practice conference, whatever its call and its phase, for whoever is shown one in the list", () => {
    const real = k("meeting", { phase: "draft" });
    const copy = k("meeting-practice", { practice: true, callOpen: true, callState: "open" });
    expect(pickFeatured([real, copy])?.slug).toBe("meeting");
    expect(pickFeatured([copy, real])?.slug).toBe("meeting");
    expect(pickFeatured([copy, k("archived", { phase: "archived", year: 2020 })])?.slug).toBe(
      "archived",
    );
    // Shown nothing but a practice conference, the front page features none.
    expect(pickFeatured([copy])).toBeUndefined();
    // And the list it was handed is as it was.
    const list = [copy, real];
    pickFeatured(list);
    expect(list.map((x) => x.slug)).toEqual(["meeting-practice", "meeting"]);
  });
});
