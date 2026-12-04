import { localizeWithLang } from "@elochair/schema/pure";
import { describe, expect, it } from "vitest";
import type { Issue } from "./api";
import { isMessageKey, LANGS, translate } from "./i18n";
import {
  baseQuestionKey,
  beforeColon,
  issueMessageKey,
  profileProblems,
  profileRefusals,
  questionLabel,
  withFieldKinds,
} from "./issues";

const said = (lang: (typeof LANGS)[number], params: Record<string, number>) => {
  const key = issueMessageKey({ code: "out_of_range", params });
  if (!isMessageKey(key)) throw new Error(`no message ${key}`);
  return translate(lang, key, params);
};

describe("the message for a number outside its range", () => {
  it("names both ends when the field has both", () => {
    expect(said("en", { min: 15, max: 30 })).toBe("Enter a number from 15 to 30.");
    expect(said("es", { min: 15, max: 30 })).toBe("Escribe un número entre 15 y 30.");
    expect(said("pt", { min: 15, max: 30 })).toBe("Escreva um número entre 15 e 30.");
  });

  it("names the one end a field has, in every language", () => {
    expect(said("en", { min: 1 })).toBe("Enter a number that is 1 or more.");
    expect(said("es", { min: 1 })).toBe("Escribe un número igual o mayor que 1.");
    expect(said("pt", { min: 1 })).toBe("Escreva um número igual ou superior a 1.");
    expect(said("en", { max: 30 })).toBe("Enter a number that is 30 or less.");
    expect(said("es", { max: 30 })).toBe("Escribe un número igual o menor que 30.");
    expect(said("pt", { max: 30 })).toBe("Escreva um número igual ou inferior a 30.");
  });

  it("never shows an unfilled placeholder, whatever the shape", () => {
    for (const lang of LANGS) {
      const shapes: Record<string, number>[] = [{ min: 0 }, { max: 0 }, { min: 0, max: 0 }];
      for (const params of shapes) {
        expect(said(lang, params)).not.toMatch(/[{}]/);
      }
    }
  });
});

describe("the message key for other issues", () => {
  it("is the code's own", () => {
    expect(issueMessageKey({ code: "required" })).toBe("issue_required");
    expect(issueMessageKey({ code: "not_integer" })).toBe("issue_not_integer");
    // A code this version does not know has no message; the form then says "Check this value."
    expect(isMessageKey(issueMessageKey({ code: "from_a_newer_server" }))).toBe(false);
  });
});

/*
 * The list of what keeps a proposal from being submitted names the question an issue is about
 * (spec 05, §1.6): two answers that are both missing are otherwise two lines of the same words.
 * A made-up form: a real conference's changes whenever its organisers decide something.
 */
describe("the question an issue is about", () => {
  const fields: { key: string; label: Record<string, string> }[] = [
    {
      key: "room",
      label: {
        en: "The room the piece needs",
        es: "La sala que necesita la pieza",
        pt: "A sala de que a peça precisa",
      },
    },
    { key: "gear", label: { en: "The gear the piece runs on", es: "Los equipos de la pieza" } },
    { key: "link", label: { en: "Link to the piece (optional)" } },
    { key: "seats", label: { en: "Seats", es: "Asientos" } },
    { key: "plan", label: { en: "A plan of the room", es: "Un plano de la sala" } },
  ];
  /** A line of the list as the page writes it: the question, a colon, the issue's sentence. */
  const line = (lang: (typeof LANGS)[number], issue: Pick<Issue, "path" | "code" | "params">) => {
    const key = issueMessageKey(issue);
    const sentence = translate(lang, isMessageKey(key) ? key : "issue_generic", issue.params);
    const label = questionLabel(issue.path, fields);
    return label ? `${localizeWithLang(label, lang, "en").text}: ${sentence}` : sentence;
  };

  it("is said before the sentence, so that two missing answers are two different lines", () => {
    const missing = [
      { path: "fields.room", code: "required" },
      { path: "fields.gear", code: "required" },
    ];
    expect(missing.map((i) => line("en", i))).toEqual([
      "The room the piece needs: This is required.",
      "The gear the piece runs on: This is required.",
    ]);
    expect(missing.map((i) => line("es", i))).toEqual([
      "La sala que necesita la pieza: Este campo es obligatorio.",
      "Los equipos de la pieza: Este campo es obligatorio.",
    ]);
  });

  it("names the question for every kind of issue a question can have", () => {
    const words = { path: "fields.room", code: "too_many_words", params: { count: 101, max: 100 } };
    expect(line("en", words)).toBe(
      "The room the piece needs: At most 100 words allowed (101 now).",
    );
    // A link that is not one is told what a link is, in the words a person's card has for
    // its own link, once the issue knows what kind of question it is about (withFieldKinds).
    const [notALink] = withFieldKinds(
      [{ path: "fields.link", code: "wrong_kind" }],
      [{ key: "link", kind: "url" }],
    );
    for (const lang of LANGS) {
      expect(line(lang, notALink as Issue)).toBe(
        `Link to the piece (optional): ${translate(lang, "entryLinkInvalid")}`,
      );
    }
    expect(line("en", notALink as Issue)).toContain("Enter one whole web address that starts with");
    // A number that is not one, and a choice that is not offered.
    const [notANumber] = withFieldKinds(
      [{ path: "fields.seats", code: "wrong_kind" }],
      [{ key: "seats", kind: "number" }],
    );
    expect(line("en", notANumber as Issue)).toBe("Seats: Enter a number.");
    expect(line("en", { path: "fields.link", code: "unknown_option" })).toBe(
      "Link to the piece (optional): Choose one of the answers offered.",
    );
    // Another kind, or a question the format does not have, keeps the general sentence.
    expect(line("en", { path: "fields.link", code: "wrong_kind" })).toBe(
      "Link to the piece (optional): Check this value.",
    );
    expect(
      withFieldKinds([{ path: "fields.gone", code: "wrong_kind" }], [{ key: "link", kind: "url" }]),
    ).toEqual([{ path: "fields.gone", code: "wrong_kind" }]);
    expect(line("en", { path: "fields.seats", code: "not_integer" })).toBe(
      "Seats: Enter a whole number.",
    );
    const range = { path: "fields.seats", code: "out_of_range", params: { min: 15, max: 30 } };
    expect(line("en", range)).toBe("Seats: Enter a number from 15 to 30.");
    expect(line("es", range)).toBe("Asientos: Escribe un número entre 15 y 30.");
    // Pictures: one that is required and missing, too many, a kind or a size no longer taken.
    expect(line("en", { path: "fields.plan", code: "required" })).toBe(
      "A plan of the room: This is required.",
    );
    const many = { path: "fields.plan", code: "too_many_files", params: { count: 2, max: 1 } };
    expect(line("en", many)).toBe("A plan of the room: At most 1 here (2 now). Remove one.");
    expect(line("es", many)).toBe(
      "Un plano de la sala: Aquí caben como máximo 1 (ahora hay 2). Quita uno.",
    );
    for (const code of ["file_kind_not_taken", "file_too_large"]) {
      const said = line("en", { path: "fields.plan", code, params: { count: 1, max: 10 } });
      expect(said.startsWith("A plan of the room: Some pictures here (1) are ")).toBe(true);
      expect(said).not.toMatch(/[{}]/);
    }
  });

  it("names the abstract by the label the format gives it: a panel's rationale", () => {
    // The live pass of 2026-12-04 saw a panel's list begin with a bare "This is required.":
    // a panel's abstract is its rationale, and the list says so, as the form does.
    const rationale = { en: "Rationale of the panel", es: "Justificación del panel" };
    const named = (lang: (typeof LANGS)[number], code: string, params?: Issue["params"]) => {
      const label = questionLabel("abstract", fields, rationale);
      const key = issueMessageKey({ code, params });
      const sentence = translate(lang, isMessageKey(key) ? key : "issue_generic", params);
      return `${label ? localizeWithLang(label, lang, "en").text : "?"}: ${sentence}`;
    };
    expect(named("en", "required")).toBe("Rationale of the panel: This is required.");
    expect(named("es", "required")).toBe("Justificación del panel: Este campo es obligatorio.");
    expect(named("pt", "too_many_words", { count: 151, max: 150 })).toBe(
      "Rationale of the panel: No máximo 150 palavras (agora 151).",
    );
    // Without a format (it was removed from the call) there is no label to say.
    expect(questionLabel("abstract", fields)).toBeUndefined();
    // A question of the format's own that happens to be called "abstract" is still found.
    expect(questionLabel("fields.room", fields, rationale)).toEqual(fields[0]?.label);
  });

  it("is the label the form shows: the reader's language, or else the conference's main one", () => {
    const shown = (path: string, lang: string, fallback = "en") => {
      const label = questionLabel(path, fields);
      return label && localizeWithLang(label, lang, fallback);
    };
    expect(shown("fields.room", "pt")).toEqual({
      text: "A sala de que a peça precisa",
      lang: "pt",
    });
    // No Portuguese for this one: the main language's words, and marked as that language.
    expect(shown("fields.gear", "pt")).toEqual({ text: "The gear the piece runs on", lang: "en" });
    expect(shown("fields.gear", "pt", "es")).toEqual({
      text: "Los equipos de la pieza",
      lang: "es",
    });
    expect(shown("fields.link", "es", "es")).toEqual({
      text: "Link to the piece (optional)",
      lang: "en",
    });
  });

  it("is nothing for what is not a question of the form, and the line is then the sentence alone", () => {
    for (const path of [
      "title",
      "abstract",
      "contributions",
      "participationMode",
      "fields",
      "fields.",
      "fields.no_such_question",
      "room",
      "files.room",
    ]) {
      expect(questionLabel(path, fields), path).toBeUndefined();
    }
    expect(questionLabel("fields.room", undefined)).toBeUndefined();
    expect(questionLabel("fields.room", [])).toBeUndefined();
    expect(line("en", { path: "title", code: "empty_title" })).toBe("A title is required.");
    expect(line("en", { path: "fields.no_such_question", code: "unknown_field" })).toBe(
      "This format has no such field.",
    );
    // An issue under a question (a path that goes on) is still about that question.
    expect(questionLabel("fields.room.more", fields)).toEqual(fields[0]?.label);
  });
});

/*
 * The questions every format's form has (the user tests of 2026-12-04, problem 3): the start
 * form's "How do you plan to take part?" left empty read "This is required." and nothing else.
 */
describe("a base question an issue is about", () => {
  const line = (lang: (typeof LANGS)[number], issue: Pick<Issue, "path" | "code" | "params">) => {
    const key = issueMessageKey(issue);
    const sentence = translate(lang, isMessageKey(key) ? key : "issue_generic", issue.params);
    const name = baseQuestionKey(issue);
    return name ? `${beforeColon(translate(lang, name))}: ${sentence}` : sentence;
  };

  it("is named before the sentence, without the question's own marks", () => {
    const mode = { path: "participationMode", code: "required" };
    expect(line("en", mode)).toBe("How do you plan to take part: This is required.");
    expect(line("es", mode)).toBe("C\u00F3mo piensas participar: Este campo es obligatorio.");
    expect(line("pt", mode)).toBe("Como pretende participar: Este campo \u00E9 obrigat\u00F3rio.");
    expect(line("en", { path: "language", code: "unknown_language" })).toBe(
      "Language of the abstract: Choose one of the conference's languages.",
    );
    expect(line("en", { path: "trackKey", code: "unknown_track" })).toBe(
      "Track: Choose one of the conference's tracks, or none.",
    );
    expect(line("en", { path: "title", code: "too_long", params: { max: 300 } })).toBe(
      "Title: Too long (at most 300 characters).",
    );
  });

  it("is not said twice where the sentence names it, nor for the people", () => {
    expect(line("en", { path: "title", code: "empty_title" })).toBe("A title is required.");
    expect(baseQuestionKey({ path: "contributions", code: "team_size" })).toBeUndefined();
    // The abstract's label is the format's own, and a question of the format's is not here.
    expect(baseQuestionKey({ path: "abstract", code: "required" })).toBeUndefined();
    expect(baseQuestionKey({ path: "fields.room", code: "required" })).toBeUndefined();
    expect(baseQuestionKey({ path: "constructor", code: "required" })).toBeUndefined();
  });

  it("takes the marks of a question off a label, and nothing else", () => {
    expect(beforeColon("How do you plan to take part?")).toBe("How do you plan to take part");
    expect(beforeColon("\u00BFC\u00F3mo piensas participar?")).toBe("C\u00F3mo piensas participar");
    expect(beforeColon("Language of the abstract")).toBe("Language of the abstract");
    expect(beforeColon(" Title: ")).toBe("Title");
  });
});

/*
 * The profile (problem 3 again): saved without a name it said "Check this value. Check this
 * value.", and a wrong ORCID iD the same once, with no word about the form one takes.
 */
describe("what keeps a profile from being saved", () => {
  const text = (lang: (typeof LANGS)[number], issue: Issue) => {
    const key = issueMessageKey(issue);
    return translate(lang, isMessageKey(key) ? key : "issue_generic", issue.params);
  };

  it("is one line for a missing name: enter your name", () => {
    const problems = profileProblems({ displayName: "  ", orcid: "" });
    expect(problems).toEqual([{ path: "displayName", code: "profile_name_required" }]);
    expect(text("en", problems[0] as Issue)).toBe("Enter your name.");
    expect(text("es", problems[0] as Issue)).toBe("Escribe tu nombre.");
    expect(text("pt", problems[0] as Issue)).toBe("Escreva o seu nome.");
  });

  it("says the form an ORCID iD takes, with an example", () => {
    for (const orcid of [
      "1234",
      "0000-0002-1825-009",
      "0000 0002 1825 0097",
      "0000-0002-1825-009x",
    ]) {
      const problems = profileProblems({ displayName: "Ana", orcid });
      expect(problems, orcid).toEqual([{ path: "orcid", code: "profile_orcid" }]);
    }
    const said = text("en", { path: "orcid", code: "profile_orcid" });
    expect(said).toContain("four groups of four digits");
    expect(said).toContain("0000-0002-1825-0097");
    for (const lang of LANGS) {
      expect(text(lang, { path: "orcid", code: "profile_orcid" })).toContain("0000-0002-1825-0097");
    }
    // A right one, with or without spaces around it, and none at all, are no problem.
    for (const orcid of ["", " 0000-0002-1825-0097 ", "0000-0002-1694-233X"]) {
      expect(profileProblems({ displayName: "Ana", orcid }), orcid).toEqual([]);
    }
  });

  it("says each value the server refused once, in a sentence of its own", () => {
    // The server names a value once for every rule it broke: an empty name breaks two.
    const refused = profileRefusals([
      { path: "displayName" },
      { path: "displayName" },
      { path: "orcid" },
      { path: "bios.es" },
      { path: "pronouns" },
      { path: "something.new" },
    ]);
    expect(refused.map((i) => [i.path, i.code])).toEqual([
      ["displayName", "profile_name_invalid"],
      ["orcid", "profile_orcid"],
      ["bios.es", "profile_bio_invalid"],
      ["pronouns", "profile_pronouns_invalid"],
      ["something.new", "generic"],
    ]);
    for (const lang of LANGS) {
      for (const issue of refused.slice(0, 4)) {
        const said = text(lang, issue);
        expect(said, `${lang} ${issue.path}`).not.toBe(translate(lang, "issue_generic"));
        expect(said).not.toMatch(/[{}]/);
      }
    }
  });
});
