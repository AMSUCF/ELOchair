import { dressedAs } from "./dressing";

/*
 * A conference's look (spec 06, step 3): an accent colour for the light and for the dark
 * theme, a pair of fonts from the short list the app ships, and a logo. Zod-free, so that the
 * settings screen measures a colour as the server does, before anything is sent.
 *
 * A look is laid over one of the two looks the app has: the plain one, and ELO 2027's forest
 * and paper (which a conference wears by `dressedAs`). It changes the accent on the page's
 * own grounds, the fonts, and what stands in the header; nothing else. A conference that sets
 * nothing looks as it always did.
 */

export const LOOK_BASES = ["plain", "elo2027"] as const;
export type LookBase = (typeof LOOK_BASES)[number];
export const LOOK_THEMES = ["light", "dark"] as const;
export type LookTheme = (typeof LOOK_THEMES)[number];

/** The look a conference's own look is laid over. */
export const lookBaseFor = (slug: string): LookBase =>
  dressedAs(slug) === "elo2027" ? "elo2027" : "plain";

/**
 * What the accent sits on, and what sits on it, in each of the app's looks and themes: the
 * page's background, a card's surface, a sunken panel, the page's text, and the dark ink a
 * button's words can be. They are the values of apps/web/src/styles/tokens.css, and a test holds them to it.
 */
export const LOOK_GROUNDS: Record<
  LookBase,
  Record<
    LookTheme,
    { bg: string; surface: string; sunken: string; text: string; ink: string; accent: string }
  >
> = {
  plain: {
    light: {
      bg: "#f7f5ef",
      surface: "#ffffff",
      sunken: "#efece3",
      text: "#1c1a2e",
      ink: "#1c1a2e",
      accent: "#3b2f8f",
    },
    dark: {
      bg: "#14132a",
      surface: "#1d1b3a",
      sunken: "#1a1836",
      text: "#f1eee6",
      ink: "#14132a",
      accent: "#b8adff",
    },
  },
  elo2027: {
    light: {
      bg: "#f3f5ee",
      surface: "#fbfcf8",
      sunken: "#e7ece0",
      text: "#17251e",
      ink: "#17251e",
      accent: "#1d5e57",
    },
    dark: {
      bg: "#12261d",
      surface: "#1a2c24",
      sunken: "#0e1f18",
      text: "#eef2ea",
      ink: "#10261d",
      accent: "#c9e59a",
    },
  },
};

/**
 * The pairs of fonts a conference chooses among: one for headings, one for everything else.
 * Every font is one the app ships and serves from its own origin (styles/fonts.css): a look
 * never loads a font from anywhere.
 */
export const FONT_PAIRS = {
  system: {
    display: "system-ui, sans-serif",
    text: 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif',
  },
  grotesque: {
    display: '"Bricolage Grotesque Variable", "Schibsted Grotesk Variable", system-ui, sans-serif',
    text: '"Schibsted Grotesk Variable", system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif',
  },
  serif: {
    display: '"Brygada 1918 Variable", Georgia, "Times New Roman", serif',
    text: '"Schibsted Grotesk Variable", system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif',
  },
  reading: {
    display: '"Bricolage Grotesque Variable", "Schibsted Grotesk Variable", system-ui, sans-serif',
    text: '"Brygada 1918 Variable", Georgia, "Times New Roman", serif',
  },
} as const;
export type FontPair = keyof typeof FONT_PAIRS;
export const FONT_PAIR_KEYS = Object.keys(FONT_PAIRS) as [FontPair, ...FontPair[]];

/**
 * The pair of fonts each of the app's looks has, before a conference chooses one: what a
 * conference that chose no fonts wears. For drawing a sample of such a look in its own fonts,
 * its heading in the one and its text in the other. Held to the style sheet by a test.
 */
export const LOOK_BASE_FONTS = {
  plain: "system",
  elo2027: "grotesque",
} as const satisfies Record<LookBase, FontPair>;

/** A colour as the look keeps one: "#" and six hexadecimal digits. */
export const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;

/** The relative luminance of a colour (WCAG 2.1), from 0 for black to 1 for white. */
export function luminance(hex: string): number {
  const channel = (at: number) => {
    const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** The contrast of two colours (WCAG 2.1): from 1 (the same) to 21 (black on white). */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** A ratio as it is said to a person: one decimal, never rounded up over the line. */
export const shownRatio = (ratio: number): number => Math.floor(ratio * 10) / 10;

/** What WCAG 2.1 AA asks of text against what it sits on. */
export const TEXT_CONTRAST = 4.5;

/**
 * The colour of the words on a button of the accent: white, or the look's dark ink, whichever
 * is read better on it. Chosen for the chairs, so that they choose one colour and not two.
 */
export function accentTextFor(accent: string, ink: string): string {
  return contrastRatio("#ffffff", accent) >= contrastRatio(ink, accent) ? "#ffffff" : ink;
}

/** A pair of colours that fails, in one theme: which, what it measures, and what it needs. */
export type LookProblem = {
  theme: LookTheme;
  /**
   * `background`, `surface`, `sunken`: links and numbers in the accent, on that ground.
   * `button`: a button's words on the accent.
   */
  pair: "background" | "surface" | "sunken" | "button";
  ratio: number;
  needed: number;
};

/**
 * Where an accent would make text or a control fail WCAG 2.1 AA against what it sits on, in
 * the look it is laid over: every such pair, with its contrast. None where the look has no
 * accent of its own.
 */
export function lookProblems(
  look: { accent?: { light: string; dark: string } },
  base: LookBase,
): LookProblem[] {
  if (!look.accent) return [];
  const problems: LookProblem[] = [];
  for (const theme of LOOK_THEMES) {
    const accent = look.accent[theme];
    const ground = LOOK_GROUNDS[base][theme];
    const pairs: [LookProblem["pair"], string, string][] = [
      ["background", accent, ground.bg],
      ["surface", accent, ground.surface],
      ["sunken", accent, ground.sunken],
      ["button", accentTextFor(accent, ground.ink), accent],
    ];
    for (const [pair, a, b] of pairs) {
      const ratio = contrastRatio(a, b);
      if (ratio < TEXT_CONTRAST) {
        problems.push({ theme, pair, ratio: shownRatio(ratio), needed: TEXT_CONTRAST });
      }
    }
  }
  return problems;
}
