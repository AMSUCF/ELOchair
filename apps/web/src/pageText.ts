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

/** What is wrong with a link someone typed, and the address they typed. */
export type TextProblem = { address: string; problem: PageLinkProblem };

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

/**
 * What some stars in a row do to the kind of the words after them. The writer closes what is
 * open (the italics, then the bold) before it opens what comes next, so the stars are read
 * the same way: as many as close what is open, and the rest open anew (one for italics, two
 * for bold, three for both). Stars that would open something and have no star after them to
 * close it are the characters they are.
 */
function stars(
  n: number,
  bold: boolean,
  italic: boolean,
  closable: boolean,
): { bold: boolean; italic: boolean; literal: number } {
  const open = (bold ? 2 : 0) + (italic ? 1 : 0);
  const opened = (count: number, from: { bold: boolean; italic: boolean }) => {
    if (count === 0) return { ...from, literal: 0 };
    if (!closable) return { ...from, literal: count };
    if (count === 1) return { bold: from.bold, italic: true, literal: 0 };
    if (count === 2) return { bold: true, italic: from.italic, literal: 0 };
    return { bold: true, italic: true, literal: count - 3 };
  };
  if (n >= open) return opened(n - open, { bold: false, italic: false });
  // Fewer than would close everything: one closes or opens the italics, two close the bold.
  if (n === 1) return italic ? { bold, italic: false, literal: 0 } : opened(1, { bold, italic });
  return { bold: false, italic, literal: 0 };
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

/** Runs as they are typed. */
export function writeRuns(runs: readonly PageRun[]): string {
  return tidyRuns(runs)
    .map((run) => {
      let words = typedWords(run.text);
      if (run.italic) words = `*${words}*`;
      if (run.bold) words = `**${words}**`;
      return run.href ? `[${words}](${run.href})` : words;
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
