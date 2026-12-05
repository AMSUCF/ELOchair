import { describe, expect, it } from "vitest";
import { elo2027 } from "./conferences/elo2027";
import { ConferenceConfig } from "./config";
import { MAIL_LANGUAGES } from "./messages";
import { PRACTICE_WORDS, practiceMail, practiceTitle } from "./practice";

describe("what a practice conference is called", () => {
  it("has a mark, a word for the title and a line for the mail in each language of the site, each its own", () => {
    for (const lang of MAIL_LANGUAGES) {
      const words = PRACTICE_WORDS[lang];
      expect(words.mark, lang).toMatch(/^\[\p{L}+\]$/u);
      expect(words.title, lang).toMatch(/^ \(\p{L}+\)$/u);
      expect(words.mail, lang).toMatch(/^\p{Lu}.+\.$/u);
      expect(words.mail, lang).not.toContain("\n");
    }
    expect(new Set(MAIL_LANGUAGES.map((lang) => PRACTICE_WORDS[lang].mark)).size).toBe(3);
    expect(new Set(MAIL_LANGUAGES.map((lang) => PRACTICE_WORDS[lang].mail)).size).toBe(3);
    // "Test" means something else here (spec 04): no language calls a practice conference that.
    for (const lang of MAIL_LANGUAGES) {
      const all = Object.values(PRACTICE_WORDS[lang]).join(" ");
      expect(all, lang).not.toMatch(/\btest|prueba|teste\b/i);
    }
  });

  it("marks an email at the start of its subject and in its first line, in the email's language, and leaves the rest as it was", () => {
    const mail = {
      to: "a@example.org",
      subject: "Your proposal was received",
      text: "Line one.\n\nLine two.",
    };
    expect(practiceMail("en", mail)).toEqual({
      to: "a@example.org",
      subject: "[Practice] Your proposal was received",
      text: `${PRACTICE_WORDS.en.mail}\n\nLine one.\n\nLine two.`,
    });
    const es = practiceMail("es", mail);
    expect(es.subject).toBe("[Práctica] Your proposal was received");
    expect(es.text.split("\n")[0]).toBe(PRACTICE_WORDS.es.mail);
    const pt = practiceMail("pt", mail);
    expect(pt.subject.startsWith("[Treino] ")).toBe(true);
    expect(pt.text.split("\n\n").slice(1).join("\n\n")).toBe(mail.text);
    // The message it was handed is not changed.
    expect(mail.subject).toBe("Your proposal was received");
  });

  it("names a practice copy after its source, in each language the source's title has", () => {
    expect(practiceTitle({ en: "ELO 2027", es: "ELO 2027", pt: "ELO 2027" })).toEqual({
      en: "ELO 2027 (practice)",
      es: "ELO 2027 (práctica)",
      pt: "ELO 2027 (treino)",
    });
    expect(practiceTitle({ en: "A meeting" })).toEqual({ en: "A meeting (practice)" });
    // A language the site is not shown in: the English word.
    expect(practiceTitle({ fr: "Une rencontre" })).toEqual({ fr: "Une rencontre (practice)" });
    // ELO 2027's own title, so named, is a title a configuration takes.
    const copy = ConferenceConfig.safeParse({
      ...elo2027,
      slug: "elo2027-practice",
      aliases: [],
      title: practiceTitle(elo2027.title),
    });
    expect(copy.success, JSON.stringify(copy.error?.issues)).toBe(true);
  });

  it("is no setting: a configuration keeps no word about being a practice conference, whatever it is handed", () => {
    for (const key of ["practice", "practiceOf", "practice_of"]) {
      const kept = ConferenceConfig.parse({ ...elo2027, [key]: true });
      expect(Object.keys(kept), key).not.toContain(key);
      expect(kept).toEqual(ConferenceConfig.parse(elo2027));
    }
  });
});
