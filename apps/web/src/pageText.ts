import type { PageBlock, PageRun } from "@elochair/schema";
import { type PageLinkProblem, pageLinkProblem } from "@elochair/schema/pure";

/*
 * How a chair types the text of a section (spec 06, §1.2 and step 2): plain words in a box,
 * with a few marks that the buttons over the box put in for them.
 *
 *   **bold**   *italic*   [words](https://example.org)
 *   a line that begins "- " is an item of a list; "1. " an item of a numbered list
 *   an empty line begins a new paragraph
 *
 * This is how the text is TYPED, never how it is kept: what is stored and sent is the page's
 * own data (runs of words, each plain, bold, italic or a link), which these functions read
 * the box into and write it back from. Nothing here is HTML, and nothing typed in a box can
 * become any: a "<" is a character.
 *
 * A mark that is not closed is the character it is ("5 * 3" has no italics in it). A
 * backslash before a character makes it that character ("\*").
 */

/**
 * What is wrong with a link someone typed, and the address they typed. `brackets`: the
 * address has a ")" that closes nothing, so it could not be read whole; inside an address a
 * ")" is written %29.
 */
export type TextProblem = { address: string; problem: PageLinkProblem | "brackets" };

const sameKind = (a: PageRun, b: PageRun) =>
  a.bold === b.bold && a.italic === b.italic && a.href === b.href;

/** Runs with no empty one among them, and neighbours of one kind as one run. */
export function tidyRuns(runs: readonly PageRun[]): PageRun[] {
  const tidy: PageRun[] = [];
  for (const run of runs) {
    if (run.text === "") continue;
    const last = tidy.at(-1);
    if (last && sameKind(last, run))
      tidy[tidy.length - 1] = { ...last, text: last.text + run.text };
    else tidy.push({ ...run });
  }
  return tidy;
}

/** A run of the kind the marks around it say. Keys are left out, never set to false. */
function runOf(text: string, bold: boolean, italic: boolean, href?: string): PageRun {
  return {
    text,
    ...(bold ? { bold: true as const } : {}),
    ...(italic ? { italic: true as const } : {}),
    ...(href ? { href } : {}),
  };
}

/** Where `mark` stands next in `src` from `from`, not counting one behind a backslash. */
function next(src: string, mark: string, from: number): number {
  for (let i = from; i < src.length; i++) {
    if (src[i] === "\\") i += 1;
    else if (src.startsWith(mark, i)) return i;
  }
  return -1;
}

/**
 * Where the address of a link ends: at the ")" that closes the "(" before it. An address may
 * have brackets of its own ("…/Electronic_literature_(genre)"), which close in pairs.
 */
function addressEnd(src: string, from: number): number {
  let depth = 0;
  for (let i = from; i < src.length; i++) {
    if (src[i] === "(") depth += 1;
    else if (src[i] === ")") {
      if (depth === 0) return i;
      depth -= 1;
    }
  }
  return -1;
}

/** Where the words right after a link stop being what an address could go on as. */
const AFTER_ADDRESS = /[\s[\]*\\]/;

/**
 * Where a ")" that closes nothing stands in what follows a link, from `from` up to the next
 * space or mark: -1 where there is none. Brackets that close right after a link are the
 * sentence's own ("(see [the page](https://example.org))"), and are skipped first.
 */
function strayBracket(src: string, from: number): number {
  let i = from;
  while (src[i] === ")") i += 1;
  let depth = 0;
  let last = -1;
  for (; i < src.length && !AFTER_ADDRESS.test(src[i] as string); i++) {
    if (src[i] === "(") depth += 1;
    else if (src[i] === ")") {
      if (depth === 0) last = i;
      else depth -= 1;
    }
  }
  return last;
}

/**
 * Whether the address that ended just before `from` was cut short: what follows it has a ")"
 * that closes nothing, as in `(https://example.org/a)b)`, where the first ")" was taken for
 * the link's end. Returns where the address as typed really ends, or -1 where it was read
 * whole.
 */
function cutShort(src: string, from: number): number {
  const stray = strayBracket(src, from);
  return stray === -1 ? -1 : stray + 1;
}

/**
 * What a number of stars in a row turn on or off: one the italics, two the bold, three both.
 * Words can be both, so marks nest: `*italic **bold** italic*` has bold words inside the
 * italics. Four stars are two and five are one: that is what the writer's own stars come to
 * where one run of words ends and the next begins (it closes what is open, then opens what
 * comes next: the italics of `*a*` closed and bold italics opened is `*a****b***`, and the
 * italics never stopped).
 */
const TURNS = [0, 1, 2, 3, 2, 1] as const;

/**
 * What some stars in a row do to the kind of the words after them. Stars that would open
 * something and have no star after them to close it are the characters they are.
 */
function stars(
  n: number,
  bold: boolean,
  italic: boolean,
  closable: boolean,
): { bold: boolean; italic: boolean; literal: number } {
  const turned = TURNS[n % TURNS.length] ?? 0;
  const open = (bold ? 2 : 0) | (italic ? 1 : 0);
  // What is open and named is closed; what is not open and named is opened, if it can be
  // closed again. (As a number, what is opened is also how many stars open it.)
  const opened = turned & ~open;
  const now = (open & ~turned) | (closable ? opened : 0);
  return { bold: (now & 2) !== 0, italic: (now & 1) !== 0, literal: closable ? 0 : opened };
}

/** One line of typed text as runs. `within` is the kind of the words around it. */
function readRuns(
  src: string,
  problems: TextProblem[],
  within: { bold: boolean; italic: boolean; href?: string } = { bold: false, italic: false },
): PageRun[] {
  const runs: PageRun[] = [];
  let { bold, italic } = within;
  let words = "";
  const flush = () => {
    if (words) runs.push(runOf(words, bold, italic, within.href));
    words = "";
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i] as string;
    if (ch === "\\" && i + 1 < src.length) {
      words += src[i + 1];
      i += 1;
    } else if (ch === "*") {
      let n = 1;
      while (src[i + n] === "*") n += 1;
      const then = stars(n, bold, italic, next(src, "*", i + n) !== -1);
      flush();
      bold = then.bold;
      italic = then.italic;
      words += "*".repeat(then.literal);
      i += n - 1;
    } else if (ch === "[" && !within.href) {
      const close = next(src, "](", i + 1);
      const end = close === -1 ? -1 : addressEnd(src, close + 2);
      if (end === -1) {
        words += ch;
        continue;
      }
      // An address that was not read whole is no link at all: its reader would be sent to
      // another address than the one that was typed.
      const cut = cutShort(src, end + 1);
      if (cut !== -1) {
        flush();
        problems.push({ address: src.slice(close + 2, cut).trim(), problem: "brackets" });
        runs.push(...readRuns(src.slice(i + 1, close), problems, { bold, italic }));
        i = cut - 1;
        continue;
      }
      const address = src.slice(close + 2, end).trim();
      const problem = pageLinkProblem(address);
      flush();
      // A link that cannot be one leaves its words, and says so.
      if (problem) problems.push({ address, problem });
      runs.push(
        ...readRuns(src.slice(i + 1, close), problems, {
          bold,
          italic,
          href: problem ? undefined : address,
        }),
      );
      i = end;
    } else {
      words += ch;
    }
  }
  flush();
  return tidyRuns(runs);
}

const BULLET = /^-\s+/;
const NUMBER = /^\d{1,3}\.\s+/;

/**
 * What a box holds, as the paragraphs and lists of a body, and what is wrong with any link in
 * it. Nothing typed is an empty body: no blocks.
 */
export function readBody(typed: string): { blocks: PageBlock[]; problems: TextProblem[] } {
  const problems: TextProblem[] = [];
  const blocks: PageBlock[] = [];
  const lines = typed.replace(/\r\n?/g, "\n").split("\n");
  let paragraph: string[] = [];
  let list: { type: "ul" | "ol"; items: PageRun[][] } | null = null;
  const endParagraph = () => {
    const runs = readRuns(paragraph.join(" "), problems);
    if (runs.length > 0) blocks.push({ type: "p", runs });
    paragraph = [];
  };
  const endList = () => {
    if (list && list.items.length > 0) blocks.push(list);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    const kind = BULLET.test(line) ? "ul" : NUMBER.test(line) ? "ol" : null;
    if (line === "") {
      endParagraph();
      endList();
    } else if (kind) {
      endParagraph();
      if (list && list.type !== kind) endList();
      list ??= { type: kind, items: [] };
      const item = readRuns(line.replace(kind === "ul" ? BULLET : NUMBER, ""), problems);
      if (item.length > 0) list.items.push(item);
    } else {
      endList();
      paragraph.push(line);
    }
  }
  endParagraph();
  endList();
  return { blocks, problems };
}

/** What a box holds, as the items of a list: one item to a line. */
export function readItems(typed: string): { items: PageRun[][]; problems: TextProblem[] } {
  const problems: TextProblem[] = [];
  const items = typed
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => readRuns(line.trim().replace(BULLET, ""), problems))
    .filter((item) => item.length > 0);
  return { items, problems };
}

/** Words as they are typed so that they are read back as these words and nothing else. */
const typedWords = (text: string) => text.replace(/[\\*[\]]/g, (ch) => `\\${ch}`);

/**
 * An address as it is typed inside a link's brackets. One whose own brackets do not come in
 * pairs would end the link too early when it is read back: its brackets are written %28 and
 * %29, which is the same address.
 */
function typedAddress(href: string): string {
  let depth = 0;
  for (const ch of href) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    if (depth < 0) break;
  }
  return depth === 0 ? href : href.replace(/\(/g, "%28").replace(/\)/g, "%29");
}

/** Runs as they are typed. */
export function writeRuns(runs: readonly PageRun[]): string {
  const tidy = tidyRuns(runs);
  return tidy
    .map((run, at) => {
      let words = typedWords(run.text);
      // Plain words right after a link, with a ")" that closes nothing: typed so that they
      // are not read back as the rest of the link's address.
      if (!run.href && !run.bold && !run.italic && tidy[at - 1]?.href) {
        const stray = strayBracket(words, 0);
        if (stray !== -1) words = `${words.slice(0, stray)}\\${words.slice(stray)}`;
      }
      if (run.italic) words = `*${words}*`;
      if (run.bold) words = `**${words}**`;
      return run.href ? `[${words}](${typedAddress(run.href)})` : words;
    })
    .join("");
}

/** A line that would be read as an item of a list, typed so that it is read as a line. */
const typedLine = (line: string) =>
  BULLET.test(line) ? `\\${line}` : NUMBER.test(line) ? line.replace(".", "\\.") : line;

/** A body as it is typed: paragraphs an empty line apart, a list's items a line each. */
export function writeBody(blocks: readonly PageBlock[]): string {
  return blocks
    .map((block) =>
      block.type === "p"
        ? typedLine(writeRuns(block.runs))
        : block.items
            .map((item, i) => `${block.type === "ul" ? "-" : `${i + 1}.`} ${writeRuns(item)}`)
            .join("\n"),
    )
    .join("\n\n");
}

/** A list's items as they are typed: one to a line. */
export const writeItems = (items: readonly (readonly PageRun[])[]): string =>
  items.map((item) => writeRuns(item)).join("\n");

/**
 * The marks a button puts around what is selected in a box, and where the selection is
 * afterwards: for "Bold", "Italic" and "Link". With nothing selected the marks are put in
 * with a word between them to type over.
 */
export function wrapSelection(
  text: string,
  start: number,
  end: number,
  mark: "bold" | "italic" | "link",
  placeholder: string,
): { text: string; start: number; end: number } {
  const chosen = text.slice(start, end) || placeholder;
  const [before, after] =
    mark === "bold" ? ["**", "**"] : mark === "italic" ? ["*", "*"] : ["[", "](https://)"];
  const next = `${text.slice(0, start)}${before}${chosen}${after}${text.slice(end)}`;
  // After "Link", the address is what is typed next: the selection is put inside its brackets.
  if (mark === "link") {
    const at = start + before.length + chosen.length + "](https://".length;
    return { text: next, start: at, end: at };
  }
  return { text: next, start: start + before.length, end: start + before.length + chosen.length };
}
