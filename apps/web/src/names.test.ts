import { LanguageCode, ProfileInput } from "@elochair/schema";
import { describe, expect, it } from "vitest";
import { LANGS } from "./i18n";
import {
  asLanguageCode,
  COUNTRY_CODES,
  countryCode,
  countryName,
  countryNames,
  isLanguageCode,
  LANGUAGE_CODES,
  languageCode,
  languageLabels,
  languageName,
  languageNames,
  languagesTyped,
} from "./names";

/** A profile the server takes, to ask it about one country or one list of languages. */
const profile = { displayName: "Ana", affiliation: null, pronouns: null, orcid: null, bios: {} };
/** As a reader compares two names: without capitals or accents. */
const read = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

describe("the two lists of codes", () => {
  it("has ISO 3166-1's 249 countries and Kosovo, each once, and the server takes every one", () => {
    expect(COUNTRY_CODES).toHaveLength(250);
    expect(new Set(COUNTRY_CODES).size).toBe(250);
    for (const country of COUNTRY_CODES) {
      expect(ProfileInput.safeParse({ ...profile, country, languages: [] }).success, country).toBe(
        true,
      );
    }
    // The United Kingdom is GB there; Kosovo's XK is not ISO's, and is in the list all the same.
    expect(COUNTRY_CODES).toContain("GB");
    expect(COUNTRY_CODES).not.toContain("UK");
    expect(COUNTRY_CODES).toContain("XK");
  });

  it("has ISO 639-1's 183 languages and three more, each once, and the server takes every one", () => {
    expect(LANGUAGE_CODES).toHaveLength(186);
    expect(new Set(LANGUAGE_CODES).size).toBe(186);
    expect(LANGUAGE_CODES.filter((code) => code.length === 2)).toHaveLength(183);
    expect(LANGUAGE_CODES.filter((code) => code.length === 3)).toEqual(["nah", "arn", "guc"]);
    for (const code of LANGUAGE_CODES) {
      expect(
        ProfileInput.safeParse({ ...profile, country: null, languages: [code] }).success,
        code,
      ).toBe(true);
    }
  });
});

describe("countries by name", () => {
  it("knows a name and its code in each of the three languages", () => {
    expect(countryCode("Colombia", "en")).toBe("CO");
    expect(countryName("CO", "en")).toBe("Colombia");
    expect(countryCode("Estados Unidos", "es")).toBe("US");
    expect(countryName("US", "es")).toBe("Estados Unidos");
    expect(countryCode("Alemanha", "pt")).toBe("DE");
    expect(countryName("DE", "pt")).toBe("Alemanha");
  });

  it("takes a name with its accents, without them, and in any capitals", () => {
    expect(countryName("MX", "es")).toBe("México");
    expect(countryCode("México", "es")).toBe("MX");
    expect(countryCode("mexico", "es")).toBe("MX");
    expect(countryCode("  MÉXICO ", "es")).toBe("MX");
    expect(countryName("CO", "pt")).toBe("Colômbia");
    expect(countryCode("colombia", "pt")).toBe("CO");
    // The names have a typographic apostrophe; a keyboard has the straight one.
    expect(countryCode("Cote d'Ivoire", "en")).toBe("CI");
  });

  it("names the countries in Portugal's Portuguese, and understands Brazil's", () => {
    expect(countryName("PL", "pt")).toBe("Polónia");
    expect(countryCode("Polônia", "pt")).toBe("PL");
    expect(countryName("IR", "pt")).toBe("Irão");
    expect(countryCode("Irã", "pt")).toBe("IR");
  });

  it("understands a name typed in another of the app's languages", () => {
    expect(countryCode("Brasil", "en")).toBe("BR");
    expect(countryCode("Germany", "es")).toBe("DE");
    expect(countryCode("España", "pt")).toBe("ES");
  });

  it("knows Kosovo, by its name and by its code", () => {
    for (const lang of LANGS) {
      expect(countryCode("Kosovo", lang)).toBe("XK");
      expect(countryCode("XK", lang)).toBe("XK");
      expect(countryName("XK", lang)).toBe("Kosovo");
      expect(countryNames(lang)).toContain("Kosovo");
    }
  });

  it("answers null for text that is no country's name", () => {
    for (const lang of LANGS) {
      for (const text of ["", "   ", "Atlantis", "Colomb", "Colombia and more", "U", "USA"]) {
        expect(countryCode(text, lang), text).toBeNull();
      }
    }
  });

  it("takes a code of the list typed as it is stored, and only so", () => {
    expect(countryCode("CO", "en")).toBe("CO");
    expect(countryCode(" CO ", "es")).toBe("CO");
    // In small letters it is the beginning of a name, not a code; and XX is no country.
    expect(countryCode("co", "en")).toBeNull();
    expect(countryCode("Co", "en")).toBeNull();
    expect(countryCode("XX", "en")).toBeNull();
  });

  it("shows a stored code that has no name as the code itself", () => {
    for (const lang of LANGS) {
      expect(countryName("XX", lang)).toBe("XX");
      expect(countryName("UK", lang)).toBe("UK");
      expect(countryName("", lang)).toBe("");
    }
  });

  it("suggests every country once, by a name that leads back to it", () => {
    for (const lang of LANGS) {
      const names = countryNames(lang);
      expect(names).toHaveLength(250);
      expect(new Set(names).size).toBe(250);
      const codes = names.map((name) => countryCode(name, lang));
      expect(new Set(codes).size).toBe(250);
      for (const [i, name] of names.entries()) {
        expect(countryName(codes[i] as string, lang)).toBe(name);
      }
    }
    // In the order of the language's alphabet: an accent does not send a name to the end.
    const es = countryNames("es");
    expect(es.indexOf("México")).toBeLessThan(es.indexOf("Mónaco"));
    expect(es.indexOf("Mónaco")).toBeLessThan(es.indexOf("Mozambique"));
  });
});

describe("languages by name", () => {
  it("knows a name and its code in each of the three languages", () => {
    expect(languageCode("Spanish", "en")).toBe("es");
    expect(languageName("es", "en")).toBe("Spanish");
    expect(languageCode("Portugués", "es")).toBe("pt");
    expect(languageName("pt", "es")).toBe("Portugués");
    expect(languageCode("Espanhol", "pt")).toBe("es");
    expect(languageName("es", "pt")).toBe("Espanhol");
  });

  it("takes a name with its accents, without them, and in any capitals", () => {
    expect(languageName("en", "es")).toBe("Inglés");
    expect(languageCode("inglés", "es")).toBe("en");
    expect(languageCode("ingles", "es")).toBe("en");
    expect(languageName("en", "pt")).toBe("Inglês");
    expect(languageCode("INGLÊS", "pt")).toBe("en");
    expect(languageCode("english", "en")).toBe("en");
  });

  it("understands a name typed in another of the app's languages", () => {
    expect(languageCode("Español", "en")).toBe("es");
    expect(languageCode("French", "pt")).toBe("fr");
  });

  it("takes a code of the list for its language, however a keyboard set its capitals", () => {
    for (const lang of LANGS) {
      expect(languageCode("es", lang)).toBe("es");
      expect(languageCode(" bo ", lang)).toBe("bo");
      expect(languageCode("nah", lang)).toBe("nah");
      expect(languageCode("Nah", lang)).toBe("nah");
      expect(languageCode("TW", lang)).toBe("tw");
    }
  });

  it("answers null for what is neither a name nor a code of the list", () => {
    for (const lang of LANGS) {
      for (const text of ["", "  ", "Klingon", "Spani", "quc", "pt-BR", "xx", "es, en"]) {
        expect(languageCode(text, lang), text).toBeNull();
      }
    }
  });

  it("knows the three languages added by hand, by their names in the three languages", () => {
    for (const lang of LANGS) {
      for (const name of ["Nahuatl", "náhuatl", "Náuatle", "nahuatl"]) {
        expect(languageCode(name, lang), name).toBe("nah");
      }
      for (const name of ["Mapudungun", "mapudungun"]) {
        expect(languageCode(name, lang), name).toBe("arn");
      }
      for (const name of ["Wayuunaiki", "wayuunaiki"]) {
        expect(languageCode(name, lang), name).toBe("guc");
      }
      // Whatever each is called here (a browser may have its own name for it), the name is
      // suggested and leads back to it.
      for (const code of ["nah", "arn", "guc"]) {
        expect(languageNames(lang)).toContain(languageName(code, lang));
        expect(languageCode(languageName(code, lang), lang)).toBe(code);
      }
    }
  });

  it("shows a stored code that is not in the list as the code itself", () => {
    for (const lang of LANGS) {
      expect(languageName("pt-BR", lang)).toBe("pt-BR");
      expect(languageName("quc", lang)).toBe("quc");
      expect(languageName("xx", lang)).toBe("xx");
    }
  });

  it("offers every language of the list, and no two suggestions read the same", () => {
    for (const lang of LANGS) {
      const names = languageNames(lang);
      expect(names).toHaveLength(LANGUAGE_CODES.length);
      expect(new Set(names.map(read)).size).toBe(names.length);
      const codes = names.map((name) => languageCode(name, lang));
      expect(new Set(codes)).toEqual(new Set(LANGUAGE_CODES));
      for (const [i, name] of names.entries()) {
        expect(languageName(codes[i] as string, lang)).toBe(name);
      }
    }
  });

  it("tells Akan and Twi apart, which browsers call by one name", () => {
    for (const lang of LANGS) {
      expect(languageCode("Akan", lang)).toBe("ak");
      expect(languageCode("Twi", lang)).toBe("tw");
      expect(read(languageName("ak", lang))).not.toBe(read(languageName("tw", lang)));
      expect(languageCode(languageName("ak", lang), lang)).toBe("ak");
      expect(languageCode(languageName("tw", lang), lang)).toBe("tw");
    }
  });
});

describe("what a language is called, whatever the browser knows", () => {
  /** Every label, for a browser that answers `nameOf`; and that no two read the same. */
  const labelsFor = (locale: string, nameOf: (code: string) => string | undefined) => {
    const labels = languageLabels(locale, nameOf);
    expect([...labels.keys()]).toEqual(LANGUAGE_CODES);
    expect(new Set([...labels.values()].map(read)).size).toBe(LANGUAGE_CODES.length);
    return labels;
  };

  it("uses the browser's name where it has one of its own", () => {
    const labels = labelsFor("es", (code) => ({ es: "español", en: "inglés" })[code]);
    expect(labels.get("es")).toBe("Español");
    expect(labels.get("en")).toBe("Inglés");
  });

  it("gives a language the browser does not name its name from the list, with its code", () => {
    // What Playwright's Chromium does: no name for Tibetan, Navajo, Northern Sami and others.
    const knows: Record<string, string> = { es: "Spanish", ak: "Akan", tw: "Akan" };
    const labels = labelsFor("en", (code) => knows[code]);
    expect(labels.get("es")).toBe("Spanish");
    expect(labels.get("bo")).toBe("Tibetan (bo)");
    expect(labels.get("nv")).toBe("Navajo (nv)");
    expect(labels.get("se")).toBe("Northern Sami (se)");
    expect(labels.get("nah")).toBe("Nahuatl (nah)");
    expect(labels.get("arn")).toBe("Mapudungun (arn)");
    expect(labels.get("guc")).toBe("Wayuunaiki (guc)");
  });

  it("names the three languages added by hand in the language of the page", () => {
    expect(labelsFor("es", () => undefined).get("nah")).toBe("Náhuatl (nah)");
    expect(labelsFor("es", () => undefined).get("arn")).toBe("Mapudungun (arn)");
    expect(labelsFor("pt-PT", () => undefined).get("nah")).toBe("Náuatle (nah)");
    expect(labelsFor("pt-PT", () => undefined).get("guc")).toBe("Wayuunaiki (guc)");
    // Every other language the browser does not name has its English name.
    expect(labelsFor("es", () => undefined).get("bo")).toBe("Tibetan (bo)");
  });

  it("gives two codes with one name their codes, and Twi its own name", () => {
    const labels = labelsFor("en", (code) => ({ ak: "Akan", tw: "Akan", fr: "French" })[code]);
    expect(labels.get("ak")).toBe("Akan (ak)");
    expect(labels.get("tw")).toBe("Twi (tw)");
    expect(labels.get("fr")).toBe("French");
  });

  it("keeps every label apart from every other, for any answers at all", () => {
    labelsFor("en", () => "One name");
    labelsFor("en", (code) => (code < "m" ? "First half" : "Second half"));
    // A name that is another language's whole label.
    const borrowed: Record<string, string> = { aa: "Twi (tw)", ak: "Akan", tw: "Akan" };
    labelsFor("en", (code) => borrowed[code]);
    labelsFor("en", (code) => (code === "aa" ? "Tibetan (bo)" : undefined));
    // What this machine's own data says, in the four languages names are read in.
    for (const locale of ["en", "es", "pt-PT", "pt"]) {
      const display = new Intl.DisplayNames([locale], { type: "language", fallback: "none" });
      labelsFor(locale, (code) => display.of(code));
    }
  });
});

describe("a language by its code", () => {
  it("reads what was typed as a code, written as the server takes one", () => {
    expect(asLanguageCode("quc")).toBe("quc");
    expect(asLanguageCode(" Quc ")).toBe("quc");
    expect(asLanguageCode("pt-br")).toBe("pt-BR");
    expect(asLanguageCode("PT-BR")).toBe("pt-BR");
    expect(asLanguageCode("nah")).toBe("nah");
    for (const text of ["quc", "Quc", "pt-br", "zh", "ES"]) {
      expect(LanguageCode.safeParse(asLanguageCode(text)).success, text).toBe(true);
    }
  });

  it("answers null for what has not the form of a code", () => {
    for (const text of [
      "",
      " ",
      "q",
      "quch",
      "Klingon",
      "es, en",
      "pt-",
      "pt-BRA",
      "pt_BR",
      "e5",
    ]) {
      expect(asLanguageCode(text), text).toBeNull();
    }
  });

  it("says what has the form of a code as the server does", () => {
    for (const code of ["es", "nah", "pt-BR", "ES", "Nah", "pt-br", "english", "", "e", "es-"]) {
      expect(isLanguageCode(code), code).toBe(LanguageCode.safeParse(code).success);
    }
  });

  it("reads the older form's line of text: the codes the server would take, each once", () => {
    expect(languagesTyped("en, es")).toEqual(["en", "es"]);
    expect(languagesTyped("es en,pt-BR  nah")).toEqual(["es", "en", "pt-BR", "nah"]);
    expect(languagesTyped(" es, es ,EN, english, fr,")).toEqual(["es", "fr"]);
    expect(languagesTyped("")).toEqual([]);
    expect(languagesTyped("Spanish and English")).toEqual(["and"]);
  });
});
