import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { elo2027 } from "./conferences";
import { ConferenceConfig } from "./config";
import { ConferencePage, type ConferencePageInput, PageLink, pageProblems } from "./page";
import {
  anchorProblem,
  cutAtWord,
  hasOwnPage,
  PAGE,
  pageButtons,
  pageImageIds,
  pageLinkProblem,
  pageShare,
  pageTexts,
  publishNotes,
  publishProblems,
  singleConference,
} from "./pageParts";
import { conferencePages } from "./pages";

const config = ConferenceConfig.parse(elo2027);
const PICTURE = "11111111-1111-4111-8111-111111111111";
const line = (en: string, es?: string): Record<string, string> => (es ? { en, es } : { en });
const body = (words: string) => ({ en: [{ type: "p" as const, runs: [{ text: words }] }] });

/** A small page with one section of every kind. */
const whole = (): ConferencePageInput => ({
  sections: [
    {
      kind: "hero",
      anchor: "top",
      note: line("A day earlier: the network's encounter"),
      buttons: [
        { to: "start", label: line("Submit a proposal", "Enviar") },
        { to: "section", section: "call", label: line("Read the call") },
      ],
    },
    {
      kind: "logos",
      anchor: "partners",
      items: [{ image: PICTURE, name: "A university", href: "https://university.example" }],
    },
    {
      kind: "text",
      anchor: "call",
      menu: line("Call"),
      heading: line("Call for proposals"),
      body: {
        en: [
          {
            type: "p",
            runs: [
              { text: "Plain, " },
              { text: "bold", bold: true },
              { text: ", " },
              { text: "italic", italic: true },
              { text: " and " },
              { text: "a link", href: "https://example.org/a?b=c#d" },
              { text: "." },
            ],
          },
          { type: "ul", items: [[{ text: "one" }], [{ text: "two" }]] },
        ],
      },
    },
    {
      kind: "list",
      anchor: "topics",
      part: true,
      heading: line("Topics"),
      numbered: true,
      items: [{ en: [{ text: "A topic" }] }],
    },
    {
      kind: "picture",
      anchor: "venue",
      heading: line("Venue"),
      image: { id: PICTURE, alt: line("A library seen from its steps") },
      caption: line("The library"),
      body: body("Where it is held."),
    },
    {
      kind: "cards",
      anchor: "prices",
      cards: [{ title: line("In person"), lines: [{ text: line("Students"), amount: "US$ 50" }] }],
    },
    {
      kind: "people",
      anchor: "team",
      heading: line("Committee"),
      people: [
        {
          name: "Ada Example",
          role: line("Chair"),
          links: [{ label: "Site", href: "https://ada.example" }],
          image: PICTURE,
        },
      ],
    },
    { kind: "button", anchor: "write", button: { to: "format", format: "talk" } },
    { kind: "formats", anchor: "submit" },
    {
      kind: "dates",
      anchor: "dates",
      extra: [{ on: "2027-05-01", shown: line("May 2027"), label: line("Registration opens") }],
    },
    { kind: "contact", anchor: "contact" },
  ],
  description: line("The call for a conference."),
  preview: PICTURE,
});

const refused = (page: unknown) => ConferencePage.safeParse(page).success === false;
/** The whole page with one section replaced or added. */
const withSection = (section: unknown, at?: number): unknown => {
  const page = whole();
  const sections: unknown[] = [...page.sections];
  if (at === undefined) sections.push(section);
  else sections[at] = section;
  return { ...page, sections };
};

describe("a conference's page", () => {
  it("takes a page with a section of every kind, and has nothing to say against it for a conference that offers its languages and its format", () => {
    const page = ConferencePage.parse(whole());
    expect(page.sections.map((s) => s.kind)).toEqual([
      "hero",
      "logos",
      "text",
      "list",
      "picture",
      "cards",
      "people",
      "button",
      "formats",
      "dates",
      "contact",
    ]);
    expect(pageProblems(page, config, new Set([PICTURE]))).toEqual([]);
  });

  it("is data and nothing else: a part it does not know is refused wherever it stands (no HTML, no style, no address of a picture)", () => {
    expect(refused({ ...whole(), css: "body{display:none}" })).toBe(true);
    for (const extra of [{ html: "<b>x</b>" }, { style: "color:red" }, { class: "x" }]) {
      expect(
        refused(withSection({ kind: "text", anchor: "more", body: body("x"), ...extra })),
      ).toBe(true);
    }
    expect(
      refused(
        withSection({
          kind: "picture",
          anchor: "more",
          image: { id: PICTURE, alt: line("x"), src: "https://elsewhere.example/a.png" },
        }),
      ),
    ).toBe(true);
    expect(
      refused(
        withSection({
          kind: "text",
          anchor: "more",
          body: { en: [{ type: "p", runs: [{ text: "x", onclick: "alert(1)" }] }] },
        }),
      ),
    ).toBe(true);
    // A picture is one the conference added, by its id: an address is no id.
    expect(
      refused(
        withSection({
          kind: "logos",
          anchor: "more",
          items: [{ image: "https://elsewhere.example/a.png", name: "x" }],
        }),
      ),
    ).toBe(true);
    expect(refused(withSection({ kind: "script", anchor: "more" }))).toBe(true);
  });

  it("keeps what looks like markup as the words it is", () => {
    const words = '<script>alert(1)</script> <img src=x onerror="x"> &amp;';
    const page = ConferencePage.parse(
      withSection({ kind: "text", anchor: "more", body: body(words) }),
    );
    const last = page.sections.at(-1);
    expect(last?.kind === "text" && last.body.en?.[0]).toEqual({
      type: "p",
      runs: [{ text: words }],
    });
  });

  it("takes a link that is one https address, or mailto: and an address, and no other", () => {
    for (const link of [
      "https://example.org",
      "https://example.org/a/b?c=d#e",
      "mailto:someone@example.org",
    ]) {
      expect(pageLinkProblem(link)).toBeNull();
    }
    for (const link of [
      "http://example.org",
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "//example.org",
      "/en/c/other",
      "#top",
      "example.org",
      "https://user@example.org",
      "https://user:pass@example.org",
      "https://localhost",
      "https://10.0.0.1/a",
      "https://example.org/a b",
      "https://example.org\\@evil.example",
      "mailto:someone@example.org?subject=x&body=y",
      "mailto:a@b.example,c@d.example",
      "mailto:",
      "tel:5550100",
      `https://example.org/${"a".repeat(600)}`,
      "",
    ]) {
      expect(pageLinkProblem(link), link).not.toBeNull();
      expect(PageLink.safeParse(link).success, link).toBe(false);
    }
  });

  it("takes no link that does not begin with https:// or mailto:, whatever is typed", () => {
    fc.assert(
      fc.property(fc.string(), (link) => {
        const taken = PageLink.safeParse(link).success;
        const lower = link.toLowerCase();
        return !taken || lower.startsWith("https://") || lower.startsWith("mailto:");
      }),
    );
  });

  it("opens a button's outside address by https only: never mailto, never a page of the app written as an address", () => {
    const outside = (href: string) =>
      withSection({
        kind: "button",
        anchor: "more",
        button: { to: "link", href, label: line("x") },
      });
    expect(refused(outside("https://example.org/join"))).toBe(false);
    expect(refused(outside("mailto:someone@example.org"))).toBe(true);
    expect(refused(outside("/en/sign-in"))).toBe(true);
  });

  it("gives every section an anchor of its own, in the form of a short address, and none that the app's own screens use", () => {
    expect(anchorProblem("dates")).toBeNull();
    expect(anchorProblem("ai-statement")).toBeNull();
    for (const bad of ["", "Dates", "2027", "a b", "a_b", "á", "x".repeat(41), "a#b", "a/b"]) {
      expect(anchorProblem(bad), bad).toBe("form");
    }
    for (const own of ["main", "formats", "deadlines", "footer-slot", "format-talk"]) {
      expect(anchorProblem(own), own).toBe("reserved");
      expect(refused(withSection({ kind: "contact", anchor: own }, 10))).toBe(true);
    }
    expect(refused(withSection({ kind: "text", anchor: "call", body: body("x") }))).toBe(true);
  });

  it("has its top at the top, each section that is filled from the settings once, a heading over a folded list, and buttons that lead to a section it has", () => {
    expect(refused(withSection({ kind: "hero", anchor: "again", buttons: [] }))).toBe(true);
    const page = whole();
    expect(refused({ ...page, sections: [page.sections[2], page.sections[0]] })).toBe(true);
    for (const kind of ["formats", "dates", "contact"]) {
      expect(
        refused(withSection({ kind, anchor: "again", ...(kind === "dates" ? { extra: [] } : {}) })),
      ).toBe(true);
    }
    const folded = { kind: "list", anchor: "more", folded: true, items: [{ en: [{ text: "x" }] }] };
    expect(refused(withSection(folded))).toBe(true);
    expect(refused(withSection({ ...folded, heading: line("References") }))).toBe(false);
    expect(
      refused(
        withSection({
          kind: "button",
          anchor: "more",
          button: { to: "section", section: "nowhere", label: line("x") },
        }),
      ),
    ).toBe(true);
    // A button elsewhere, or to another section, needs words of the page's own.
    expect(
      refused(
        withSection({ kind: "button", anchor: "more", button: { to: "section", section: "call" } }),
      ),
    ).toBe(true);
  });

  it("refuses text with control or invisible characters, and a text in no language", () => {
    for (const text of ["a\u0000b", "a\nb", "a‮b", "a​b", "\uD800"]) {
      expect(
        refused(withSection({ kind: "text", anchor: "more", body: body(text) })),
        JSON.stringify(text),
      ).toBe(true);
    }
    expect(refused(withSection({ kind: "text", anchor: "more", body: {} }))).toBe(true);
    expect(
      refused(withSection({ kind: "text", anchor: "more", heading: {}, body: body("x") })),
    ).toBe(true);
  });

  it("takes no text that shows nothing: a paragraph or an item of a list made of spaces only is refused, and spaces between styled words stay", () => {
    const text = (runs: unknown) =>
      withSection({ kind: "text", anchor: "more", body: { en: [{ type: "p", runs }] } });
    for (const blank of [" ", "   ", "\u00a0", " \u00a0 ", "\u2003"]) {
      expect(refused(text([{ text: blank }])), JSON.stringify(blank)).toBe(true);
      expect(
        refused(text([{ text: blank, bold: true }, { text: blank }])),
        JSON.stringify(blank),
      ).toBe(true);
      expect(
        refused(
          withSection({
            kind: "text",
            anchor: "more",
            body: { en: [{ type: "ul", items: [[{ text: "one" }], [{ text: blank }]] }] },
          }),
        ),
        JSON.stringify(blank),
      ).toBe(true);
      expect(
        refused(withSection({ kind: "list", anchor: "more", items: [{ en: [{ text: blank }] }] })),
        JSON.stringify(blank),
      ).toBe(true);
      // A body in another language is held to the same.
      expect(
        refused(
          withSection({
            kind: "text",
            anchor: "more",
            body: {
              en: [{ type: "p", runs: [{ text: "Words." }] }],
              es: [{ type: "p", runs: [{ text: blank }] }],
            },
          }),
        ),
        JSON.stringify(blank),
      ).toBe(true);
    }
    // A space between two styled words is part of the text.
    expect(
      refused(
        text([{ text: "bold", bold: true }, { text: " " }, { text: "italic", italic: true }]),
      ),
    ).toBe(false);
    expect(refused(text([{ text: " leading and trailing spaces stay as typed " }]))).toBe(false);
    expect(refused(text([{ text: "—" }]))).toBe(false);
  });

  it("says what is wrong with a page for its conference: a text without the main language, a language the conference's texts are not written in, a format the call does not take, a picture it does not hold, and too much", () => {
    const page = ConferencePage.parse({
      sections: [
        {
          kind: "text",
          anchor: "a",
          heading: { es: "Solo" },
          body: { en: [{ type: "p", runs: [{ text: "x" }] }] },
        },
        {
          kind: "text",
          anchor: "b",
          body: {
            en: [{ type: "p", runs: [{ text: "x" }] }],
            fr: [{ type: "p", runs: [{ text: "x" }] }],
          },
        },
        { kind: "button", anchor: "c", button: { to: "format", format: "no_such_format" } },
        { kind: "picture", anchor: "d", image: { id: PICTURE, alt: { en: "x" } } },
      ],
    });
    expect(pageProblems(page, config, new Set())).toEqual([
      { path: "sections.0.heading", code: "main_language" },
      { path: "sections.1.body.fr", code: "language" },
      { path: "sections.2.button.format", code: "format" },
      { path: `pictures.${PICTURE}`, code: "picture" },
    ]);
    // Without the pictures the conference holds, pictures are not asked about.
    expect(pageProblems(page, config).map((p) => p.code)).not.toContain("picture");
    const long = ConferencePage.parse({
      sections: Array.from({ length: 60 }, (_, i) => ({
        kind: "text",
        anchor: `s${i}`,
        body: { en: [{ type: "p", runs: [{ text: "x".repeat(PAGE.run) }] }] },
      })),
    });
    expect(pageProblems(long, config)).toEqual([{ path: "", code: "too_large" }]);
  });

  it("finds every text that is written once per language, the buttons, and the pictures a page uses, the one for link previews among them", () => {
    const page = ConferencePage.parse(whole());
    expect(pageImageIds(page)).toEqual([PICTURE]);
    expect(pageImageIds({ sections: [], preview: PICTURE })).toEqual([PICTURE]);
    expect(pageButtons(page).map((b) => b.button.to)).toEqual(["start", "section", "format"]);
    const paths = pageTexts(page).map((t) => t.path.join("."));
    for (const path of [
      "description",
      "sections.0.note",
      "sections.0.buttons.0.label",
      "sections.2.heading",
      "sections.2.menu",
      "sections.2.body",
      "sections.3.items.0",
      "sections.4.image.alt",
      "sections.4.caption",
      "sections.5.cards.0.title",
      "sections.5.cards.0.lines.0.text",
      "sections.6.people.0.role",
      "sections.9.extra.0.label",
      "sections.9.extra.0.shown",
    ]) {
      expect(paths, path).toContain(path);
    }
  });

  it("says what a page still needs before it can be published: its top, and a way to start a proposal; and what it does not show, which is the chairs' to leave out", () => {
    const text = { kind: "text" as const, anchor: "call", body: body("The call.") };
    const hero = (buttons: unknown[] = []) => ({ kind: "hero" as const, anchor: "top", buttons });
    const parsed = (sections: unknown[]) => ConferencePage.parse({ sections });
    // A page with nothing on it is no page of the conference's own: publishing it is the way
    // back to how the conference was shown before, and needs nothing.
    expect(publishProblems(parsed([]))).toEqual([]);
    expect(publishNotes(parsed([]))).toEqual([]);
    // One text and nothing else: no top (the page's one heading), and no way in.
    expect(publishProblems(parsed([text]))).toEqual(["hero", "start"]);
    expect(publishProblems(parsed([hero(), text]))).toEqual(["start"]);
    // A way to start a proposal: the formats, or a button that starts one, wherever it stands.
    expect(publishProblems(parsed([hero(), text, { kind: "formats", anchor: "submit" }]))).toEqual(
      [],
    );
    expect(publishProblems(parsed([hero([{ to: "start" }]), text]))).toEqual([]);
    expect(publishProblems(parsed([hero([{ to: "format", format: "talk" }]), text]))).toEqual([]);
    expect(
      publishProblems(
        parsed([hero(), text, { kind: "button", anchor: "go", button: { to: "start" } }]),
      ),
    ).toEqual([]);
    // A button to a section, or to another site, starts nothing.
    expect(
      publishProblems(
        parsed([
          hero([{ to: "section", section: "call", label: line("Read the call") }]),
          text,
          {
            kind: "button",
            anchor: "out",
            button: { to: "link", href: "https://example.org", label: line("Join") },
          },
        ]),
      ),
    ).toEqual(["start"]);
    expect(publishProblems(parsed([{ kind: "formats", anchor: "submit" }]))).toEqual(["hero"]);
    // The deadlines and the contact line are the chairs' to leave out: said, never refused.
    const all = ConferencePage.parse(whole());
    expect(publishProblems(all)).toEqual([]);
    expect(publishNotes(all)).toEqual([]);
    expect(publishNotes(parsed([hero([{ to: "start" }]), text]))).toEqual(["dates", "contact"]);
    expect(
      publishNotes(parsed([hero([{ to: "start" }]), { kind: "contact", anchor: "contact" }])),
    ).toEqual(["dates"]);
  });

  it("names the one conference a site is about: exactly one that is public and not archived", () => {
    const k = (slug: string, phase: string) => ({ slug, phase });
    expect(singleConference([])).toBeNull();
    expect(singleConference([k("a", "cfp_open")])).toBe("a");
    expect(singleConference([k("old", "archived"), k("a", "reviewing"), k("next", "draft")])).toBe(
      "a",
    );
    expect(singleConference([k("a", "cfp_open"), k("b", "published")])).toBeNull();
    expect(singleConference([k("old", "archived"), k("next", "draft")])).toBeNull();
  });

  it("never counts a practice conference among the public ones: with one real conference and its practice copy, the site is about the real one", () => {
    const real = { slug: "a", phase: "cfp_open", practiceOf: null };
    const copy = { slug: "a-practice", phase: "cfp_open", practiceOf: "the-id-of-a" };
    expect(singleConference([real, copy])).toBe("a");
    expect(singleConference([copy, real])).toBe("a");
    // Whatever phase the copy is in, and however many there are.
    for (const phase of ["reviewing", "deciding", "published", "archived", "draft"]) {
      expect(singleConference([real, { ...copy, phase }]), phase).toBe("a");
    }
    expect(singleConference([real, copy, { ...copy, slug: "a-practice-2" }])).toBe("a");
    // A practice conference alone is no conference a site is about.
    expect(singleConference([copy])).toBeNull();
    expect(singleConference([{ ...real, phase: "draft" }, copy])).toBeNull();
    // And two real ones are two, with or without it.
    expect(singleConference([real, { ...real, slug: "b" }, copy])).toBeNull();
  });

  it("says what a shared link shows: the conference and its theme, and one sentence (the chairs' own, else the page's first paragraph, else what the settings say)", () => {
    const page = ConferencePage.parse(whole());
    expect(pageShare(config, page, "en")).toEqual({
      title: "ELO 2027: Ecologies of Attention",
      description: "The call for a conference.",
    });
    const plain = { ...page, description: undefined };
    expect(pageShare(config, plain, "es").description).toBe("Plain, bold, italic and a link.");
    expect(pageShare(config, null, "es")).toEqual({
      title: "ELO 2027: Ecologías de la atención",
      description: config.invitation?.es,
    });
    expect(cutAtWord("one two three four", 12)).toBe("one two…");
    expect(cutAtWord("  one\n two ", 12)).toBe("one two");
    expect(hasOwnPage(null)).toBe(false);
    expect(hasOwnPage({ sections: [] })).toBe(false);
    expect(hasOwnPage(page)).toBe(true);
  });
});

describe("ELO 2027's page, as the repository holds it", () => {
  const seed = conferencePages.elo2027;
  const page = ConferencePage.parse(seed?.page);
  const pictures = new Set(seed?.pictures.map((p) => p.id));

  it("is a page for ELO 2027's configuration, with every picture it names among its own four", () => {
    expect(pageProblems(page, config, pictures)).toEqual([]);
    expect(seed?.pictures.map((p) => p.file)).toEqual([
      "uninorte.png",
      "elo.png",
      "litelat.png",
      "library.png",
    ]);
    expect(pageImageIds(page).sort()).toEqual([...pictures].sort());
    for (const picture of seed?.pictures ?? [])
      expect(picture.description.length).toBeGreaterThan(3);
  });

  it("can be published as it is: it has its top and the formats, the deadlines and the contact line", () => {
    expect(publishProblems(page)).toEqual([]);
    expect(publishNotes(page)).toEqual([]);
  });

  it("has the call's sections in the call's order, under the anchors people already link to", () => {
    expect(page.sections.map((s) => `${s.kind}#${s.anchor}`)).toEqual([
      "hero#top",
      "logos#partners",
      "text#theme",
      "text#ai-statement",
      "list#topics",
      "list#references",
      "formats#submit",
      "button#submit-portal",
      "text#bilingual",
      "dates#dates",
      "text#register",
      "cards#prices",
      "button#membership",
      "picture#venue",
      "people#team",
      "contact#contact",
    ]);
    // The page's menu: the call's own six, in both languages.
    expect(
      page.sections.flatMap((s) => (s.menu ? [`${s.anchor}:${s.menu.en}/${s.menu.es}`] : [])),
    ).toEqual([
      "theme:Call for Proposals/Convocatoria",
      "submit:Submissions/Envíos",
      "dates:Dates/Fechas",
      "register:Registration/Inscripción",
      "venue:Venue/Sede",
      "team:Team/Equipo",
    ]);
  });

  it("is written in English and Spanish throughout, and in no other language", () => {
    for (const { path, text } of pageTexts(page)) {
      expect(Object.keys(text).sort(), path.join(".")).toEqual(["en", "es"]);
    }
  });

  it("leads into the system: its buttons start a proposal, lead to a section, or leave for the membership page, and none leads to the address the page itself is served at", () => {
    expect(pageButtons(page).map(({ button }) => button.to)).toEqual([
      "start",
      "section",
      "start",
      "link",
    ]);
    const own = new URL(config.website ?? "https://none.invalid").host;
    const links: string[] = [];
    JSON.stringify(page, (key, value) => {
      if (key === "href" && typeof value === "string") links.push(value);
      return value;
    });
    expect(links.length).toBeGreaterThan(20);
    for (const link of links) {
      expect(pageLinkProblem(link), link).toBeNull();
      expect(new URL(link).host, link).not.toBe(own);
    }
  });

  it("types none of what the settings say: no deadline, no day of the conference, no address to write to, and no line about how often a person may present", () => {
    const words = JSON.stringify(
      page.sections.filter((s) => s.kind !== "dates" && s.kind !== "hero"),
    );
    expect(words).not.toContain(config.contactEmail);
    expect(words).not.toMatch(/February 14|14 de febrero|more than twice|más de dos veces/);
    const dates = page.sections.find((s) => s.kind === "dates");
    // The dates the chairs add are theirs: none repeats a deadline of the settings.
    expect(dates?.kind === "dates" && dates.extra.map((d) => d.on)).toEqual([
      "2027-05-01",
      "2027-06-01",
      "2027-08-03",
    ]);
  });
});
