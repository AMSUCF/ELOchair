import { ConferencePage, type ConferencePageInput, conferencePages } from "@elochair/schema";
import { describe, expect, it } from "vitest";
import {
  buttonsLeadingTo,
  emptyForm,
  type FormContext,
  formDifferences,
  freeAnchor,
  fromForm,
  pageChanges,
  pathWords,
  refusalWords,
  sameShape,
  sectionName,
  toForm,
  valueWord,
} from "./pageForm";

const LANGS = ["en", "es", "pt"];
const seed = ConferencePage.parse(conferencePages.elo2027?.page);
const ctxFor = (page: ConferencePage, anchor: string): FormContext => ({
  main: "en",
  others: page.sections.map((s) => s.anchor).filter((a) => a !== anchor),
  formats: ["talk", "panel"],
});
const page = (input: ConferencePageInput) => ConferencePage.parse(input);
const text = (anchor: string, words: string) => ({
  kind: "text" as const,
  anchor,
  body: { en: [{ type: "p" as const, runs: [{ text: words }] }] },
});

describe("a section as the editor's form holds it", () => {
  it("is the section it was, made into a form and back: every section of ELO 2027's page, of every kind", () => {
    expect(new Set(seed.sections.map((s) => s.kind)).size).toBe(11);
    for (const section of seed.sections) {
      const form = toForm(section, LANGS);
      const back = fromForm(form, ctxFor(seed, section.anchor));
      expect(back.problems, section.anchor).toEqual([]);
      expect(back.section, section.anchor).toEqual(section);
    }
  });

  it("has a box for every language, empty where nothing is written, and an empty box is no text", () => {
    const section = seed.sections.find((s) => s.anchor === "theme");
    const form = section && toForm(section, LANGS);
    expect(form?.kind === "text" && Object.keys(form.heading)).toEqual(LANGS);
    expect(form?.kind === "text" && form.heading.pt).toBe("");
    expect(form?.kind === "text" && form.body.es?.startsWith("La Conferencia 2027")).toBe(true);
    // Written in Portuguese, it is kept; taken out again, it is gone.
    if (form?.kind !== "text") throw new Error("the theme is text");
    const written = fromForm(
      { ...form, heading: { ...form.heading, pt: " Chamada " } },
      ctxFor(seed, "theme"),
    );
    expect(written.section?.kind === "text" && written.section.heading).toEqual({
      en: "Call for Proposals",
      es: "Convocatoria",
      pt: "Chamada",
    });
  });

  it("begins a new section of every kind as a form that says what it still needs", () => {
    const needs = (kind: Parameters<typeof emptyForm>[0]) => {
      const made = fromForm(emptyForm(kind, LANGS, ["top"]), {
        main: "en",
        others: ["top"],
        formats: ["talk"],
      });
      return made.problems.map((p) => `${p.path}:${p.code}`);
    };
    expect(needs("text")).toEqual(["body.en:required"]);
    expect(needs("list")).toEqual(["items.en:required"]);
    expect(needs("picture")).toEqual(["image:required", "alt.en:required"]);
    expect(needs("logos")).toEqual(["items.0.image:required", "items.0.name:required"]);
    expect(needs("cards")).toEqual(["cards.0.title.en:required"]);
    expect(needs("people")).toEqual(["people.0.name:required"]);
    for (const kind of ["hero", "button", "formats", "dates", "contact"] as const) {
      expect(needs(kind), kind).toEqual([]);
    }
    expect(freeAnchor("hero", [])).toBe("top");
    expect(freeAnchor("text", ["text", "text-2"])).toBe("text-3");
    expect(freeAnchor("formats", ["submit"])).toBe("submit-2");
  });

  it("says what is wrong at the field: an anchor, a text without the main language, a link, a button that leads nowhere, lists of different lengths", () => {
    const base = emptyForm("text", LANGS, []);
    if (base.kind !== "text") throw new Error("text");
    const ctx: FormContext = { main: "en", others: ["top", "dates"], formats: ["talk"] };
    const codes = (form: Parameters<typeof fromForm>[0]) =>
      fromForm(form, ctx).problems.map((p) => `${p.path}:${p.code}`);
    const good = { ...base, body: { ...base.body, en: "Words." } };
    expect(codes(good)).toEqual([]);
    expect(codes({ ...good, anchor: "Not An Anchor" })).toEqual(["anchor:anchor_form"]);
    expect(codes({ ...good, anchor: "formats" })).toEqual(["anchor:anchor_reserved"]);
    expect(codes({ ...good, anchor: "dates" })).toEqual(["anchor:anchor_taken"]);
    expect(codes({ ...good, heading: { en: "", es: "Solo", pt: "" } })).toEqual([
      "heading.en:main_language",
    ]);
    expect(codes({ ...base, body: { en: "", es: "Solo en español", pt: "" } })).toEqual([
      "body.en:main_language",
    ]);
    const linked = fromForm(
      { ...good, body: { ...good.body, es: "[aquí](javascript:alert(1))" } },
      ctx,
    );
    expect(linked.problems).toEqual([
      {
        path: "body.es",
        code: "link",
        link: { address: "javascript:alert(1)", problem: "not_allowed" },
      },
    ]);

    const button = emptyForm("button", LANGS, []);
    if (button.kind !== "button") throw new Error("button");
    const to = (b: Partial<typeof button.button>) =>
      codes({ ...button, button: { ...button.button, ...b } });
    expect(to({ to: "format" })).toEqual(["button.format:required"]);
    expect(to({ to: "format", format: "gone" })).toEqual(["button.format:format_unknown"]);
    expect(to({ to: "format", format: "talk" })).toEqual([]);
    expect(to({ to: "section" })).toEqual(["button.label.en:required", "button.section:required"]);
    expect(to({ to: "section", section: "nowhere", label: { en: "Go", es: "", pt: "" } })).toEqual([
      "button.section:section_unknown",
    ]);
    expect(
      to({ to: "link", href: "mailto:a@example.org", label: { en: "Write", es: "", pt: "" } }),
    ).toEqual(["button.href:link"]);
    expect(
      to({ to: "link", href: "https://example.org/join", label: { en: "Join", es: "", pt: "" } }),
    ).toEqual([]);

    const list = emptyForm("list", LANGS, []);
    if (list.kind !== "list") throw new Error("list");
    expect(codes({ ...list, items: { en: "one\ntwo", es: "uno", pt: "" } })).toEqual([
      "items.es:items_differ",
    ]);
    expect(codes({ ...list, folded: true, items: { en: "one", es: "", pt: "" } })).toEqual([
      "heading.en:folded_heading",
    ]);
    const made = fromForm(
      { ...list, numbered: true, items: { en: "one\n**two**", es: "uno\ndos", pt: "" } },
      ctx,
    );
    expect(made.section?.kind === "list" && made.section.items).toEqual([
      { en: [{ text: "one" }], es: [{ text: "uno" }] },
      { en: [{ text: "two", bold: true }], es: [{ text: "dos" }] },
    ]);
  });

  it("puts back only an unsaved form of the same shape as the form is now", () => {
    const now = emptyForm("cards", LANGS, []);
    expect(sameShape(JSON.parse(JSON.stringify(now)), now)).toBe(true);
    expect(sameShape({ ...now, kind: undefined }, now)).toBe(false);
    expect(sameShape({ ...now, extra: 1 }, now)).toBe(false);
    expect(sameShape({ ...now, anchor: 7 }, now)).toBe(false);
    expect(sameShape({ ...now, heading: { en: "x" } }, now)).toBe(false);
    expect(sameShape(emptyForm("text", LANGS, []), now)).toBe(false);
    expect(sameShape(null, now)).toBe(false);
    if (now.kind !== "cards") throw new Error("cards");
    const more = { ...now, cards: [...now.cards, { ...now.cards[0], lines: [] }] };
    expect(sameShape(more, now)).toBe(true);
    expect(sameShape({ ...now, cards: [{ title: "x" }] }, now)).toBe(false);
  });

  it("names a section by its heading, else by its name in the menu, in the reader's language or the main one", () => {
    const [hero, , theme] = seed.sections;
    expect(theme && sectionName(theme, "es", "en")).toBe("Convocatoria");
    expect(theme && sectionName(theme, "pt", "en")).toBe("Call for Proposals");
    expect(hero && sectionName(hero, "en", "en")).toBeNull();
  });
});

describe("a section that changed while its form was open", () => {
  const theme = seed.sections.find((s) => s.anchor === "theme");
  if (theme?.kind !== "text") throw new Error("the theme is text");
  const saved = toForm(theme, LANGS);

  it("has no difference from itself, and none is made up where a form was only opened", () => {
    expect(formDifferences(saved, saved)).toEqual([]);
    expect(formDifferences(saved, JSON.parse(JSON.stringify(saved)))).toEqual([]);
  });

  it("is told apart field by field: what is saved now, and what was typed, each by where it is in the form", () => {
    if (saved.kind !== "text") throw new Error("text");
    const yours = { ...saved, heading: { ...saved.heading, pt: "Uma chamada" }, part: true };
    const theirs = { ...saved, heading: { ...saved.heading, en: "Changed by another chair" } };
    expect(formDifferences(theirs, yours)).toEqual([
      { path: "heading.en", saved: "Changed by another chair", yours: "Call for Proposals" },
      { path: "heading.pt", saved: "", yours: "Uma chamada" },
      { path: "part", saved: "false", yours: "true" },
    ]);
  });

  it("tells apart lists of different lengths: what one side has and the other has not", () => {
    const cards = emptyForm("cards", LANGS, []);
    if (cards.kind !== "cards") throw new Error("cards");
    const line = { text: { en: "Students", es: "", pt: "" }, amount: "US$ 50" };
    const longer = { ...cards, cards: [{ ...cards.cards[0], lines: [line] }] } as typeof cards;
    expect(formDifferences(cards, longer)).toEqual([
      { path: "cards.0.lines.0.amount", saved: "", yours: "US$ 50" },
      { path: "cards.0.lines.0.text.en", saved: "", yours: "Students" },
    ]);
    expect(formDifferences(longer, cards).map((d) => [d.path, d.saved, d.yours])).toEqual([
      ["cards.0.lines.0.amount", "US$ 50", ""],
      ["cards.0.lines.0.text.en", "Students", ""],
    ]);
  });
});

describe("where a box of a form is, and what it holds, in words", () => {
  it("names each box as the form does, with the number of its item and its language", () => {
    expect(pathWords("heading.en")).toEqual([{ key: "pageFieldHeading" }, { lang: "en" }]);
    expect(pathWords("cards.0.lines.1.text.es")).toEqual([
      { key: "pageFieldCards" },
      { item: 1 },
      { key: "pageFieldLines" },
      { item: 2 },
      { key: "pageFieldLineText" },
      { lang: "es" },
    ]);
    // The same name is another box inside another: a button's words, a card's small label,
    // what a person's link is called, what happens on a day.
    expect(pathWords("label.pt")).toEqual([{ key: "pageFieldLabel" }, { lang: "pt" }]);
    expect(pathWords("button.label.en")).toEqual([{ key: "pageFieldButtonLabel" }, { lang: "en" }]);
    expect(pathWords("buttons.1.label.en").at(-2)).toEqual({ key: "pageFieldButtonLabel" });
    expect(pathWords("cards.0.label.en").at(-2)).toEqual({ key: "pageFieldCardLabel" });
    expect(pathWords("people.2.links.0.label").at(-1)).toEqual({ key: "pageFieldLinkLabel" });
    expect(pathWords("people.2.image").at(-1)).toEqual({ key: "pageFieldPersonPicture" });
    expect(pathWords("extra.0.label.en").at(-2)).toEqual({ key: "pageFieldWhat" });
    // A list's items, and a row of logos' logos, are kept under the same name.
    expect(pathWords("items.en", "list")).toEqual([{ key: "pageFieldItems" }, { lang: "en" }]);
    expect(pathWords("items.0.name", "logos")).toEqual([
      { key: "pageFieldLogos" },
      { item: 1 },
      { key: "pageFieldLogoName" },
    ]);
    expect(pathWords("description.es")).toEqual([{ key: "pageFieldDescription" }, { lang: "es" }]);
  });

  it("has a word for every box of every kind of section: none is told by its path", () => {
    for (const section of seed.sections) {
      const form = toForm(section, LANGS);
      const other = emptyForm(section.kind, LANGS, []);
      for (const { path } of formDifferences(form, other)) {
        const words = pathWords(path, section.kind);
        expect(words.length, path).toBeGreaterThan(0);
        for (const word of words) {
          if ("lang" in word) expect(LANGS, `${section.kind}: ${path}`).toContain(word.lang);
        }
      }
    }
  });

  it("says what is not text in words: nothing, yes and no, where a button leads, a picture", () => {
    expect(valueWord("heading.en", "")).toEqual({ key: "pageDiffNothing" });
    expect(valueWord("heading.en", "true")).toEqual({ text: "true" });
    expect(valueWord("part", "true")).toEqual({ key: "pageDiffYes" });
    expect(valueWord("folded", "false")).toEqual({ key: "pageDiffNo" });
    expect(valueWord("buttons.0.to", "section")).toEqual({ key: "pageButtonTo_section" });
    expect(valueWord("image", "0123")).toEqual({ picture: "0123" });
    expect(valueWord("preview", "0123")).toEqual({ picture: "0123" });
  });
});

describe("what the editor says when the server does not take a change", () => {
  const refused = (status: number, error: string, more: Record<string, unknown> = {}) =>
    refusalWords({
      status,
      error,
      issues: (more.issues as { path: string }[] | undefined) ?? [],
      body: { error, ...more },
    });

  it("says 'try again in a moment' only of what a moment can change", () => {
    expect(refusalWords({ status: 0, error: "network", issues: [], body: null })).toEqual({
      key: "pageEditorFailed",
    });
    expect(refused(500, "error")).toEqual({ key: "pageEditorFailed" });
    expect(refused(503, "error")).toEqual({ key: "pageEditorFailed" });
    // A page the server refused will be refused again as it is: it says what was named.
    expect(
      refused(400, "invalid", {
        issues: [
          {
            path: "sections.0.buttons.1.section",
            message: "no section of the page has this anchor",
          },
          { path: "sections.0.buttons.1.section", message: "again" },
        ],
      }),
    ).toEqual({ key: "pageEditorNotTaken", vars: { where: "sections.0.buttons.1.section" } });
    expect(refused(400, "invalid")).toEqual({
      key: "pageEditorNotTaken",
      vars: { where: "invalid" },
    });
    expect(refused(409, "something_else")).toEqual({
      key: "pageEditorNotTaken",
      vars: { where: "something_else" },
    });
  });

  it("tells apart someone else's change, a page that does not fit, one that is not complete, and no access", () => {
    expect(refused(409, "stale")).toBe("stale");
    expect(
      refused(422, "invalid_page", { problems: [{ code: "a" }, { code: "a" }, { code: "b" }] }),
    ).toEqual({
      key: "pageEditorRefused",
      vars: { n: 3, codes: "a, b" },
    });
    expect(refused(422, "page_incomplete", { missing: ["start"] })).toEqual({
      key: "pageIncomplete_start",
    });
    expect(refused(422, "page_incomplete", { missing: ["hero"] })).toEqual({
      key: "pageIncomplete_hero",
    });
    expect(refused(422, "page_incomplete", { missing: ["hero", "start"] })).toEqual({
      key: "pageIncomplete_hero_start",
    });
    expect(refused(403, "forbidden")).toEqual({ key: "pageEditorNoAccess" });
  });
});

describe("a section that a button leads to", () => {
  it("is led to by the buttons of other sections that name its anchor: at the top of the page, and between sections", () => {
    const made = page({
      sections: [
        {
          kind: "hero",
          anchor: "top",
          buttons: [
            { to: "start" },
            { to: "section", section: "call", label: { en: "Read the call", es: "Leer" } },
          ],
        },
        text("call", "The call."),
        {
          kind: "button",
          anchor: "again",
          button: { to: "section", section: "call", label: { en: "Up" } },
        },
        {
          kind: "button",
          anchor: "out",
          button: { to: "section", section: "top", label: { en: "Top" } },
        },
      ],
    });
    expect(buttonsLeadingTo(made, "call").map((b) => [b.in.anchor, b.button.label?.en])).toEqual([
      ["top", "Read the call"],
      ["again", "Up"],
    ]);
    expect(buttonsLeadingTo(made, "top").map((b) => b.in.anchor)).toEqual(["out"]);
    expect(buttonsLeadingTo(made, "out")).toEqual([]);
    // A section's own button is no reason to keep the section.
    expect(buttonsLeadingTo(made, "again")).toEqual([]);
  });
});

describe("what publishing would change", () => {
  const a = text("a", "A");
  const b = text("b", "B");
  const c = text("c", "C");
  const d = text("d", "D");
  const said = (was: ConferencePage | null, is: ConferencePage) =>
    pageChanges(was, is).sections.map((s) => `${s.what} ${s.anchor}`);

  it("is everything, for a conference that has published nothing", () => {
    expect(said(null, page({ sections: [a, b] }))).toEqual(["added a", "added b"]);
    expect(pageChanges(null, page({ sections: [] }))).toEqual({ sections: [], share: false });
  });

  it("is nothing where the draft is the public page", () => {
    expect(pageChanges(page({ sections: [a, b] }), page({ sections: [a, b] }))).toEqual({
      sections: [],
      share: false,
    });
  });

  it("names what was added, removed and reworded by its section", () => {
    const was = page({ sections: [a, b, c] });
    const is = page({ sections: [a, text("b", "B, reworded"), d] });
    expect(said(was, is)).toEqual(["changed b", "added d", "removed c"]);
  });

  it("says of a section that was only moved that it was moved, and of the others nothing", () => {
    const was = page({ sections: [a, b, c, d] });
    expect(said(was, page({ sections: [d, a, b, c] }))).toEqual(["moved d"]);
    expect(said(was, page({ sections: [b, a, c, d] })).length).toBe(1);
    expect(said(was, page({ sections: [a, c, d, b] }))).toEqual(["moved b"]);
  });

  it("says when what a shared link is told differs", () => {
    const was = page({ sections: [a], description: { en: "One." } });
    expect(pageChanges(was, page({ sections: [a], description: { en: "Another." } })).share).toBe(
      true,
    );
    expect(pageChanges(was, page({ sections: [a], description: { en: "One." } })).share).toBe(
      false,
    );
    expect(
      pageChanges(
        was,
        page({
          sections: [a],
          description: { en: "One." },
          preview: "11111111-1111-4111-8111-111111111111",
        }),
      ).share,
    ).toBe(true);
  });
});
