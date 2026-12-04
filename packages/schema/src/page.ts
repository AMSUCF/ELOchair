import { z } from "zod";
import { type ConferenceConfig, IsoDate, Key } from "./config";
import { Id } from "./domain";
import { LanguageCode } from "./i18n";
import { OneLine } from "./inputs";
import { hasStrayInvisible } from "./invisible";
import {
  anchorProblem,
  PAGE,
  type PAGE_SECTION_KINDS,
  pageButtons,
  pageImageIds,
  pageLinkProblem,
  pageTexts,
} from "./pageParts";
import { textLanguagesFor } from "./settings";

/*
 * A conference's own page (spec 06): an ordered list of sections that its chairs own.
 *
 * Everything on it is data. A text is runs of words, each plain, bold, italic or a link:
 * never HTML, never a style, never an address of a picture. The page's own components draw
 * it, so nothing a chair types can run as code, load from another site or change what the
 * app's own screens say. A link is one https address or "mailto:" and an address
 * (pageLinkProblem). A picture is the id of one the conference added through the app's own
 * pipeline (spec 06, §1.4): there is no way to name a picture anywhere else.
 *
 * A text is written once per language, like every text of a configuration; the conference's
 * main language is required (pageProblems), and a reader is shown their own language's text or
 * else the main language's.
 */

/** Words as a person typed them: no control characters, nothing invisible, no half characters. */
const Words = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((s) => !/[\p{Cc}\p{Zl}\p{Zp}\p{Cs}]/u.test(s), "text without control characters")
    .refine((s) => !hasStrayInvisible(s), "text without invisible formatting characters");

/** One line per language: a heading, a label, a caption. */
export const PageLine = z
  .record(LanguageCode, OneLine(PAGE.line))
  .refine((text) => Object.keys(text).length > 0, "a text in at least one language");
export type PageLine = z.infer<typeof PageLine>;

/** A link on a page: one https address, or "mailto:" and an address. */
export const PageLink = z
  .string()
  .refine(
    (link) => pageLinkProblem(link) === null,
    "an https:// address or mailto: and an address",
  );
/** A link that leaves the site: one https address. */
const OutsideLink = z
  .string()
  .refine(
    (link) => link.toLowerCase().startsWith("https://") && pageLinkProblem(link) === null,
    "an https:// address",
  );

/** Some words, all of one kind: plain, bold, italic, both, and a link or not. */
export const PageRun = z
  .object({
    text: Words(PAGE.run),
    bold: z.literal(true).optional(),
    italic: z.literal(true).optional(),
    href: PageLink.optional(),
  })
  .strict();
export type PageRun = z.infer<typeof PageRun>;

/** A character that shows: not a space of any kind, and not one that is never drawn. */
const SHOWS = /(?!\p{Default_Ignorable_Code_Point})\S/u;

/**
 * The runs of one paragraph or one item of a list. Together they say something: runs of
 * spaces alone are no text (a body in the main language could otherwise be there and be
 * blank). A run of spaces between two runs of words is part of the text, and stays.
 */
const Runs = z
  .array(PageRun)
  .min(1)
  .max(PAGE.runs)
  .refine((runs) => SHOWS.test(runs.map((run) => run.text).join("")), "text that shows");

/** A paragraph, or a list with bullets or numbers. */
export const PageBlock = z.discriminatedUnion("type", [
  z.object({ type: z.literal("p"), runs: Runs }).strict(),
  z
    .object({
      type: z.enum(["ul", "ol"]),
      items: z.array(Runs).min(1).max(PAGE.items),
    })
    .strict(),
]);
export type PageBlock = z.infer<typeof PageBlock>;

/** A body of text per language: paragraphs and lists. */
export const PageBody = z
  .record(LanguageCode, z.array(PageBlock).min(1).max(PAGE.blocks))
  .refine((text) => Object.keys(text).length > 0, "a text in at least one language");
export type PageBody = z.infer<typeof PageBody>;

/** One item of a list per language: a line with bold, italics and links. */
const PageItem = z
  .record(LanguageCode, Runs)
  .refine((text) => Object.keys(text).length > 0, "a text in at least one language");

/** A section's anchor ("#dates"): see PAGE_ANCHOR. */
export const PageAnchor = z.string().refine((anchor) => anchorProblem(anchor) !== "form", {
  message: "lowercase letters, digits and hyphens, starting with a letter, at most 40",
});

/**
 * A button and where it leads:
 * - `start`: to the start of a proposal, while the call is open; a plain line otherwise;
 * - `format`: to the start form of one format, in the same way;
 * - `section`: to another section of this page, by its anchor;
 * - `link`: to an https address outside.
 * The first two have the app's own words where the chairs wrote none.
 */
export const PageButton = z.discriminatedUnion("to", [
  z.object({ to: z.literal("start"), label: PageLine.optional() }).strict(),
  z.object({ to: z.literal("format"), format: Key, label: PageLine.optional() }).strict(),
  z.object({ to: z.literal("section"), section: PageAnchor, label: PageLine }).strict(),
  z.object({ to: z.literal("link"), href: OutsideLink, label: PageLine }).strict(),
]);
export type PageButton = z.infer<typeof PageButton>;

/** A picture the conference added, and what it shows: its text alternative, per language. */
export const PagePicture = z.object({ id: Id, alt: PageLine }).strict();
export type PagePicture = z.infer<typeof PagePicture>;

/** What every section has: where it is on the page, and its name in the page's menu if any. */
const base = {
  /** The part of the address that leads here ("#dates"), which the chairs see and set. */
  anchor: PageAnchor,
  /** The section's name in the page's menu. A section without one is not in the menu. */
  menu: PageLine.optional(),
};
/** What a section with a heading of its own has. */
const headed = {
  ...base,
  heading: PageLine.optional(),
  /** A part of the section above it: a smaller heading, and no number. */
  part: z.literal(true).optional(),
};

/**
 * The top of the page. The conference's title, theme, dates, place and the countdown to its
 * deadline come from its settings, never typed here; the buttons are the page's own.
 */
const Hero = z
  .object({
    kind: z.literal("hero"),
    ...base,
    /** One line under the dates ("Aug 3 · Lit(e)Lat network encounter"). */
    note: PageLine.optional(),
    buttons: z.array(PageButton).max(PAGE.buttons).default([]),
  })
  .strict();

const Text = z
  .object({
    kind: z.literal("text"),
    ...headed,
    /** A small label over the text ("The theme"). */
    label: PageLine.optional(),
    body: PageBody,
  })
  .strict();

const List = z
  .object({
    kind: z.literal("list"),
    ...headed,
    numbered: z.literal(true).optional(),
    /** Shown folded, under its heading, until the reader opens it. It needs a heading. */
    folded: z.literal(true).optional(),
    items: z.array(PageItem).min(1).max(PAGE.items),
  })
  .strict();

const Picture = z
  .object({
    kind: z.literal("picture"),
    ...headed,
    image: PagePicture,
    caption: PageLine.optional(),
    body: PageBody.optional(),
  })
  .strict();

const Logos = z
  .object({
    kind: z.literal("logos"),
    ...headed,
    items: z
      .array(
        z
          .object({
            image: Id,
            /** Whose logo it is: shown under it, and its text alternative. */
            name: OneLine(PAGE.name),
            href: OutsideLink.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(PAGE.logos),
  })
  .strict();

const Cards = z
  .object({
    kind: z.literal("cards"),
    ...headed,
    cards: z
      .array(
        z
          .object({
            /** A small label over the title ("Barranquilla"). */
            label: PageLine.optional(),
            title: PageLine,
            lines: z
              .array(
                z
                  .object({
                    text: PageLine,
                    /** An amount at the end of the line ("US$ 300"): the same in every language. */
                    amount: OneLine(PAGE.amount).optional(),
                  })
                  .strict(),
              )
              .max(PAGE.cardLines)
              .default([]),
          })
          .strict(),
      )
      .min(1)
      .max(PAGE.cards),
  })
  .strict();

const People = z
  .object({
    kind: z.literal("people"),
    ...headed,
    people: z
      .array(
        z
          .object({
            name: OneLine(PAGE.name),
            /** A role or an affiliation. */
            role: PageLine.optional(),
            links: z
              .array(z.object({ label: OneLine(PAGE.linkLabel), href: OutsideLink }).strict())
              .max(PAGE.personLinks)
              .default([]),
            /** A picture of the person. Their name stands beside it, and says who it shows. */
            image: Id.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(PAGE.people),
  })
  .strict();

const Button = z.object({ kind: z.literal("button"), ...base, button: PageButton }).strict();

/**
 * The call's formats, from the settings: each with its words, its people, its description, who
 * reviews it and "Start this proposal"; and above them, also from the settings, when proposals
 * are due and how often one person may present. The heading is the chairs' own, or the app's.
 */
const Formats = z
  .object({ kind: z.literal("formats"), ...base, heading: PageLine.optional() })
  .strict();

/** The four deadlines of the settings and the conference's days, with dates the chairs add. */
const Dates = z
  .object({
    kind: z.literal("dates"),
    ...base,
    heading: PageLine.optional(),
    extra: z
      .array(
        z
          .object({
            /** The day, which puts the date in its place among the others. */
            on: IsoDate,
            /** How the day reads where it is not a single day ("May 2027"). */
            shown: PageLine.optional(),
            label: PageLine,
          })
          .strict(),
      )
      .max(PAGE.extraDates)
      .default([]),
  })
  .strict();

/** The line that says whom to write to, from the settings. */
const Contact = z.object({ kind: z.literal("contact"), ...base }).strict();

export const PageSection = z.discriminatedUnion("kind", [
  Hero,
  Text,
  List,
  Picture,
  Logos,
  Cards,
  People,
  Button,
  Formats,
  Dates,
  Contact,
]);
export type PageSection = z.infer<typeof PageSection>;
export type PageSectionKind = (typeof PAGE_SECTION_KINDS)[number];

const ONCE: readonly PageSectionKind[] = ["hero", "formats", "dates", "contact"];

const PageShape = z
  .object({
    sections: z.array(PageSection).max(PAGE.maxSections),
    /** One sentence for search engines and shared links. */
    description: z
      .record(LanguageCode, OneLine(PAGE.description))
      .refine((text) => Object.keys(text).length > 0, "a text in at least one language")
      .optional(),
    /** The picture a shared link shows: one of the pictures the conference added. */
    preview: Id.optional(),
  })
  .strict();

/**
 * A page, checked in itself: anchors that lead to one place each and are none of the app's
 * own, the top of the page at the top, each section that is filled from the settings once, a
 * folded list under a heading, and buttons that lead to a section the page has.
 */
export const ConferencePage = PageShape.superRefine((page, ctx) => {
  const seen = new Set<string>();
  page.sections.forEach((section, i) => {
    if (anchorProblem(section.anchor) === "reserved") {
      ctx.addIssue({
        code: "custom",
        path: ["sections", i, "anchor"],
        message: "this anchor is one of the app's own",
      });
    }
    if (seen.has(section.anchor)) {
      ctx.addIssue({
        code: "custom",
        path: ["sections", i, "anchor"],
        message: "two sections have this anchor",
      });
    }
    seen.add(section.anchor);
    if (section.kind === "hero" && i > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["sections", i, "kind"],
        message: "the top of the page is its first section",
      });
    }
    if (section.kind === "list" && section.folded && !section.heading) {
      ctx.addIssue({
        code: "custom",
        path: ["sections", i, "heading"],
        message: "a folded list needs a heading to open it by",
      });
    }
  });
  for (const kind of ONCE) {
    const [, second] = page.sections.flatMap((s, i) => (s.kind === kind ? [i] : []));
    if (second !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["sections", second, "kind"],
        message: `a page has one "${kind}" section`,
      });
    }
  }
  for (const { path, button } of pageButtons(page)) {
    if (button.to === "section" && !seen.has(button.section)) {
      ctx.addIssue({
        code: "custom",
        path: [...path, "section"],
        message: "no section of the page has this anchor",
      });
    }
  }
});
export type ConferencePage = z.infer<typeof ConferencePage>;
export type ConferencePageInput = z.input<typeof ConferencePage>;

/** A page with nothing on it: what a conference's draft is before anyone wrote one. */
export const EMPTY_PAGE: ConferencePage = { sections: [] };

/**
 * What is wrong with a page for the conference it is for, beyond its own shape:
 * - `main_language`: a text without the conference's main language (every reader who has no
 *   text in their own language is shown that one);
 * - `language`: a text in a language the conference's texts are not written in
 *   (textLanguagesFor);
 * - `format`: a button to a format the call does not take here;
 * - `picture`: a picture the conference does not hold (asked only where `pictures` is given);
 * - `too_large`: more than PAGE.maxKilobytes as JSON.
 */
export type PageProblem = {
  path: string;
  code: "main_language" | "language" | "format" | "picture" | "too_large";
};
export function pageProblems(
  page: ConferencePage,
  config: Pick<ConferenceConfig, "defaultLanguage" | "languages" | "submissionTypes">,
  pictures?: ReadonlySet<string>,
): PageProblem[] {
  const problems: PageProblem[] = [];
  const offered = new Set(textLanguagesFor(config));
  for (const { path, text } of pageTexts(page)) {
    const at = path.join(".");
    if (!(config.defaultLanguage in text)) problems.push({ path: at, code: "main_language" });
    for (const lang of Object.keys(text)) {
      if (!offered.has(lang)) problems.push({ path: `${at}.${lang}`, code: "language" });
    }
  }
  const formats = new Set(config.submissionTypes.map((type) => type.key));
  for (const { path, button } of pageButtons(page)) {
    if (button.to === "format" && !formats.has(button.format)) {
      problems.push({ path: [...path, "format"].join("."), code: "format" });
    }
  }
  if (pictures) {
    for (const id of pageImageIds(page)) {
      if (!pictures.has(id)) problems.push({ path: `pictures.${id}`, code: "picture" });
    }
  }
  if (new TextEncoder().encode(JSON.stringify(page)).byteLength > PAGE.maxKilobytes * 1024) {
    problems.push({ path: "", code: "too_large" });
  }
  return problems;
}

/** What a chair sends to change the draft: the page, and the version it was written on. */
export const PageDraftInput = z.object({ version: z.int().min(0), page: ConferencePage }).strict();
export type PageDraftInput = z.infer<typeof PageDraftInput>;

/** What a chair sends to publish, to bring back the previous page or to start the draft again. */
export const PageVersionInput = z.object({ version: z.int().min(0) }).strict();
export type PageVersionInput = z.infer<typeof PageVersionInput>;
