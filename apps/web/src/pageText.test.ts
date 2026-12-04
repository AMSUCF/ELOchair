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
