import type { ConferenceConfig } from "./config";
import { entryLinkProblem } from "./entry";
import { FILES } from "./files";
import { LIMITS } from "./limits";
import type {
  ConferencePage,
  ConferencePageInput,
  PageBlock,
  PageButton,
  PageRun,
  PageSection,
  PageSectionKind,
} from "./page";
import { localizeWithLang } from "./text";

/*
 * A conference's own page (spec 06): what a page is made of, every number it is held to, and
 * the questions the page, the editor and the server all ask of one. Zod-free, so that the
 * browser asks the same questions the server does. The shapes themselves are in page.ts.
 */

/** The kinds of section a page is made of, in the order the editor offers them. */
export const PAGE_SECTION_KINDS = [
  "hero",
  "text",
  "list",
  "picture",
  "logos",
  "cards",
  "people",
  "button",
  "formats",
  "dates",
  "contact",
] as const;

/**
 * The kinds that are filled from the conference's settings, so that the call can never
 * disagree with the form. A page has each of them once at most.
 */
export const SETTINGS_SECTION_KINDS: readonly PageSectionKind[] = [
  "hero",
  "formats",
  "dates",
  "contact",
];

export const PAGE = {
  /** The most sections one page has. */
  maxSections: 60,
  /**
   * The most a page may be as JSON, in kilobytes: draft or published. Under the 256 KB the
   * server reads of a request that saves one (app.ts).
   */
  maxKilobytes: 200,
  /** A heading, a label, a caption, a line of a card, a person's role: characters. */
  line: 300,
  /** A name (an organisation's under its logo, a person's). */
  name: 120,
  /** An amount on a card's line ("US$ 300"). */
  amount: 40,
  /** What a person's link is called ("Google Scholar"). */
  linkLabel: 40,
  /** Characters in one run of text (a paragraph is one run, or a few). */
  run: 6000,
  /** Runs in one paragraph or one item of a list. */
  runs: 200,
  /** Paragraphs and lists in one body of text. */
  blocks: 80,
  /** Items in one list. */
  items: 100,
  /** Buttons at the top of the page. */
  buttons: 3,
  logos: 12,
  cards: 6,
  cardLines: 12,
  people: 60,
  personLinks: 4,
  /** Dates the chairs add to the four deadlines of the settings. */
  extraDates: 20,
  /** The sentence for search engines and shared links. */
  description: 300,
  /** Pictures one conference's page may hold at once, placed or not. */
  maxImages: 80,
  /** The largest picture taken for a page, in megabytes: the app's own ceiling. */
  maxMegabytes: FILES.maxMegabytes,
  /**
   * Hours a picture that no page uses is kept: the time between adding a picture and saving
   * the section it was added for. After it, the next save lets the picture go.
   */
  unplacedHours: 24,
  /** Seconds a browser may keep a public picture before it asks again. */
  publicCacheSeconds: 3600,
} as const;

/**
 * A section's anchor: the part of the address after "#" that leads to it ("#dates"). Chairs
 * see and set it. Lower-case letters, digits and hyphens, starting with a letter.
 */
export const PAGE_ANCHOR = /^[a-z][a-z0-9-]{0,39}$/;

/** Ids the app's own screens use on a conference's page: no section takes one of them. */
export const RESERVED_ANCHORS: readonly string[] = [
  "main",
  "root",
  "formats",
  "deadlines",
  "footer-slot",
  "format-select",
];

/** Why an anchor cannot be a section's, or null where it can. */
export function anchorProblem(anchor: string): "form" | "reserved" | null {
  if (!PAGE_ANCHOR.test(anchor)) return "form";
  // "#format-<key>" chooses a format in the formats section (formatsView.tsx).
  if (RESERVED_ANCHORS.includes(anchor) || anchor.startsWith("format-")) return "reserved";
  return null;
}

/** An address to write to: "mailto:" and one plain address, nothing after it. */
const MAILTO = /^mailto:[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}$/;

/**
 * Why a link is refused on a page, or null where it can be one. A link is one whole https
 * address (the rule for a person's link on a proposal, entryLinkProblem), or "mailto:" and an
 * address. Nothing else: no other scheme, no address inside the app written as another site's,
 * no script.
 */
export type PageLinkProblem = "too_long" | "not_allowed" | "credentials" | "host";
export function pageLinkProblem(link: string): PageLinkProblem | null {
  if (link.length > LIMITS.link) return "too_long";
  if (link.toLowerCase().startsWith("mailto:")) return MAILTO.test(link) ? null : "not_allowed";
  const problem = entryLinkProblem(link);
  return problem === "not_https" ? "not_allowed" : problem;
}

/** Whether a link leaves the site by https (it is then opened with no referrer or opener). */
export const isOutsideLink = (link: string): boolean => link.toLowerCase().startsWith("https://");

/** The buttons a page holds, each with where it is: the hero's, and the button sections'. */
export function pageButtons(page: Pick<ConferencePage, "sections">): {
  path: (string | number)[];
  button: PageButton;
}[] {
  return page.sections.flatMap((section, i) =>
    section.kind === "hero"
      ? section.buttons.map((button, j) => ({ path: ["sections", i, "buttons", j], button }))
      : section.kind === "button"
        ? [{ path: ["sections", i, "button"], button: section.button }]
        : [],
  );
}

/**
 * The ids of the pictures a page uses, each once, in the order they appear: its sections'
 * and the one it names for link previews.
 */
export function pageImageIds(page: Pick<ConferencePage, "sections" | "preview">): string[] {
  const ids: string[] = [];
  for (const section of page.sections) {
    if (section.kind === "picture") ids.push(section.image.id);
    if (section.kind === "logos") for (const logo of section.items) ids.push(logo.image);
    if (section.kind === "people") {
      for (const person of section.people) if (person.image) ids.push(person.image);
    }
  }
  if (page.preview) ids.push(page.preview);
  return [...new Set(ids)];
}

type Texts = Record<string, unknown>;

/**
 * Every text of a page that is written once per language, with where it is: a heading, a
 * body, a label, a caption. What is the same in every language (a name, an amount, a link) is
 * not among them.
 */
export function pageTexts(page: ConferencePage): { path: (string | number)[]; text: Texts }[] {
  const found: { path: (string | number)[]; text: Texts }[] = [];
  const add = (path: (string | number)[], text: Texts | undefined) => {
    if (text) found.push({ path, text });
  };
  add(["description"], page.description);
  page.sections.forEach((section: PageSection, i) => {
    const at = (...rest: (string | number)[]) => ["sections", i, ...rest];
    if ("heading" in section) add(at("heading"), section.heading);
    add(at("menu"), section.menu);
    switch (section.kind) {
      case "hero":
        add(at("note"), section.note);
        section.buttons.forEach((b, j) => {
          add(at("buttons", j, "label"), b.label);
        });
        break;
      case "text":
        add(at("label"), section.label);
        add(at("body"), section.body);
        break;
      case "list":
        section.items.forEach((item, j) => {
          add(at("items", j), item);
        });
        break;
      case "picture":
        add(at("image", "alt"), section.image.alt);
        add(at("caption"), section.caption);
        add(at("body"), section.body);
        break;
      case "cards":
        section.cards.forEach((card, j) => {
          add(at("cards", j, "label"), card.label);
          add(at("cards", j, "title"), card.title);
          card.lines.forEach((line, n) => {
            add(at("cards", j, "lines", n, "text"), line.text);
          });
        });
        break;
      case "people":
        section.people.forEach((person, j) => {
          add(at("people", j, "role"), person.role);
        });
        break;
      case "button":
        add(at("button", "label"), section.button.label);
        break;
      case "dates":
        section.extra.forEach((date, j) => {
          add(at("extra", j, "shown"), date.shown);
          add(at("extra", j, "label"), date.label);
        });
        break;
      case "logos":
      case "formats":
      case "contact":
        break;
    }
  });
  return found;
}

/** The words of some runs, without their formatting. */
export const runsText = (runs: readonly PageRun[]): string => runs.map((r) => r.text).join("");

/** The words of a body's first paragraph, or nothing where it has none. */
export function firstParagraph(blocks: readonly PageBlock[] | undefined): string {
  const first = blocks?.find((b) => b.type === "p");
  return first?.type === "p" ? runsText(first.runs) : "";
}

/** Text cut at a word to at most `max` characters, with an ellipsis where it was cut. */
export function cutAtWord(text: string, max: number): string {
  const one = text.replace(/\s+/g, " ").trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max / 2 ? cut.slice(0, at) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

/**
 * Whether a conference has a page of its own to show: a published page with at least one
 * section. One without shows what it always showed (spec 02, §1.10).
 */
export const hasOwnPage = (page: Pick<ConferencePage, "sections"> | null | undefined): boolean =>
  Boolean(page && page.sections.length > 0);

/**
 * What a page still needs before it can be published (spec 06, §1.5). The chairs own the page
 * and are trusted with what it says; two things it must have all the same, because the page
 * takes the place of what the conference showed before:
 * - `hero`: its top, as its first section. It carries the page's one heading and its title.
 * - `start`: a way to start a proposal: the formats, or a button that starts one.
 * A page with nothing on it needs neither: publishing it is how a conference goes back to
 * being shown as it was.
 */
export type PublishProblem = "hero" | "start";
export function publishProblems(page: Pick<ConferencePage, "sections">): PublishProblem[] {
  if (page.sections.length === 0) return [];
  const problems: PublishProblem[] = [];
  if (page.sections[0]?.kind !== "hero") problems.push("hero");
  const starts =
    page.sections.some((section) => section.kind === "formats") ||
    pageButtons(page).some(({ button }) => button.to === "start" || button.to === "format");
  if (!starts) problems.push("start");
  return problems;
}

/**
 * What a page that is about to be published does not show, of what the settings would fill
 * in: the deadlines (`dates`) and whom to write to (`contact`). Both are the chairs' to leave
 * out. It is said to them before they publish, and never refused.
 */
export type PublishNote = "dates" | "contact";
export function publishNotes(page: Pick<ConferencePage, "sections">): PublishNote[] {
  if (page.sections.length === 0) return [];
  return (["dates", "contact"] as const).filter(
    (kind) => !page.sections.some((section) => section.kind === kind),
  );
}

/**
 * What a shared link and a search engine are told of a conference's page, in one language:
 * its title and one sentence. The sentence is the chairs' own (`description`), else the first
 * paragraph of the page's first text, else what the settings say the call welcomes
 * (`invitation`), else the conference's theme. Plain text: whoever writes it into a document
 * escapes it.
 */
export function pageShare(
  config: Pick<ConferenceConfig, "title" | "theme" | "invitation" | "defaultLanguage">,
  page: ConferencePage | null | undefined,
  lang: string,
): { title: string; description: string } {
  const fb = config.defaultLanguage;
  const say = (text: Record<string, string> | undefined) =>
    text ? localizeWithLang(text, lang, fb).text : "";
  const title = say(config.title);
  const theme = say(config.theme);
  const body = page?.sections.find((s) => s.kind === "text");
  const fromBody =
    body?.kind === "text"
      ? firstParagraph(body.body[lang] ?? body.body[fb] ?? Object.values(body.body)[0])
      : "";
  const description =
    say(page?.description) || fromBody || say(config.invitation) || theme || title;
  return {
    title: theme && theme !== title ? `${title}: ${theme}` : title,
    description: cutAtWord(description, PAGE.description),
  };
}

/**
 * The one conference a site is about, by its slug: where exactly one conference is open to the
 * public (not a draft) and not archived, that one. With none, or with two or more, there is no
 * such conference and the front page is the list it always was. Decided from what everyone
 * may see, so that a chair is shown the front page a visitor is shown.
 *
 * A practice conference (spec 07; `practiceOf` names what it was copied from) is not one of
 * them, whatever its phase: a site with one real conference and its practice copy is about
 * the real one.
 */
export function singleConference(
  conferences: readonly { slug: string; phase: string; practiceOf?: string | null }[],
): string | null {
  const live = conferences.filter(
    (k) => k.phase !== "draft" && k.phase !== "archived" && !k.practiceOf,
  );
  return live.length === 1 ? (live[0]?.slug ?? null) : null;
}

/**
 * A page the repository holds for a conference, to be loaded into it (the `load-page` command;
 * spec 06, §1.9). Its pictures are files of the repository, named in the page by made-up ids:
 * whatever loads the page stores each picture as any picture is stored, and puts the stored
 * picture's id in place of the made-up one.
 */
export type PageSeed = {
  page: ConferencePageInput;
  pictures: { id: string; file: string; description: string }[];
};
