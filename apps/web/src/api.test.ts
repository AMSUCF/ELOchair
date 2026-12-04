import { describe, expect, it } from "vitest";
import { siteLanguageHeader } from "./api";

/*
 * Every request says which language its page is shown in (the user tests of 2026-12-04,
 * problem 1): the server remembers it when a person signs in, accepts or confirms an
 * invitation, or saves their profile, and writes their mail in it.
 */
describe("the language a request says its page is in", () => {
  it("is the first part of the page's address, where that is a language of the site", () => {
    expect(siteLanguageHeader("/es/me")).toEqual({ "x-site-language": "es" });
    expect(siteLanguageHeader("/pt/")).toEqual({ "x-site-language": "pt" });
    expect(siteLanguageHeader("/en/c/elo2027/submit")).toEqual({ "x-site-language": "en" });
    expect(siteLanguageHeader("/en")).toEqual({ "x-site-language": "en" });
  });

  it("is not said where the address names none: the server then remembers nothing", () => {
    for (const path of ["/", "", "/fr/me", "/english/me", "/ES/me", "/api/me"]) {
      expect(siteLanguageHeader(path), path).toEqual({});
    }
    // Outside a browser there is no address to read.
    expect(siteLanguageHeader()).toEqual({});
  });
});
