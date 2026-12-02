import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { elo2027 } from "./conferences/elo2027";
import { ConferenceConfig } from "./config";
import { bioOverLimit, entryLinkProblem } from "./entry";
import { EntryInput } from "./inputs";
import { LIMITS } from "./limits";

/*
 * What a proposal holds about each of its people (spec 05, §1.4): what its link may be, and
 * how long its bio.
 */

describe("the link of a person's entry", () => {
  it("takes one whole https address", () => {
    for (const link of [
      "https://example.org",
      "https://example.org/",
      "https://www.example.org/portfolio/2027?lang=es#obra",
      "https://ana-perez.example.co/~ana/obra.html",
      "https://sub.dominio.example.com:8443/a/b",
      "HTTPS://Example.ORG/Portfolio",
      "https://xn--espaa-rta.example/obra",
      "https://españa.example/obra",
    ]) {
      expect(entryLinkProblem(link), link).toBeNull();
    }
  });

  it("refuses what is not one https address: another scheme, no scheme, two addresses, spaces", () => {
    for (const link of [
      "",
      "example.org",
      "www.example.org/portfolio",
      "http://example.org",
      "ftp://example.org/file",
      "mailto:ana@example.org",
      "javascript:alert(1)",
      "data:text/html,<p>hi</p>",
      "https:example.org",
      "https:/example.org",
      "//example.org",
      "https://",
      "https://example.org https://example.com",
      "https://example.org/a b",
      " https://example.org",
      "https://example.org\n",
      "https://example.org\\@evil.example",
      "https://example.org/\u0000",
      "https://example.org/\u200B",
      "https://exa\u202Emple.org/",
      "see https://example.org",
      // What no browser reads as an address at all.
      "https://example.123/",
      "https://exa mple.org/",
      "https://[not-a-host]/",
    ]) {
      expect(entryLinkProblem(link), JSON.stringify(link)).toBe("not_https");
    }
  });

  it("refuses a user name or a password in the address", () => {
    for (const link of [
      "https://ana@example.org",
      "https://ana:secret@example.org/",
      "https://elo.example.org@evil.example/login",
      "https://@example.org/",
      "https://:@example.org/",
      "https://example.org%40evil.example@example.com/",
    ]) {
      expect(entryLinkProblem(link), link).toBe("credentials");
    }
    // An at sign after the host is part of the page's own address.
    expect(entryLinkProblem("https://social.example/@ana")).toBeNull();
    expect(entryLinkProblem("https://example.org/?to=ana@example.org")).toBeNull();
  });

  it("refuses a host that is no name on the web: one word, or numbers", () => {
    for (const link of [
      "https://localhost",
      "https://localhost:8080/admin",
      "https://intranet/portfolio",
      "https://10.0.0.1/",
      "https://127.0.0.1:8443/",
      "https://0x7f.1/",
      "https://2130706433/",
      "https://[::1]/",
      "https://[2001:db8::1]/a",
      "https://example.org./",
    ]) {
      expect(entryLinkProblem(link), link).toBe("host");
    }
  });

  it("refuses one that is longer than the limit, whatever it is", () => {
    const long = `https://example.org/${"a".repeat(LIMITS.link)}`;
    expect(entryLinkProblem(long)).toBe("too_long");
    expect(entryLinkProblem(long.slice(0, LIMITS.link))).toBeNull();
    expect(entryLinkProblem("x".repeat(LIMITS.link + 1))).toBe("too_long");
  });

  it("whatever it takes is an address a browser reads as https, on a named host, with nobody's name in it", () => {
    // Any text at all, and texts made to look like addresses: what passes parses as a URL
    // with the https scheme, a dotted host and no user name or password.
    const hosts = fc.constantFrom("example.org", "a.b.example", "localhost", "10.0.0.1", "[::1]");
    const made = fc
      .tuple(
        fc.constantFrom("https://", "http://", "HTTPS://", "https:", "javascript:", ""),
        fc.constantFrom("", "ana@", "ana:pw@", "@"),
        hosts,
        fc.constantFrom("", ":8443", ":x"),
        fc.constantFrom("", "/", "/a/b?c=d#e", "/@ana", " /a", "\\a"),
      )
      .map((parts) => parts.join(""));
    fc.assert(
      fc.property(fc.oneof(fc.string(), made), (link) => {
        if (entryLinkProblem(link) !== null) return;
        const url = new URL(link);
        expect(url.protocol).toBe("https:");
        expect(url.username).toBe("");
        expect(url.password).toBe("");
        expect(url.hostname).toMatch(/\.[a-z]/);
        expect(link).not.toMatch(/\s/);
        expect(link.length).toBeLessThanOrEqual(LIMITS.link);
      }),
      { numRuns: 2000 },
    );
  });
});

describe("the length of a person's bio", () => {
  const config = ConferenceConfig.parse(elo2027);
  const words = (n: number) => Array.from({ length: n }, (_, i) => `palabra${i}`).join(" ");

  it("follows the conference's rule, counted in words as the app counts them", () => {
    const max = config.rules.bio?.maxWords ?? 0;
    expect(max).toBeGreaterThan(0);
    expect(bioOverLimit(config, "es", words(max))).toBeNull();
    expect(bioOverLimit(config, "es", `${words(max)}, y una más.`)).toEqual({
      count: max + 3,
      max,
    });
    // Punctuation and line breaks are no words.
    expect(bioOverLimit(config, "en", `${words(max - 1)}\n\n— … (¡!)\n\n${words(1)}`)).toBeNull();
    expect(bioOverLimit(config, "es", null)).toBeNull();
    expect(bioOverLimit(config, "es", "")).toBeNull();
  });

  it("has no limit where the conference has no rule for bios", () => {
    const without = { rules: { ...config.rules, bio: undefined } };
    expect(bioOverLimit(without, "es", words(5000))).toBeNull();
  });
});

describe("the input of an entry's save", () => {
  const entry = {
    version: 3,
    name: "Ana Lucía Pérez",
    affiliation: "Universidad Ficticia",
    bio: "Escribe poesía digital.\n\nVive en Barranquilla.",
    link: "https://ana.example/obra",
  };

  it("takes a whole entry, and one with everything but the name taken away", () => {
    expect(EntryInput.parse(entry)).toEqual(entry);
    const bare = { version: 1, name: "Ana", affiliation: null, bio: null, link: null };
    expect(EntryInput.parse(bare)).toEqual(bare);
    // A link is taken without the spaces around it.
    expect(EntryInput.parse({ ...entry, link: "  https://ana.example/obra " }).link).toBe(
      "https://ana.example/obra",
    );
  });

  it("refuses an entry without a name, with a name of two lines or of hidden characters, and any part left out", () => {
    for (const bad of [
      { ...entry, name: "" },
      { ...entry, name: "   " },
      { ...entry, name: null },
      { ...entry, name: "Ana\nPérez" },
      { ...entry, name: "Ana\u200BPérez" },
      { ...entry, name: "—" },
      { ...entry, name: "A".repeat(LIMITS.name + 1) },
      { ...entry, affiliation: "" },
      { ...entry, affiliation: "U\u202Eniversidad" },
      { ...entry, affiliation: "U".repeat(LIMITS.affiliation + 1) },
      { ...entry, bio: "b".repeat(LIMITS.bio + 1) },
      { ...entry, bio: "A bio with a \u0000 in it" },
      { ...entry, link: "" },
      { ...entry, link: "ana.example/obra" },
      { ...entry, link: "http://ana.example/obra" },
      { ...entry, link: "https://ana:pw@ana.example/obra" },
      { ...entry, link: "https://localhost/obra" },
      { ...entry, link: ["https://ana.example/obra"] },
      { ...entry, version: 0 },
      { name: entry.name, affiliation: null, bio: null, link: null },
      { version: 1, name: entry.name, affiliation: null, bio: null },
      { version: 1, name: entry.name, bio: null, link: null },
      { version: 1, name: entry.name, affiliation: null, link: null },
    ]) {
      expect(EntryInput.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("refuses whatever it does not know: nothing in it can name a person, a proposal or who saved it", () => {
    for (const extra of [
      { personId: "00000000-0000-4000-8000-000000000001" },
      { email: "ana@example.org" },
      { savedByPersonId: "00000000-0000-4000-8000-000000000001" },
      { status: "confirmed" },
      { role: "lead" },
      { bios: { es: "x" } },
    ]) {
      expect(EntryInput.safeParse({ ...entry, ...extra }).success, JSON.stringify(extra)).toBe(
        false,
      );
    }
  });
});
