import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { elo2027 } from "./conferences/elo2027";
import { ConferenceConfig } from "./config";
import { bioOverLimit, entryLinkProblem, entryRevision } from "./entry";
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
    base: 7,
    name: "Ana Lucía Pérez",
    affiliation: "Universidad Ficticia",
    bio: "Escribe poesía digital.\n\nVive en Barranquilla.",
    link: "https://ana.example/obra",
  };

  it("takes a whole entry, and one with everything but the name taken away", () => {
    expect(EntryInput.parse(entry)).toEqual(entry);
    const bare = { version: 1, base: 0, name: "Ana", affiliation: null, bio: null, link: null };
    // The base is any whole number a revision can be.
    expect(EntryInput.parse({ ...bare, base: Number.MAX_SAFE_INTEGER }).base).toBe(
      Number.MAX_SAFE_INTEGER,
    );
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
      { base: 0, name: entry.name, affiliation: null, bio: null, link: null },
      { version: 1, base: 0, name: entry.name, affiliation: null, bio: null },
      { version: 1, base: 0, name: entry.name, bio: null, link: null },
      { version: 1, base: 0, name: entry.name, affiliation: null, link: null },
      // A save says which saved entry it was typed on: a whole number, and never left out.
      { version: 1, name: entry.name, affiliation: null, bio: null, link: null },
      { ...entry, base: null },
      { ...entry, base: -1 },
      { ...entry, base: 1.5 },
      { ...entry, base: "7" },
      { ...entry, base: 2 ** 53 },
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

describe("which saved entry an entry is (entryRevision)", () => {
  const entry = {
    name: "Ana Lucía Pérez",
    affiliation: "Universidad Ficticia",
    bio: "Escribe poesía digital.\n\nVive en Barranquilla.",
    link: "https://ana.example/obra",
  };
  const text = fc.option(fc.string({ maxLength: 40 }), { nil: null });
  const anEntry = fc.record({ name: text, affiliation: text, bio: text, link: text });
  const blank = (v: string | null) => (v?.trim() ? v : null);

  it("is a whole number a save can carry, the same for the same four values wherever it is worked out", () => {
    const revision = entryRevision(entry);
    expect(Number.isSafeInteger(revision) && revision >= 0).toBe(true);
    expect(entryRevision({ ...entry })).toBe(revision);
    // Pinned: a page that was loaded before a new version of the server went out names its
    // base as that server works it out. Another way of working it out would have every such
    // page refused as stale once (which loses nothing), and is a change to make knowingly.
    expect(revision).toBe(7981941465609228);
    expect(entryRevision(null)).toBe(4088562090185356);
    expect(EntryInput.shape.base.safeParse(revision).success).toBe(true);
    // Who saved it and when, and anything else beside the four values, is no part of it.
    expect(
      entryRevision({
        ...entry,
        savedAt: "2027-02-01T12:00:00.000Z",
        savedByPersonId: "x",
      } as never),
    ).toBe(revision);
  });

  it("is another as soon as one of the four values is another, by so much as a letter or a space inside it", () => {
    const revision = entryRevision(entry);
    for (const other of [
      { ...entry, name: "Ana Lucia Pérez" },
      { ...entry, affiliation: "Universidad Ficticia." },
      { ...entry, affiliation: null },
      { ...entry, bio: "Escribe poesía digital.\nVive en Barranquilla." },
      { ...entry, bio: null },
      { ...entry, link: "https://ana.example/obras" },
      { ...entry, link: null },
      // A value moved to another field is another entry.
      { ...entry, affiliation: entry.bio, bio: entry.affiliation },
      { name: entry.affiliation, affiliation: entry.name, bio: entry.bio, link: entry.link },
    ]) {
      expect(entryRevision(other), JSON.stringify(other)).not.toBe(revision);
    }
  });

  it("takes a value that is missing, empty or all spaces for no value, and nobody's entry for the entry with no values", () => {
    const none = entryRevision(null);
    for (const empty of [
      undefined,
      {},
      { name: null, affiliation: null, bio: null, link: null },
      { name: "", affiliation: "  ", bio: "\n", link: undefined },
    ]) {
      expect(entryRevision(empty), JSON.stringify(empty)).toBe(none);
    }
    expect(entryRevision({ ...entry, affiliation: "" })).toBe(
      entryRevision({ ...entry, affiliation: null }),
    );
  });

  it("generated: two entries have one revision exactly when their four values are the same", () => {
    fc.assert(
      fc.property(anEntry, anEntry, (a, b) => {
        const same = (["name", "affiliation", "bio", "link"] as const).every(
          (k) => blank(a[k]) === blank(b[k]),
        );
        const [ra, rb] = [entryRevision(a), entryRevision(b)];
        expect(Number.isSafeInteger(ra) && ra >= 0).toBe(true);
        expect(ra === rb).toBe(same);
      }),
      { numRuns: 2000 },
    );
  });
});
