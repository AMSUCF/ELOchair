import { describe, expect, it } from "vitest";
import { elo2027 } from "./conferences";
import { ConferenceConfig, type CustomField, FieldKind } from "./config";
import {
  ELMS_WORK_FIELDS,
  ENTITY_ROLES,
  withWorkMetadata,
  workMetadataFields,
  workTerms,
} from "./elms/block";
import { isRelator, MARC_RELATORS, relatorTerm } from "./elms/relators";
import { ELMS_CLOSED, ELMS_OPEN } from "./elms/vocabularies";
import { entityRevision, entryRevision } from "./entry";
import { EntityInput } from "./inputs";
import { asSuggested, joinTerms, openTerms, sameTerm, TERMS, termsProblem } from "./terms";
import { validateSubmission } from "./validate";

/*
 * What an artist tells us about a work, after ELMS (spec 08): the archive's vocabularies and
 * the MARC relators as data, the questions built from them, and what reads an answer back.
 */

const config = ConferenceConfig.parse(elo2027);
const type = (key: string) => {
  const found = config.submissionTypes.find((t) => t.key === key);
  if (!found) throw new Error(`no format ${key}`);
  return found;
};
const field = (key: string): CustomField => {
  const found = type("exhibition").fields.find((f) => f.key === key);
  if (!found) throw new Error(`no question ${key}`);
  return found;
};

describe("the MARC relators, as the Library of Congress lists them", () => {
  it("are the 304 codes in use, each three lower-case letters, each once, each with a term", () => {
    expect(MARC_RELATORS).toHaveLength(304);
    expect(new Set(MARC_RELATORS.map(([code]) => code)).size).toBe(304);
    for (const [code, term] of MARC_RELATORS) {
      expect(code).toMatch(/^[a-z]{3}$/);
      expect(term.trim()).toBe(term);
      expect(term.length).toBeGreaterThan(1);
    }
    expect(isRelator("aut")).toBe(true);
    // Discontinued codes are not in it, and neither is a word.
    for (const no of ["clb", "voc", "author", "AUT", ""]) expect(isRelator(no), no).toBe(false);
  });

  it("have every role the form offers first, under the name a record gives it", () => {
    expect(ENTITY_ROLES.map((code) => relatorTerm(code))).toEqual([
      "Author",
      "Artist",
      "Programmer",
      "Designer",
      "Composer",
      "Animator",
      "Performer",
      "Translator",
      "Editor",
      "Director",
      "Producer",
      "Narrator",
      "Photographer",
      "Videographer",
      "Sound designer",
      "Creator",
      "Contributor",
      "Funder",
    ]);
    expect(relatorTerm("xxx")).toBeUndefined();
  });
});

describe("ELMS's vocabularies, as data", () => {
  it("hold what the archive publishes, to the number, and say of each term where it is from", () => {
    const count = (terms: readonly { source: string }[], source: string) =>
      terms.filter((t) => t.source === source).length;
    expect(count(ELMS_CLOSED.digitalQualities.terms, "elms")).toBe(43);
    expect(count(ELMS_CLOSED.digitalQualities.terms, "next")).toBe(6);
    expect(count(ELMS_CLOSED.genres.terms, "elms")).toBe(44);
    expect(count(ELMS_CLOSED.genres.terms, "next")).toBe(12);
    expect(ELMS_CLOSED.mediaFormats.terms).toHaveLength(28);
    expect(
      [
        "contentTiming",
        "textFormat",
        "colorAndContrast",
        "visualImpact",
        "auditory",
        "touch",
        "hapticFeedback",
        "repetitiveMotion",
        "movementAndGesture",
      ].map((key) => ELMS_CLOSED[key as keyof typeof ELMS_CLOSED].terms.length),
    ).toEqual([2, 10, 6, 3, 4, 13, 5, 3, 7]);
    expect(ELMS_OPEN.software.terms).toHaveLength(48);
    expect(ELMS_OPEN.authoringPlatforms.terms).toHaveLength(45);
    expect(ELMS_OPEN.peripherals.terms).toHaveLength(20);
    expect(ELMS_OPEN.languages.terms).toHaveLength(110);
    for (const vocabulary of [...Object.values(ELMS_CLOSED), ...Object.values(ELMS_OPEN)]) {
      const seen = new Set<string>();
      for (const t of vocabulary.terms as readonly {
        term: string;
        source: string;
        definition?: string;
      }[]) {
        expect(t.term, vocabulary.elms).not.toMatch(/[;\n]/);
        expect(seen.has(t.term.toLowerCase()), `${vocabulary.elms}: ${t.term}`).toBe(false);
        seen.add(t.term.toLowerCase());
        // A published term has ELMS's definition; nothing else pretends to one.
        if (t.source === "elms") expect(t.definition?.length, t.term).toBeGreaterThan(10);
        else expect(t.definition, t.term).toBeUndefined();
      }
    }
    // A seed of ours is never among the closed lists: those are the archive's alone.
    for (const vocabulary of Object.values(ELMS_CLOSED)) {
      expect(count(vocabulary.terms, "seed"), vocabulary.elms).toBe(0);
    }
    // The definitions matter: "2D" does not mean "exists in 2D".
    expect(ELMS_CLOSED.digitalQualities.terms[0]).toMatchObject({
      term: "2D",
      published: "2d",
      definition: expect.stringContaining(
        "should not be used simply to identify works that exist in 2d space",
      ),
    });
  });
});

describe("an answer of terms", () => {
  it("keeps each term as typed, trimmed, once: two that differ only in case are one, and the first stands", () => {
    expect(openTerms("  JavaScript ;  my   own engine;javascript; ; HTML\nCSS")).toEqual([
      "JavaScript",
      "my own engine",
      "HTML",
      "CSS",
    ]);
    expect(openTerms("")).toEqual([]);
    expect(openTerms(null)).toEqual([]);
    expect(joinTerms(["HTML", "html", " p5.js "])).toBe("HTML; p5.js");
    expect(openTerms(joinTerms(["Max/MSP", "C#", "Quechua"]))).toEqual([
      "Max/MSP",
      "C#",
      "Quechua",
    ]);
    expect(sameTerm("javascript", "JavaScript")).toBe(true);
    expect(sameTerm(" Pure  Data", "pure data")).toBe(true);
    expect(sameTerm("Java", "JavaScript")).toBe(false);
  });

  it("holds so many terms, each so long, and takes a suggestion's own spelling for what is typed like it", () => {
    const many = Array.from({ length: TERMS.max + 1 }, (_, i) => `term ${i}`);
    expect(termsProblem(many.slice(0, TERMS.max).join("; "))).toBeNull();
    expect(termsProblem(many.join("; "))).toBe("too_many_terms");
    expect(termsProblem("x".repeat(TERMS.length))).toBeNull();
    expect(termsProblem("x".repeat(TERMS.length + 1))).toBe("term_too_long");
    expect(asSuggested("javascript", ["HTML", "JavaScript"])).toBe("JavaScript");
    expect(asSuggested("  my  Own engine ", ["HTML", "JavaScript"])).toBe("my Own engine");
  });
});

describe("the questions about a work", () => {
  const block = workMetadataFields();

  it("are one for each ELMS field an artist can answer, in ELMS's order, each optional, each in en, es and pt", () => {
    expect(block.map((f) => f.elms)).toEqual([...ELMS_WORK_FIELDS]);
    expect(block).toHaveLength(23);
    expect(new Set(block.map((f) => f.key)).size).toBe(23);
    for (const f of block) {
      expect(f.required ?? false, f.key).toBe(false);
      expect(f.key, f.key).toMatch(/^work_[a-z_]+$/);
      for (const lang of ["en", "es", "pt"]) {
        expect(f.label[lang]?.length, `${f.key} label ${lang}`).toBeGreaterThan(3);
        expect(f.help?.[lang]?.length, `${f.key} help ${lang}`).toBeGreaterThan(10);
      }
    }
    // A fresh list at every call: a configuration that takes it owns it.
    expect(workMetadataFields()[0]).not.toBe(block[0]);
  });

  it("are closed where the archive publishes the list, with its definitions beside the terms, and open everywhere else", () => {
    const closed = block.filter((f) => f.kind === "multiselect").map((f) => f.elms);
    expect(closed).toEqual([
      "Original Media Format",
      "Digital Quality(ies)",
      "Genre(s)",
      "Content Timing",
      "Text Format",
      "Color and Contrast",
      "Visual Impact",
      "Auditory",
      "Touch",
      "Haptic Feedback",
      "Repetitive Motion",
      "Movement and Gesture",
    ]);
    expect(block.filter((f) => f.open).map((f) => f.elms)).toEqual([
      "Original Publication Type",
      "Software Dependency(ies)",
      "Authoring Platforms",
      "Hardware Dependencies",
      "Peripheral Dependencies",
      "Computer Languages",
      "Sensory Modalities",
      "Language(s)",
    ]);
    for (const f of block.filter((x) => x.open)) expect(f.kind, f.key).toBe("text");
    const genres = block.find((f) => f.elms === "Genre(s)");
    expect(genres?.options).toHaveLength(56);
    for (const f of block.filter((x) => x.options)) {
      const keys = f.options?.map((o) => o.key) ?? [];
      expect(new Set(keys).size, f.key).toBe(keys.length);
      for (const o of f.options ?? []) {
        expect(o.key, `${f.key}: ${o.term}`).toMatch(/^[a-z][a-z0-9_]*$/);
        expect(o.term?.length, o.key).toBeGreaterThan(0);
      }
    }
    // The term is the archive's, to the letter; the key is ours.
    const dq = block.find((f) => f.elms === "Digital Quality(ies)")?.options ?? [];
    expect(dq[0]).toEqual({
      key: "t_2d",
      label: { en: "2D" },
      term: "2D",
      description: {
        en: "The work's critical use of 2d space is a core component of its message; should not be used simply to identify works that exist in 2d space",
      },
    });
    expect(dq.find((o) => o.term === "Artificial Intelligence (AI)")?.key).toBe(
      "artificial_intelligence_ai",
    );
  });

  it("keep from anonymized reviewers whatever is typed, and show them what is chosen from a list", () => {
    for (const f of block) {
      const typed = f.open !== undefined || f.elms === "Rights Notice";
      expect(f.identifying, f.key).toBe(typed);
    }
  });

  it("are on ELO 2027's exhibition and performance, with the roles, and on no other format", () => {
    for (const t of config.submissionTypes) {
      const asks = ["exhibition", "performance"].includes(t.key);
      expect(t.fields.filter((f) => f.elms).length, t.key).toBe(asks ? 23 : 0);
      expect(t.entityRoles, t.key).toEqual(asks ? [...ENTITY_ROLES] : undefined);
    }
    // After the format's own questions, which are as they were.
    const own = type("exhibition").fields.filter((f) => !f.elms);
    expect(type("exhibition").fields.slice(0, own.length)).toEqual(own);
  });

  it("are refused by a configuration where they could not work: terms on a question that is not text, two questions for one ELMS field, a role that is no relator", () => {
    const withFields = (change: (fields: Record<string, unknown>[]) => void, roles?: string[]) => {
      const next = structuredClone(elo2027) as unknown as {
        submissionTypes: {
          key: string;
          fields: Record<string, unknown>[];
          entityRoles?: string[];
        }[];
      };
      const t = next.submissionTypes.find((x) => x.key === "exhibition");
      if (!t) throw new Error("no exhibition");
      change(t.fields);
      if (roles) t.entityRoles = roles;
      return ConferenceConfig.safeParse(next);
    };
    expect(withFields(() => {}).success).toBe(true);
    const messages = (r: ReturnType<typeof withFields>) =>
      r.error?.issues.map((i) => i.message) ?? [];
    expect(
      messages(
        withFields((fields) => {
          const genres = fields.find((f) => f.key === "work_genres");
          if (genres) genres.open = { suggestions: [] };
        }),
      ),
    ).toEqual(["open is for text fields"]);
    expect(
      messages(
        withFields((fields) => {
          const rights = fields.find((f) => f.key === "work_rights");
          if (rights) rights.elms = "Genre(s)";
        }),
      ),
    ).toEqual(["two questions answer the same ELMS field"]);
    expect(messages(withFields(() => {}, ["aut", "author"]))).toEqual([
      "a MARC relator code such as aut",
    ]);
    expect(messages(withFields(() => {}, ["aut", "aut"]))).toEqual(["name each role once"]);
  });

  it("are read by a version of the app from before: every kind of question is one it knows, and without what it does not know the configuration is still one", () => {
    // The kinds of question there were before these questions, to the letter. None was added.
    const BEFORE = [
      "text",
      "longtext",
      "url",
      "select",
      "multiselect",
      "boolean",
      "number",
      "files",
    ];
    expect(FieldKind.options).toEqual(BEFORE);
    // What a version from before does not know, it drops on reading (a configuration keeps
    // no key it does not know). Dropped here by hand: what is left is a configuration.
    const older = structuredClone(elo2027) as unknown as {
      submissionTypes: { entityRoles?: unknown; fields?: Record<string, unknown>[] }[];
    };
    for (const t of older.submissionTypes) {
      delete t.entityRoles;
      for (const f of t.fields ?? []) {
        delete f.elms;
        delete f.open;
        for (const o of (f.options as Record<string, unknown>[] | undefined) ?? []) {
          delete o.term;
          delete o.description;
        }
      }
    }
    const read = ConferenceConfig.parse(older);
    const exhibition = read.submissionTypes.find((t) => t.key === "exhibition");
    // The questions are all there, as ordinary ones, and so are their answers' options.
    expect(exhibition?.fields.map((f) => [f.key, f.kind])).toEqual(
      type("exhibition").fields.map((f) => [f.key, f.kind]),
    );
    expect(
      exhibition?.fields.find((f) => f.key === "work_genres")?.options?.map((o) => o.key),
    ).toEqual(field("work_genres").options?.map((o) => o.key));
    // An answer given under this version is valid under that one, and the other way round.
    const answers = {
      work_genres: ["poetry", "installation"],
      work_software: "Web Browser; my own engine",
      work_publication_year: 2026,
    };
    for (const k of [config, read]) {
      const issues = validateSubmission(
        k,
        {
          typeKey: "exhibition",
          trackKey: null,
          topicKeys: [],
          title: "A work",
          abstract: "",
          language: "en",
          participationMode: null,
          fields: answers,
        } as never,
        [],
      );
      expect(issues.filter((issue) => issue.path.startsWith("fields.work_"))).toEqual([]);
    }
  });
});

describe("an answer, read back as the archive's terms", () => {
  it("gives a closed question's terms as the archive writes them, each with where it is from", () => {
    expect(workTerms(field("work_genres"), ["poetry", "installation", "no_such_option"])).toEqual([
      { term: "Poetry", source: "next" },
      { term: "Installation", source: "elms" },
    ]);
    expect(workTerms(field("work_publication_status"), "unpublished")).toEqual([
      { term: "Unpublished", source: "seed" },
    ]);
    expect(workTerms(field("work_genres"), undefined)).toEqual([]);
  });

  it("gives an open question's terms as typed, in the list's spelling where the list has them, and says which are the artist's own", () => {
    expect(
      workTerms(field("work_computer_languages"), "javascript; My Own Engine; python; HTML"),
    ).toEqual([
      { term: "JavaScript", source: "next" },
      { term: "My Own Engine", source: "own" },
      { term: "Python", source: "seed" },
      { term: "HTML", source: "next" },
    ]);
    // A suggestion the chairs added to their configuration is a seed, not the archive's.
    const withMore = { ...field("work_sensory"), open: { suggestions: ["Sight", "Balance"] } };
    expect(workTerms(withMore, "balance; Sight; Wonder")).toEqual([
      { term: "Balance", source: "seed" },
      { term: "Sight", source: "next" },
      { term: "Wonder", source: "own" },
    ]);
    expect(workTerms(field("work_publication_year"), 2026)).toEqual([
      { term: "2026", source: "own" },
    ]);
    expect(workTerms(field("work_rights"), "  CC BY 4.0 ")).toEqual([
      { term: "CC BY 4.0", source: "own" },
    ]);
  });
});

describe("giving a stored configuration the questions", () => {
  it("adds what a format does not have yet and the roles where it lists none, changes nothing that is there, and a second time adds nothing", () => {
    const plain = ConferenceConfig.parse({
      ...structuredClone(elo2027),
      submissionTypes: elo2027.submissionTypes.map((t) => {
        const { entityRoles: _roles, ...rest } = t as typeof t & { entityRoles?: unknown };
        return { ...rest, fields: (t.fields ?? []).filter((f) => !("elms" in f)) };
      }),
    });
    const first = withWorkMetadata(plain, ["exhibition", "performance", "no_such_format"]);
    expect(first.missing).toEqual(["no_such_format"]);
    expect(first.added.map((a) => [a.format, a.fields.length, a.roles])).toEqual([
      ["performance", 23, true],
      ["exhibition", 23, true],
    ]);
    const given = ConferenceConfig.parse(first.config);
    expect(given).toEqual(config);
    // Everything else of it is as it was, to the letter.
    for (const t of plain.submissionTypes) {
      const after = given.submissionTypes.find((x) => x.key === t.key);
      expect(after?.fields.slice(0, t.fields.length)).toEqual(t.fields);
    }
    const again = withWorkMetadata(given, ["exhibition", "performance"]);
    expect(again.added.map((a) => [a.fields.length, a.roles])).toEqual([
      [0, false],
      [0, false],
    ]);
    expect(ConferenceConfig.parse(again.config)).toEqual(given);
    // A question that is there under its key is left as the chairs have it.
    const reworded = structuredClone(given);
    const theirs = reworded.submissionTypes
      .find((t) => t.key === "exhibition")
      ?.fields.find((f) => f.key === "work_genres");
    if (theirs)
      theirs.label = { en: "Our own words", es: "Nuestras palabras", pt: "As nossas palavras" };
    const kept = withWorkMetadata(reworded, ["exhibition"]);
    expect(ConferenceConfig.parse(kept.config)).toEqual(reworded);
  });

  it("puts back what a save under a version from before dropped, and nothing else of a question", () => {
    // The chairs reworded a question and took an option out of a list. Then the site went
    // back a version, and someone saved the settings there: every question is still there,
    // without what that version does not know (as the test of "a version from before" above).
    const theirs = structuredClone(config);
    const ours = theirs.submissionTypes.find((t) => t.key === "exhibition");
    const genres = ours?.fields.find((f) => f.key === "work_genres");
    if (!ours || !genres?.options) throw new Error("no genres");
    genres.label = { en: "Our own words", es: "Nuestras palabras", pt: "As nossas palavras" };
    genres.options = genres.options.filter((o) => o.key !== "poetry");
    const dropped = structuredClone(theirs) as unknown as {
      submissionTypes: { entityRoles?: unknown; fields: Record<string, unknown>[] }[];
    };
    for (const t of dropped.submissionTypes) {
      delete t.entityRoles;
      for (const f of t.fields) {
        delete f.elms;
        delete f.open;
        for (const o of (f.options as Record<string, unknown>[] | undefined) ?? []) {
          delete o.term;
          delete o.description;
        }
      }
    }
    const older = ConferenceConfig.parse(dropped);
    expect(older).not.toEqual(theirs);
    // Forward again, the command is run again.
    const back = withWorkMetadata(older, ["exhibition", "performance"]);
    expect(back.added.map((a) => [a.format, a.fields.length, a.restored.length, a.roles])).toEqual([
      ["performance", 0, 23, true],
      ["exhibition", 0, 23, true],
    ]);
    // It is the configuration the chairs had: their words, their shorter list, and every
    // term, definition, suggestion and role the archive's questions need.
    expect(ConferenceConfig.parse(back.config)).toEqual(theirs);
    // And a second time there is nothing to put back.
    const again = withWorkMetadata(ConferenceConfig.parse(back.config), [
      "exhibition",
      "performance",
    ]);
    expect(again.added.map((a) => [a.fields.length, a.restored.length, a.roles])).toEqual([
      [0, 0, false],
      [0, 0, false],
    ]);
    // A question under one of these keys that is another kind of question is somebody
    // else's: it is left as it is.
    const other = structuredClone(older);
    const year = other.submissionTypes
      .find((t) => t.key === "exhibition")
      ?.fields.find((f) => f.key === "work_publication_year");
    if (year) year.kind = "text";
    const left = withWorkMetadata(other, ["exhibition"]);
    expect(left.added[0]?.restored).toHaveLength(22);
    expect(
      left.config.submissionTypes
        .find((t) => t.key === "exhibition")
        ?.fields?.find((f) => f.key === "work_publication_year"),
    ).toEqual(year);
  });
});

describe("what is said of an entity", () => {
  it("is a person or a group, a country, a credited name, up to eight relators each once, and whether they are the lead", () => {
    const whole = {
      version: 1,
      base: 0,
      type: "group",
      country: "CO",
      creditedAs: "Colectivo X",
      relators: ["aut", "prg"],
      primary: true,
    };
    expect(EntityInput.safeParse(whole).success).toBe(true);
    expect(
      EntityInput.safeParse({ ...whole, type: null, country: null, creditedAs: null, relators: [] })
        .success,
    ).toBe(true);
    for (const bad of [
      { type: "company" },
      { country: "Colombia" },
      { relators: ["author"] },
      { relators: ["aut", "aut"] },
      { relators: ["aut", "art", "prg", "dsr", "cmp", "anm", "prf", "trl", "edt"] },
      { primary: "yes" },
      { email: "x@example.org" },
    ]) {
      expect(EntityInput.safeParse({ ...whole, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("has a revision of its own, which the entry's four values do not move and the entry's revision does not see", () => {
    const entity = {
      type: "person",
      country: "CO",
      creditedAs: null,
      relators: ["aut"],
      primary: false,
    };
    expect(entityRevision(null)).toBe(entityRevision({ relators: [], primary: false }));
    expect(entityRevision(entity)).not.toBe(entityRevision(null));
    expect(entityRevision({ ...entity, relators: ["aut", "prg"] })).not.toBe(
      entityRevision(entity),
    );
    expect(entityRevision({ ...entity, primary: true })).not.toBe(entityRevision(entity));
    expect(entityRevision({ ...entity })).toBe(entityRevision(entity));
    // The entry's own number is what it was before there was any of this.
    const entry = { name: "Ana", affiliation: null, bio: "A bio", link: null };
    expect(entryRevision({ ...entry, entity } as never)).toBe(entryRevision(entry));
  });
});
