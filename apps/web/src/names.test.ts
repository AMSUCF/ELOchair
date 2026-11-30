import { ProfileInput } from "@elochair/schema";
import { describe, expect, it } from "vitest";
import { LANGS } from "./i18n";
import {
  COUNTRY_CODES,
  countryCode,
  countryName,
  countryNames,
  LANGUAGE_CODES,
  languageCode,
  languageName,
  languageNames,
  startsAnotherLanguage,
} from "./names";

/** A profile the server takes, to ask it about one country or one list of languages. */
const profile = { displayName: "Ana", affiliation: null, pronouns: null, orcid: null, bios: {} };

describe("the two lists of codes", () => {
  it("has ISO 3166-1's 249 countries, each once, and the server takes every one", () => {
    expect(COUNTRY_CODES).toHaveLength(249);
    expect(new Set(COUNTRY_CODES).size).toBe(249);
    for (const country of COUNTRY_CODES) {
      expect(ProfileInput.safeParse({ ...profile, country, languages: [] }).success, country).toBe(
        true,
      );
    }
    // The United Kingdom is GB there, and Kosovo's XK is not one of its codes.
    expect(COUNTRY_CODES).toContain("GB");
    expect(COUNTRY_CODES).not.toContain("UK");
    expect(COUNTRY_CODES).not.toContain("XK");
  });

  it("has ISO 639-1's 183 languages, each once, and the server takes every one", () => {
    expect(LANGUAGE_CODES).toHaveLength(183);
    expect(new Set(LANGUAGE_CODES).size).toBe(183);
    for (const code of LANGUAGE_CODES) {
      expect(code).toMatch(/^[a-z]{2}$/);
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

  it("answers null for text that is no country's name", () => {
    for (const lang of LANGS) {
      for (const text of ["", "   ", "Atlantis", "Colomb", "Colombia and more", "U", "USA"]) {
        expect(countryCode(text, lang), text).toBeNull();
      }
    }
  });

  it("takes a code typed as it is stored, and only so", () => {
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
      expect(names).toHaveLength(249);
      expect(new Set(names).size).toBe(249);
      const codes = names.map((name) => countryCode(name, lang));
      expect(new Set(codes).size).toBe(249);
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

  it("answers null for text that is no language's name, a code included", () => {
    for (const lang of LANGS) {
      for (const text of ["", "  ", "Klingon", "Spani", "es", "en", "pt-BR"]) {
        expect(languageCode(text, lang), text).toBeNull();
      }
    }
  });

  it("shows a stored code that is not in the list as the code itself", () => {
    for (const lang of LANGS) {
      expect(languageName("pt-BR", lang)).toBe("pt-BR");
      expect(languageName("nah", lang)).toBe("nah");
      expect(languageName("xx", lang)).toBe("xx");
    }
  });

  it("suggests each name once, and every name leads to a language that shows as it", () => {
    for (const lang of LANGS) {
      const names = languageNames(lang);
      expect(new Set(names).size).toBe(names.length);
      // Nearly every code has a name of its own. (Where two share one, it is suggested once.)
      expect(names.length).toBeGreaterThan(170);
      for (const name of names) {
        const code = languageCode(name, lang);
        expect(LANGUAGE_CODES, name).toContain(code);
        expect(languageName(code as string, lang)).toBe(name);
      }
      for (const wanted of ["en", "es", "pt", "fr", "qu", "gn", "ay"]) {
        expect(names).toContain(languageName(wanted, lang));
      }
    }
  });

  it("says when a name is also the beginning of another", () => {
    expect(startsAnotherLanguage("Malay", "en")).toBe(true);
    expect(startsAnotherLanguage("malay", "en")).toBe(true);
    expect(startsAnotherLanguage("Malayalam", "en")).toBe(false);
    expect(startsAnotherLanguage("Spanish", "en")).toBe(false);
    expect(startsAnotherLanguage("Español", "es")).toBe(false);
    expect(startsAnotherLanguage("Português", "pt")).toBe(false);
    // A name of another language that the page's language goes on from, or its own does.
    expect(startsAnotherLanguage("Portugues", "en")).toBe(true);
    expect(startsAnotherLanguage("turco", "en")).toBe(true);
  });
});
