import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ConferenceLook } from "./look";
import {
  accentTextFor,
  contrastRatio,
  FONT_PAIRS,
  LOOK_BASE_FONTS,
  LOOK_BASES,
  LOOK_GROUNDS,
  LOOK_THEMES,
  lookBaseFor,
  lookProblems,
  shownRatio,
  TEXT_CONTRAST,
} from "./lookParts";

const TOKENS = readFileSync(
  fileURLToPath(new URL("../../../apps/web/src/styles/tokens.css", import.meta.url)),
  "utf8",
);
const FONTS = readFileSync(
  fileURLToPath(new URL("../../../apps/web/src/styles/fonts.css", import.meta.url)),
  "utf8",
);

describe("a conference's look", () => {
  it("measures contrast as WCAG 2.1 does", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#777777")).toBe(1);
    // The grey that is just enough on white, and the one that is just not.
    expect(contrastRatio("#767676", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#777777", "#ffffff")).toBeLessThan(4.5);
    // Said to a person, a ratio is never rounded up over the line.
    expect(shownRatio(4.4999)).toBe(4.4);
    expect(shownRatio(4.5)).toBe(4.5);
  });

  it("knows the fonts each of the app's looks has before any are chosen, as the style sheet has them: a pair of the list", () => {
    const value = (block: string, name: string) =>
      new RegExp(`--${name}:\\s*([^;]+);`).exec(block)?.[1]?.replace(/\s+/g, " ").trim();
    const plain = TOKENS.split("@media (prefers-color-scheme: dark)", 2)[0] ?? "";
    const dressed = TOKENS.slice(TOKENS.indexOf('\n.shell[data-dressed="elo2027"],'));
    const blocks = { plain, elo2027: dressed };
    for (const base of LOOK_BASES) {
      const pair = FONT_PAIRS[LOOK_BASE_FONTS[base]];
      // The sample of a look draws its heading in the one and its text in the other, also
      // where the conference has chosen no fonts: what it shows is what the frame wears.
      expect(value(blocks[base], "font-display"), base).toBe(pair.display);
      expect(value(blocks[base], "font-sans"), base).toBe(pair.text);
    }
  });

  it("knows the grounds of the app's two looks as the style sheet has them", () => {
    // The plain look: the first values of the sheet, and its dark theme.
    const value = (block: string, name: string) =>
      new RegExp(`--${name}:\\s*([^;]+);`).exec(block)?.[1]?.trim();
    const [plainLight = "", rest = ""] = TOKENS.split("@media (prefers-color-scheme: dark)", 2);
    const plainDark = rest.split('.shell[data-dressed="elo2027"]')[0] ?? "";
    // The rule itself, not the comment at the top of the sheet that names it.
    const dressed = TOKENS.slice(TOKENS.indexOf('\n.shell[data-dressed="elo2027"],'));
    const [eloLight = "", eloDark = ""] = dressed.split("@media (prefers-color-scheme: dark)", 2);
    const named = (block: string, name: string) => {
      const raw = value(block, name) ?? "";
      const through = /^var\(--([a-z-]+)\)$/.exec(raw)?.[1];
      // A value given by name (var(--paper)) is that name's value, in the look's own block.
      return through ? (value(eloLight, through) ?? value(block, through)) : raw;
    };
    const blocks = {
      plain: { light: plainLight, dark: plainDark },
      elo2027: { light: eloLight, dark: eloDark },
    };
    for (const base of LOOK_BASES) {
      for (const theme of LOOK_THEMES) {
        const ground = LOOK_GROUNDS[base][theme];
        const block = blocks[base][theme];
        expect(named(block, "bg"), `${base} ${theme} bg`).toBe(ground.bg);
        expect(named(block, "surface"), `${base} ${theme} surface`).toBe(ground.surface);
        expect(named(block, "sunken"), `${base} ${theme} sunken`).toBe(ground.sunken);
        expect(named(block, "accent"), `${base} ${theme} accent`).toBe(ground.accent);
      }
    }
    for (const base of LOOK_BASES) {
      for (const theme of LOOK_THEMES) {
        expect(named(blocks[base][theme], "text"), `${base} ${theme} text`).toBe(
          LOOK_GROUNDS[base][theme].text,
        );
      }
    }
    expect(named(plainLight, "text")).toBe(LOOK_GROUNDS.plain.light.ink);
    expect(named(eloLight, "text")).toBe(LOOK_GROUNDS.elo2027.light.ink);
    expect(value(plainDark, "accent-text")).toBe(LOOK_GROUNDS.plain.dark.ink);
    expect(value(eloDark, "accent-text")).toBe(LOOK_GROUNDS.elo2027.dark.ink);
  });

  it("has nothing to say against the looks the app has today: each one's own accent passes on each of its grounds", () => {
    for (const base of LOOK_BASES) {
      const accent = {
        light: LOOK_GROUNDS[base].light.accent,
        dark: LOOK_GROUNDS[base].dark.accent,
      };
      expect(lookProblems({ accent }, base), base).toEqual([]);
    }
    expect(lookProblems({}, "plain")).toEqual([]);
    expect(lookBaseFor("elo2027")).toBe("elo2027");
    expect(lookBaseFor("some-other-conference")).toBe("plain");
  });

  it("says which pair fails, in which theme, and by how much", () => {
    // A pale yellow is unreadable as a link on the light grounds; as a button it takes dark words.
    const pale = lookProblems({ accent: { light: "#ffe98a", dark: "#b8adff" } }, "plain");
    expect(pale.map((p) => `${p.theme} ${p.pair}`)).toEqual([
      "light background",
      "light surface",
      "light sunken",
    ]);
    for (const p of pale) {
      expect(p.needed).toBe(TEXT_CONTRAST);
      expect(p.ratio).toBeLessThan(TEXT_CONTRAST);
      expect(p.ratio).toBeGreaterThanOrEqual(1);
    }
    // A mid grey takes neither white nor dark words well enough.
    const grey = lookProblems({ accent: { light: "#3b2f8f", dark: "#7a7a7a" } }, "plain");
    expect(grey.map((p) => `${p.theme} ${p.pair}`)).toContain("dark button");
    // A dark colour in the dark theme is lost on the dark grounds.
    const lost = lookProblems({ accent: { light: "#1d5e57", dark: "#1d5e57" } }, "elo2027");
    expect(lost.every((p) => p.theme === "dark")).toBe(true);
    expect(lost.length).toBeGreaterThanOrEqual(3);
  });

  it("never passes an accent whose words or links are under 4.5 to 1, whatever the colour", () => {
    const hex = fc
      .tuple(
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
      )
      .map((rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`);
    fc.assert(
      fc.property(hex, hex, fc.constantFrom(...LOOK_BASES), (light, dark, base) => {
        const problems = lookProblems({ accent: { light, dark } }, base);
        for (const theme of LOOK_THEMES) {
          const accent = theme === "light" ? light : dark;
          const ground = LOOK_GROUNDS[base][theme];
          const failing =
            [ground.bg, ground.surface, ground.sunken].some(
              (g) => contrastRatio(accent, g) < 4.5,
            ) || contrastRatio(accentTextFor(accent, ground.ink), accent) < 4.5;
          expect(problems.some((p) => p.theme === theme)).toBe(failing);
        }
      }),
      { numRuns: 500 },
    );
  });

  it("offers only fonts the app ships and serves itself", () => {
    const shipped = [...FONTS.matchAll(/@fontsource(?:-variable)?\/([a-z0-9-]+)\//g)].map(
      (m) => m[1],
    );
    const families = Object.values(FONT_PAIRS).flatMap((pair) =>
      [...`${pair.display},${pair.text}`.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? ""),
    );
    const generic = ["Georgia", "Times New Roman", "Segoe UI", "Roboto", "Noto Sans"];
    for (const family of new Set(families)) {
      if (generic.includes(family)) continue;
      const slug = family
        .replace(/ Variable$/, "")
        .toLowerCase()
        .replace(/ /g, "-");
      expect(shipped, family).toContain(slug);
    }
    for (const pair of Object.values(FONT_PAIRS)) {
      expect(`${pair.display}${pair.text}`).not.toMatch(/url\(|https?:|\/\//);
    }
  });

  it("is a few choices and nothing else: no style sheet, no address, no font of one's own", () => {
    expect(ConferenceLook.parse({})).toEqual({});
    expect(
      ConferenceLook.parse({ accent: { light: "#1D5E57", dark: "#C9E59A" }, fonts: "serif" }),
    ).toEqual({ accent: { light: "#1d5e57", dark: "#c9e59a" }, fonts: "serif" });
    for (const bad of [
      { css: "body{display:none}" },
      { accent: { light: "red", dark: "#ffffff" } },
      { accent: { light: "#fff", dark: "#ffffff" } },
      { accent: { light: "url(https://elsewhere.example/x)", dark: "#ffffff" } },
      { accent: { light: "#1d5e57" } },
      { fonts: "Comic Sans MS" },
      { fonts: "https://elsewhere.example/font.woff2" },
      { logo: "https://elsewhere.example/logo.png" },
      { accent: { light: "#1d5e57", dark: "#c9e59a", hover: "#000000" } },
    ]) {
      expect(ConferenceLook.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
