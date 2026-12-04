import { localizeWithLang } from "@elochair/schema/pure";
import { describe, expect, it } from "vitest";
import type { Issue } from "./api";
import { isMessageKey, LANGS, translate } from "./i18n";
import { issueMessageKey, questionLabel } from "./issues";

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
    // A link that is not one, and a choice that is not offered, have no sentence of their own.
    expect(line("en", { path: "fields.link", code: "wrong_kind" })).toBe(
      "Link to the piece (optional): Check this value.",
    );
    expect(line("en", { path: "fields.link", code: "unknown_option" })).toBe(
      "Link to the piece (optional): Check this value.",
    );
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
