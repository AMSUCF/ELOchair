import { describe, expect, it } from "vitest";
import { localize, localizeWithLang, searchFold } from "./text";

describe("localize", () => {
  it("prefers the exact language, then the bare language, then a regional variant", () => {
    expect(localize({ en: "Hello", "pt-BR": "Olá" }, "pt")).toBe("Olá");
    expect(localize({ en: "Hello", pt: "Olá" }, "pt-BR")).toBe("Olá");
    expect(localize({ en: "Hello", es: "Hola" }, "pt")).toBe("Hello");
  });

  it("reports which language it used, for lang attributes on fallback text", () => {
    expect(localizeWithLang({ en: "Hello" }, "es")).toEqual({ text: "Hello", lang: "en" });
    expect(localizeWithLang({ es: "Hola", en: "Hello" }, "es")).toEqual({
      text: "Hola",
      lang: "es",
    });
  });
});

describe("searchFold", () => {
  const finds = (typed: string, title: string) => searchFold(title).includes(searchFold(typed));

  it("ignores accents and capitals, in English, Spanish and Portuguese", () => {
    expect(finds("ecras", "Leitura para ecr\u00E3s cansados")).toBe(true);
    expect(finds("LEITURA", "Leitura para ecr\u00E3s cansados")).toBe(true);
    expect(finds("ECR\u00C3S", "leitura para ecras")).toBe(true);
    expect(finds("poesia", "Poes\u00EDa electr\u00F3nica en el Caribe")).toBe(true);
    expect(finds("ELECTRONICA", "Poes\u00EDa electr\u00F3nica en el Caribe")).toBe(true);
    expect(finds("nino", "El ni\u00F1o y la m\u00E1quina")).toBe(true);
    expect(finds("atencao", "Ecologias da aten\u00E7\u00E3o")).toBe(true);
    expect(finds("naive", "A na\u00EFve reader")).toBe(true);
    // An accent typed is ignored as well: both sides are folded.
    expect(finds("ecr\u00E1s", "Leitura para ecr\u00E3s cansados")).toBe(true);
    // A title written with separate accents (as some keyboards and pastes do) is found too.
    expect(finds("ecras", "Leitura para ecra\u0303s")).toBe(true);
  });

  it("still tells different words apart", () => {
    expect(finds("ecran", "Leitura para ecr\u00E3s cansados")).toBe(false);
    expect(finds("bots", "Boats and readers")).toBe(false);
  });
});
