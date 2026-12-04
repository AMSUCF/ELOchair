import { describe, expect, it } from "vitest";
import {
  ALIAS,
  aliasConflicts,
  isReservedSegment,
  RESERVED_SEGMENTS,
  visitorLanguage,
} from "./aliases";
import * as conferences from "./conferences";
import { ConferenceConfig, readStoredConfig } from "./config";

/*
 * A conference's short addresses (`aliases`): what a configuration may list, what the
 * conferences there are hold against it, and the language a visitor is taken to.
 */
const base = conferences.elo2026;
const withAliases = (aliases: unknown, slug = "made-up-meeting") =>
  ConferenceConfig.safeParse({ ...base, slug, aliases });
const refusals = (aliases: unknown, slug?: string) => {
  const parsed = withAliases(aliases, slug);
  return parsed.success
    ? []
    : parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        code: i.code === "custom" ? (i.params as { code?: string } | undefined)?.code : i.code,
      }));
};

describe("what a configuration may list as short addresses", () => {
  it("none by default, and ELO 2027's own is elo27, beside a slug that stays elo2027", () => {
    expect(ConferenceConfig.parse(base).aliases).toEqual([]);
    const elo2027 = ConferenceConfig.parse(conferences.elo2027);
    expect(elo2027.slug).toBe("elo2027");
    expect(elo2027.aliases).toEqual(["elo27"]);
  });

  it("takes machine keys, a few of them", () => {
    expect(refusals(["mm31", "made_up"])).toEqual([]);
    for (const bad of ["ELO27", "elo-27", "27elo", "elo 27", "elo27/", "", "é"]) {
      expect(refusals([bad]).length, bad).toBeGreaterThan(0);
      expect(ALIAS.test(bad), bad).toBe(false);
    }
    expect(refusals(["a", "b", "c", "d", "e", "f"]).length).toBeGreaterThan(0);
  });

  it("refuses a word the app keeps for its own addresses", () => {
    for (const word of [
      "en",
      "es",
      "pt",
      "api",
      "assets",
      "healthz",
      "c",
      "s",
      "me",
      "my",
      "mail",
    ]) {
      expect(isReservedSegment(word), word).toBe(true);
      expect(refusals([word]), word).toEqual([{ path: "aliases.0", code: "alias_reserved" }]);
    }
    // Every reserved word that could be written as a short address at all is refused as one.
    for (const word of RESERVED_SEGMENTS.filter((w) => ALIAS.test(w))) {
      expect(refusals(["fine", word]), word).toEqual([
        { path: "aliases.1", code: "alias_reserved" },
      ]);
    }
  });

  it("refuses a name listed twice, and the conference's own slug", () => {
    expect(refusals(["mm31", "other", "mm31"])).toEqual([
      { path: "aliases.2", code: "alias_taken" },
    ]);
    expect(refusals(["meeting"], "meeting")).toEqual([
      { path: "aliases.0", code: "alias_is_slug" },
    ]);
  });
});

describe("what the conferences there are hold against a short address", () => {
  const others = [
    { slug: "elo2027", aliases: ["elo27"] },
    { slug: "sandbox", aliases: [] },
    { slug: "older" },
  ];

  it("refuses another conference's short address, and any conference's slug", () => {
    expect(aliasConflicts({ slug: "new", aliases: ["fine", "elo27", "sandbox"] }, others)).toEqual([
      { index: 1, alias: "elo27", code: "alias_taken" },
      { index: 2, alias: "sandbox", code: "alias_is_slug" },
    ]);
    expect(aliasConflicts({ slug: "new", aliases: ["older"] }, others)).toEqual([
      { index: 0, alias: "older", code: "alias_is_slug" },
    ]);
  });

  it("holds nothing of a conference against itself, as it is stored", () => {
    expect(aliasConflicts({ slug: "elo2027", aliases: ["elo27", "e27"] }, others)).toEqual([]);
    expect(aliasConflicts({ slug: "new", aliases: [] }, others)).toEqual([]);
    expect(aliasConflicts({ slug: "new" }, others)).toEqual([]);
  });
});

describe("the language a visitor is taken to from a short address", () => {
  it("is the first language of the site their browser asks for, best first", () => {
    expect(visitorLanguage("es-CO,es;q=0.9,en;q=0.8", "en")).toBe("es");
    expect(visitorLanguage("pt-BR", "en")).toBe("pt");
    expect(visitorLanguage("en-US,en;q=0.9", "es")).toBe("en");
    // By weight, whatever the order they are written in; a language asked for with 0 is not.
    expect(visitorLanguage("en;q=0.2, pt;q=0.9, es;q=0.5", "en")).toBe("pt");
    expect(visitorLanguage("es;q=0, en;q=0.1", "pt")).toBe("en");
    expect(visitorLanguage("fr-FR,fr;q=0.9,de;q=0.8,es;q=0.1", "en")).toBe("es");
  });

  it("falls back to the conference's main language, then to English", () => {
    expect(visitorLanguage("fr-FR,de;q=0.8", "es")).toBe("es");
    expect(visitorLanguage(undefined, "pt-BR")).toBe("pt");
    expect(visitorLanguage("", "es")).toBe("es");
    expect(visitorLanguage("*", "es")).toBe("es");
    expect(visitorLanguage("nonsense;;q=x", "fr")).toBe("en");
    expect(visitorLanguage(null, "nah")).toBe("en");
  });
});

describe("a version of the app from before short addresses", () => {
  it("reads a stored configuration that has what it does not know at its top, and leaves it out", () => {
    // The top of a configuration is read leniently by every version (unknown keys are left
    // out, not refused): this one does it for a key a later version might add, as the version
    // before this one does for `aliases`. (Tried against the parser on main too: the pull
    // request says how.)
    const stored = { ...ConferenceConfig.parse(conferences.elo2027), somethingLater: ["x"] };
    const read = readStoredConfig(stored);
    expect(read).not.toHaveProperty("somethingLater");
    expect(read.aliases).toEqual(["elo27"]);
  });
});
