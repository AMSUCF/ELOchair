import { describe, expect, it } from "vitest";
import {
  bioWords,
  type EntryForm,
  entryChanged,
  entryFormOf,
  entryProblems,
  entryRefusals,
  entryScope,
  entryValuesOf,
  entryVersion,
  unsavedOfEntry,
  withUnsavedEntry,
} from "./entryForm";

/*
 * The form of a person's entry on a proposal (spec 05, §1.4): what it sends, what the page
 * says is wrong before it sends anything, and what the browser keeps of unsaved text.
 */

const saved: EntryForm = {
  name: "Ana Lucía Pérez",
  affiliation: "Universidad Ficticia",
  bio: "Escribe poesía digital.",
  link: "https://ana.example/obra",
};
const rules = (maxWords?: number) => ({
  rules: { presenterCap: null, ...(maxWords ? { bio: { requested: true, maxWords } } : {}) },
});
const words = (n: number) => Array.from({ length: n }, (_, i) => `palabra${i}`).join(" ");
/** A left-to-right mark, as pasting a name often brings along. */
const LRM = String.fromCharCode(0x200e);

describe("what a save sends", () => {
  it("is the entry as it is saved, for a form nobody has touched", () => {
    const form = entryFormOf({
      displayName: saved.name,
      affiliation: saved.affiliation,
      bio: saved.bio,
      link: saved.link,
    });
    expect(form).toEqual(saved);
    expect(entryValuesOf(form)).toEqual(saved);
    expect(entryChanged(saved, form)).toBe(false);
    // An entry with nothing in it: empty fields, sent as nothing.
    const empty = entryFormOf({ displayName: null, affiliation: null, bio: null, link: null });
    expect(empty).toEqual({ name: "", affiliation: "", bio: "", link: "" });
    expect(entryValuesOf(empty)).toEqual({ name: "", affiliation: null, bio: null, link: null });
  });

  it("loses the spaces around each value, and what nobody can see in a name", () => {
    const typed: EntryForm = {
      name: `  Ana Lucía Pérez${LRM} `,
      affiliation: `${LRM}  `,
      bio: "\n\nEscribe poesía digital.\n\nVive en Barranquilla.\n ",
      link: " https://ana.example/obra  ",
    };
    expect(entryValuesOf(typed)).toEqual({
      name: "Ana Lucía Pérez",
      affiliation: null,
      bio: "Escribe poesía digital.\n\nVive en Barranquilla.",
      link: "https://ana.example/obra",
    });
  });

  it("there is something to save only when a value would change", () => {
    expect(entryChanged(saved, { ...saved, bio: `${saved.bio}\n` })).toBe(false);
    expect(entryChanged(saved, { ...saved, name: ` ${saved.name} ` })).toBe(false);
    expect(entryChanged(saved, { ...saved, bio: `${saved.bio} Y más.` })).toBe(true);
    expect(entryChanged(saved, { ...saved, link: "" })).toBe(true);
    expect(entryChanged(saved, { ...saved, affiliation: "Otra" })).toBe(true);
  });
});

describe("what the page says is wrong before it sends anything", () => {
  it("nothing, for an entry that can be saved", () => {
    expect(entryProblems(saved, { ...saved, bio: words(300) }, rules(300), "es")).toEqual([]);
    expect(entryProblems(saved, { ...saved, link: "", affiliation: "" }, rules(300), "es")).toEqual(
      [],
    );
    expect(entryProblems(saved, { ...saved, bio: words(5000) }, rules(), "es")).toEqual([]);
  });

  it("a name that is missing, a bio over the conference's limit, a link that is no https address", () => {
    expect(
      entryProblems(
        saved,
        { name: "  ", affiliation: "", bio: words(301), link: "ana.example/obra" },
        rules(300),
        "es",
      ),
    ).toEqual([
      { field: "name", code: "required" },
      { field: "bio", code: "too_many_words", count: 301, max: 300 },
      { field: "link", code: "not_https" },
    ]);
    const link = (value: string) =>
      entryProblems(saved, { ...saved, link: value }, rules(300), "es");
    expect(link("https://ana:pw@ana.example/")).toEqual([{ field: "link", code: "credentials" }]);
    expect(link("https://localhost/obra")).toEqual([{ field: "link", code: "host" }]);
    expect(link(`https://ana.example/${"a".repeat(500)}`)).toEqual([
      { field: "link", code: "too_long" },
    ]);
  });

  it("a bio that was over the limit already keeps nothing else from being saved, until it is written again", () => {
    const long = { ...saved, bio: words(320) };
    // The name and the link beside it change: nothing is wrong.
    expect(
      entryProblems(
        long,
        { ...long, name: "Ana", link: "https://ana.example/nueva" },
        rules(300),
        "es",
      ),
    ).toEqual([]);
    // Written again and still over it.
    expect(entryProblems(long, { ...long, bio: words(310) }, rules(300), "es")).toEqual([
      { field: "bio", code: "too_many_words", count: 310, max: 300 },
    ]);
    expect(entryProblems(long, { ...long, bio: words(300) }, rules(300), "es")).toEqual([]);
  });

  it("counts a bio's words as the server does, without the spaces around it", () => {
    expect(bioWords("  una, dos — tres.\n\n(¡cuatro!)  ", "es")).toBe(4);
    expect(bioWords("", "es")).toBe(0);
  });
});

describe("what the server refused, by field", () => {
  it("keeps the issues about the entry's own values, each at its field", () => {
    const issues = [
      { path: "bio", code: "too_many_words", params: { count: 301, max: 300 } },
      { path: "link", code: "" },
      { path: "version", code: "" },
      { path: "contributions", code: "contributor_name_missing" },
    ];
    expect(entryRefusals(issues).map((r) => [r.field, r.issue.code])).toEqual([
      ["bio", "too_many_words"],
      ["link", ""],
    ]);
    expect(entryRefusals([])).toEqual([]);
  });
});

describe("unsaved text, kept in this browser", () => {
  it("is kept by the proposal and the person the entry is about", () => {
    expect(entryScope("s1", "p1")).toBe("entry:s1:p1");
    expect(entryScope("s1", "p2")).not.toBe(entryScope("s1", "p1"));
  });

  it("holds only what was typed: the fields that differ from the saved entry, and never the entry itself", () => {
    expect(unsavedOfEntry(saved, saved)).toEqual({});
    const typed = { ...saved, bio: "Una biografía nueva, a medias", link: "" };
    expect(unsavedOfEntry(saved, typed)).toEqual({
      bio: "Una biografía nueva, a medias",
      link: "",
    });
    // Nothing of what is saved about the person is in what is kept.
    expect(JSON.stringify(unsavedOfEntry(saved, typed))).not.toContain(saved.name);
    expect(JSON.stringify(unsavedOfEntry(saved, typed))).not.toContain(saved.affiliation);
  });

  it("comes back onto the saved entry: text for one of the four fields, and nothing else that was stored", () => {
    expect(withUnsavedEntry(saved, { bio: "A medias", link: "" })).toEqual({
      ...saved,
      bio: "A medias",
      link: "",
    });
    // Tampered with, of the wrong kind, for a field there is not, or longer than a field takes.
    expect(
      withUnsavedEntry(saved, {
        name: 7,
        affiliation: null,
        bio: ["x"],
        link: true,
        email: "x@example.org",
        savedBy: "someone",
      }),
    ).toEqual(saved);
    expect(withUnsavedEntry(saved, { name: "N".repeat(201), bio: "b".repeat(5001) })).toEqual(
      saved,
    );
    expect(withUnsavedEntry(saved, { name: "N".repeat(200) }).name).toHaveLength(200);
  });

  it("knows which save of the entry it was typed on", () => {
    expect(entryVersion({ savedAt: null })).toBe(0);
    expect(entryVersion({ savedAt: "2027-02-02T09:00:00.000Z" })).toBe(
      Date.parse("2027-02-02T09:00:00.000Z"),
    );
    expect(entryVersion({ savedAt: "not a time" })).toBe(0);
    expect(entryVersion({ savedAt: "2027-02-02T09:00:00.000Z" })).not.toBe(
      entryVersion({ savedAt: "2027-02-02T09:00:01.000Z" }),
    );
  });
});
