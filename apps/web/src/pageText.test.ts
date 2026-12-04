import type { PageBlock, PageRun } from "@elochair/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  readBody,
  readItems,
  tidyRuns,
  wrapSelection,
  writeBody,
  writeItems,
  writeRuns,
} from "./pageText";

const p = (...runs: PageRun[]): PageBlock => ({ type: "p", runs });

describe("how a chair types a section's text", () => {
  it("reads paragraphs, bold, italics, links and lists out of plain typing", () => {
    const typed = [
      "The call is **open** until *the day* it [closes](https://example.org/dates).",
      "still the same paragraph",
      "",
      "- one",
      "- **two**",
      "",
      "1. first",
      "2. second",
    ].join("\n");
    expect(readBody(typed)).toEqual({
      problems: [],
      blocks: [
        p(
          { text: "The call is " },
          { text: "open", bold: true },
          { text: " until " },
          { text: "the day", italic: true },
          { text: " it " },
          { text: "closes", href: "https://example.org/dates" },
          { text: ". still the same paragraph" },
        ),
        { type: "ul", items: [[{ text: "one" }], [{ text: "two", bold: true }]] },
        { type: "ol", items: [[{ text: "first" }], [{ text: "second" }]] },
      ],
    });
  });

  it("takes what looks like markup for the characters it is, and a mark that is not closed for itself", () => {
    const typed = '<script>alert(1)</script> <b onclick="x">5 * 3 = 15</b> [not a link] a\\*b';
    expect(readBody(typed).blocks).toEqual([
      p({ text: '<script>alert(1)</script> <b onclick="x">5 * 3 = 15</b> [not a link] a*b' }),
    ]);
    expect(readBody("a ** b").blocks).toEqual([p({ text: "a ** b" })]);
    expect(readBody("[words](https://example.org/a_(b)) after").blocks).toEqual([
      p({ text: "words", href: "https://example.org/a_(b)" }, { text: " after" }),
    ]);
    expect(readBody("***both***").blocks).toEqual([p({ text: "both", bold: true, italic: true })]);
    expect(readBody("**bold *and italic* too**").blocks).toEqual([
      p(
        { text: "bold ", bold: true },
        { text: "and italic", bold: true, italic: true },
        { text: " too", bold: true },
      ),
    ]);
    expect(readBody("[**strong** words](mailto:someone@example.org)").blocks).toEqual([
      p(
        { text: "strong", bold: true, href: "mailto:someone@example.org" },
        { text: " words", href: "mailto:someone@example.org" },
      ),
    ]);
  });

  it("keeps bold inside italics and italics inside bold: words can be both", () => {
    expect(readBody("*italic **bold** italic*").blocks).toEqual([
      p(
        { text: "italic ", italic: true },
        { text: "bold", bold: true, italic: true },
        { text: " italic", italic: true },
      ),
    ]);
    expect(readBody("**bold *italic* bold**").blocks).toEqual([
      p(
        { text: "bold ", bold: true },
        { text: "italic", bold: true, italic: true },
        { text: " bold", bold: true },
      ),
    ]);
    // Opened together and closed one after the other, and the other way round.
    expect(readBody("***both** italic only*").blocks).toEqual([
      p({ text: "both", bold: true, italic: true }, { text: " italic only", italic: true }),
    ]);
    expect(readBody("*italic **both***").blocks).toEqual([
      p({ text: "italic ", italic: true }, { text: "both", bold: true, italic: true }),
    ]);
    expect(readBody("[*a **b** c*](https://example.org)").blocks).toEqual([
      p(
        { text: "a ", italic: true, href: "https://example.org" },
        { text: "b", bold: true, italic: true, href: "https://example.org" },
        { text: " c", italic: true, href: "https://example.org" },
      ),
    ]);
    // And what the box is given back for such words is read as the same words.
    for (const typed of ["*italic **bold** italic*", "**bold *italic* bold**"]) {
      const { blocks } = readBody(typed);
      expect(readBody(writeBody(blocks)).blocks, typed).toEqual(blocks);
    }
  });

  it("refuses an address that it cannot read whole, and says how to write it: a closing bracket inside an address ends the link too early", () => {
    // Brackets that come in pairs are part of the address.
    expect(
      readBody("[the genre](https://example.org/Electronic_literature_(genre)) now").blocks,
    ).toEqual([
      p(
        { text: "the genre", href: "https://example.org/Electronic_literature_(genre)" },
        { text: " now" },
      ),
    ]);
    // One that closes nothing ends the link where the writer did not mean it to: readers
    // would be sent to another address. Nothing is made a link, and the box says why.
    const cut = readBody("See [the page](https://example.org/a)b) now.");
    expect(cut.blocks).toEqual([p({ text: "See the page now." })]);
    expect(cut.problems).toEqual([{ address: "https://example.org/a)b)", problem: "brackets" }]);
    const deeper = readBody("[x](https://example.org/a)b/c)d) and on");
    expect(deeper.blocks).toEqual([p({ text: "x and on" })]);
    expect(deeper.problems).toEqual([
      { address: "https://example.org/a)b/c)d)", problem: "brackets" },
    ]);
    // Written as %29 it is one address.
    expect(readBody("See [the page](https://example.org/a%29b) now.")).toEqual({
      blocks: [
        p(
          { text: "See " },
          { text: "the page", href: "https://example.org/a%29b" },
          { text: " now." },
        ),
      ],
      problems: [],
    });
    // A link inside brackets of the sentence is a link: what follows it closes the sentence's.
    expect(readBody("(see [the page](https://example.org/a)). Then").blocks).toEqual([
      p(
        { text: "(see " },
        { text: "the page", href: "https://example.org/a" },
        { text: "). Then" },
      ),
    ]);
    expect(readBody("[a](https://example.org/a) and (b)").problems).toEqual([]);
    expect(readBody("[a](https://example.org/a)and(b)").problems).toEqual([]);
    // An address that is kept with a bracket of its own is given back to the box so that it
    // is read as one address again.
    const kept: PageBlock[] = [p({ text: "x", href: "https://example.org/a)b" })];
    expect(writeBody(kept)).toBe("[x](https://example.org/a%29b)");
    expect(readBody(writeBody(kept))).toEqual({
      blocks: [p({ text: "x", href: "https://example.org/a%29b" })],
      problems: [],
    });
  });

  it("leaves the words of a link that cannot be one, and says which address and why", () => {
    for (const address of [
      "javascript:alert(1)",
      "http://example.org",
      "example.org",
      "/en/sign-in",
      "",
    ]) {
      const read = readBody(`See [the page](${address}) now.`);
      expect(read.blocks, address).toEqual([p({ text: "See the page now." })]);
      expect(read.problems, address).toEqual([{ address, problem: "not_allowed" }]);
    }
    expect(readBody("[x](https://user@example.org)").problems).toEqual([
      { address: "https://user@example.org", problem: "credentials" },
    ]);
  });

  it("reads nothing typed as no text at all, and a list's box as one item to a line", () => {
    expect(readBody("  \n\n ")).toEqual({ blocks: [], problems: [] });
    expect(readItems("one\n\n- two\n*three*\n").items).toEqual([
      [{ text: "one" }],
      [{ text: "two" }],
      [{ text: "three", italic: true }],
    ]);
    expect(writeItems([[{ text: "one" }], [{ text: "two", bold: true }]])).toBe("one\n**two**");
  });

  it("writes text back as it would be typed, so that a line is not taken for a list and a star for a mark", () => {
    const blocks: PageBlock[] = [
      p({ text: "- not a list, and 2 * 3 [as typed]" }),
      p({ text: "1. nor this" }),
      { type: "ol", items: [[{ text: "a" }], [{ text: "b", italic: true }]] },
    ];
    const typed = writeBody(blocks);
    expect(typed).toBe(
      "\\- not a list, and 2 \\* 3 \\[as typed\\]\n\n1\\. nor this\n\n1. a\n2. *b*",
    );
    expect(readBody(typed).blocks).toEqual(blocks);
  });

  it("reads back what it wrote, whatever the words and whatever their kinds", () => {
    const words = fc
      .stringMatching(/^[ -~áéíóúñ¿¡“”]{1,24}$/)
      .map((s) => s.replace(/\s+/g, " "))
      .filter((s) => s.trim() !== "");
    const run = fc.record(
      {
        text: words,
        bold: fc.constant(true as const),
        italic: fc.constant(true as const),
        href: fc.constantFrom("https://example.org/a?b=c", "mailto:someone@example.org"),
      },
      { requiredKeys: ["text"] },
    );
    // As a paragraph is kept: no space at either end, neighbours of different kinds.
    const runs = fc.array(run, { minLength: 1, maxLength: 6 }).map((list) => {
      const tidy = tidyRuns(list);
      const first = tidy[0] as PageRun;
      const last = tidy.at(-1) as PageRun;
      tidy[0] = { ...first, text: first.text.trimStart() || "x" };
      tidy[tidy.length - 1] = { ...last, ...(tidy.length === 1 ? { text: tidy[0].text } : {}) };
      const end = tidy.at(-1) as PageRun;
      tidy[tidy.length - 1] = { ...end, text: end.text.trimEnd() || "x" };
      return tidyRuns(tidy);
    });
    const block = fc.oneof(
      runs.map((r): PageBlock => ({ type: "p", runs: r })),
      fc.record({
        type: fc.constantFrom("ul" as const, "ol" as const),
        items: fc.array(runs, { minLength: 1, maxLength: 4 }),
      }),
    );
    fc.assert(
      fc.property(fc.array(block, { minLength: 1, maxLength: 5 }), (blocks) => {
        // Two lists of one kind in a row are one list once typed: keep them apart.
        const apart = blocks.filter(
          (b, i) => i === 0 || b.type === "p" || blocks[i - 1]?.type !== b.type,
        );
        const read = readBody(writeBody(apart));
        expect(read.problems).toEqual([]);
        expect(read.blocks).toEqual(apart);
      }),
      { numRuns: 400 },
    );
    fc.assert(
      fc.property(runs, (r) => {
        expect(readItems(writeRuns(r)).items).toEqual([r]);
      }),
    );
  });

  it("puts a button's marks around what is selected, or around a word to type over", () => {
    expect(wrapSelection("a call for work", 2, 6, "bold", "words")).toEqual({
      text: "a **call** for work",
      start: 4,
      end: 8,
    });
    expect(wrapSelection("", 0, 0, "italic", "words")).toEqual({
      text: "*words*",
      start: 1,
      end: 6,
    });
    const linked = wrapSelection("see here", 4, 8, "link", "words");
    expect(linked.text).toBe("see [here](https://)");
    expect(linked.text.slice(0, linked.start)).toBe("see [here](https://");
  });
});
