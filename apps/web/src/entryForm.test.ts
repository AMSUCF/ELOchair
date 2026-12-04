import { entryRevision } from "@elochair/schema/pure";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ACCOUNT_PARTS,
  afterSaving,
  afterTyping,
  BIO_PREVIEW,
  bioPreview,
  bioWords,
  draftFrom,
  ENTRY_FIELDS,
  type EntryDraft,
  type EntryField,
  type EntryForm,
  entryChanged,
  entryConflict,
  entryFormOf,
  entryProblems,
  entryRefusals,
  entryScope,
  entryTextsToEnd,
  entryValuesOf,
  formWith,
  fromAccount,
  keepingTyped,
  keptEntryPeople,
  keptOf,
  NOTHING_TYPED,
  revisionOf,
} from "./entryForm";
import { forgetPerson, openUnsaved, type Store } from "./unsaved";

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

/** localStorage as a Map: what every tab of one browser shares. */
class MemoryStore implements Store {
  readonly items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  /** Everything it holds, keys and values, as one text. */
  get whole() {
    return JSON.stringify([...this.items]);
  }
}

const OWNER = "0b7c5a52-0000-4000-8000-000000000001";
const OTHER = "0b7c5a52-0000-4000-8000-000000000002";
const PROPOSAL = "5ub00000-0000-4000-8000-000000000001";
const LEO = "0b7c5a52-0000-4000-8000-000000000003";

/**
 * A person's card as the page keeps it (PersonEntry in entries.tsx), without the page: it
 * opens on what the browser kept, writes what is typed and not saved as the page does (keptOf,
 * as soon as it is drawn and after every change), and is told when the entry is saved again
 * somewhere else. Nothing here decides anything: every rule is entryForm.ts's own.
 */
function card(store: Store, saved: EntryForm, viewer = OWNER, person = LEO) {
  const buffer = openUnsaved(store, viewer, entryScope(PROPOSAL, person));
  let entry = saved;
  let draft: EntryDraft = draftFrom(buffer.found, entry) ?? NOTHING_TYPED;
  const write = () => {
    const kept = keptOf(draft, entry);
    buffer.write(kept.version, kept.values);
  };
  write();
  return {
    get draft() {
      return draft;
    },
    get form() {
      return formWith(entry, draft.typed);
    },
    /** The entry the page shows as saved. */
    get shown() {
      return entry;
    },
    /** The card says the entry was saved again, and "Save" sends nothing. */
    get asks() {
      return entryConflict(draft, entry);
    },
    get canSave() {
      return entryChanged(entry, formWith(entry, draft.typed)) && !entryConflict(draft, entry);
    },
    /** What a save would name as the entry it was typed on. */
    get base() {
      return draft.base ?? revisionOf(entry);
    },
    type(field: EntryField, value: string) {
      draft = afterTyping(draft, entry, field, value);
      write();
    },
    /** The proposal is loaded again on this page, and shows another saved entry. */
    shows(now: EntryForm) {
      entry = now;
      write();
    },
    useSaved() {
      draft = NOTHING_TYPED;
      write();
    },
    keepTyped() {
      draft = keepingTyped(draft, entry);
      write();
    },
    /** "Save", pressed: what goes to the server, or nothing where the card does not send. */
    save(): { base: number; values: ReturnType<typeof entryValuesOf> } | null {
      if (!this.canSave) return null;
      return { base: this.base, values: entryValuesOf(this.form) };
    },
    /** The save went through: the form closes. */
    wasSaved(now: EntryForm) {
      draft = afterSaving(formWith(entry, draft.typed), formWith(entry, draft.typed), now);
      entry = now;
      write();
    },
  };
}
/** What the browser holds of the card's text, as it is stored. */
const stored = (store: MemoryStore, viewer = OWNER, person = LEO) => {
  const raw = [...store.items].find(([key]) =>
    key.endsWith(`${encodeURIComponent(viewer)}:${entryScope(PROPOSAL, person)}`),
  )?.[1];
  return raw ? (JSON.parse(raw) as { version: number; values: Record<string, string> }) : null;
};

describe("unsaved text, kept in this browser", () => {
  it("is kept by the proposal and the person the entry is about", () => {
    expect(entryScope("s1", "p1")).toBe("entry:s1:p1");
    expect(entryScope("s1", "p2")).not.toBe(entryScope("s1", "p1"));
  });

  it("holds only what was typed: the fields that differ from the saved entry, and never the entry itself", () => {
    expect(keptOf(NOTHING_TYPED, saved).values).toEqual({});
    const draft = afterTyping(
      afterTyping(NOTHING_TYPED, saved, "bio", "Una biografía nueva, a medias"),
      saved,
      "link",
      "",
    );
    const kept = keptOf(draft, saved);
    expect(kept.values).toEqual({ bio: "Una biografía nueva, a medias", link: "" });
    // With the saved entry it was typed on, as the server names it.
    expect(kept.version).toBe(entryRevision(saved));
    // Nothing of what is saved about the person is in what is kept.
    expect(JSON.stringify(kept)).not.toContain(saved.name);
    expect(JSON.stringify(kept)).not.toContain(saved.affiliation);
    // Typed back to what is saved, a field is no longer something typed.
    const back = afterTyping(
      afterTyping(draft, saved, "bio", saved.bio),
      saved,
      "link",
      saved.link,
    );
    expect(back).toEqual(NOTHING_TYPED);
  });

  it("comes back onto the saved entry: text for one of the four fields, and nothing else that was stored", () => {
    const base = revisionOf(saved);
    expect(draftFrom({ version: base, values: { bio: "A medias", link: "" } }, saved)).toEqual({
      typed: { bio: "A medias", link: "" },
      base,
    });
    expect(draftFrom(null, saved)).toBeNull();
    // Tampered with, of the wrong kind, for a field there is not, or longer than a field takes.
    expect(
      draftFrom(
        {
          version: base,
          values: {
            name: 7,
            affiliation: null,
            bio: ["x"],
            link: true,
            email: "x@example.org",
            savedBy: "someone",
          },
        },
        saved,
      ),
    ).toBeNull();
    expect(
      draftFrom({ version: base, values: { name: "N".repeat(201), bio: "b".repeat(5001) } }, saved),
    ).toBeNull();
    expect(
      draftFrom({ version: base, values: { name: "N".repeat(200) } }, saved)?.typed.name,
    ).toHaveLength(200);
    // What says the same as the saved entry is nothing typed.
    expect(draftFrom({ version: base, values: { bio: saved.bio } }, saved)).toBeNull();
  });

  it("the first thing typed is typed on the entry as it is saved then, and what is typed after that leaves it there", () => {
    const first = afterTyping(NOTHING_TYPED, saved, "bio", "Uno");
    expect(first.base).toBe(revisionOf(saved));
    const newer = { ...saved, bio: "Guardado después." };
    // Typing on, with a newer entry on the page: the base does not follow it.
    const more = afterTyping(first, newer, "link", "https://ana.example/otra");
    expect(more.base).toBe(revisionOf(saved));
    expect(more.typed).toEqual({ bio: "Uno", link: "https://ana.example/otra" });
  });

  it("after a save, what was typed while it was on its way is typed on the entry that was just saved", () => {
    const sent = { ...saved, affiliation: "Instituto Uno" };
    const savedNow = sent;
    expect(afterSaving(sent, sent, savedNow)).toEqual(NOTHING_TYPED);
    const typedSince = { ...sent, affiliation: "Instituto Dos" };
    expect(afterSaving(typedSince, sent, savedNow)).toEqual({
      typed: { affiliation: "Instituto Dos" },
      base: revisionOf(savedNow),
    });
    // The server took the spaces off: nothing was typed since.
    expect(
      afterSaving(
        { ...saved, name: "Ana " },
        { ...saved, name: "Ana " },
        { ...saved, name: "Ana" },
      ),
    ).toEqual(NOTHING_TYPED);
  });
});

/*
 * RC-63-002. Text that was typed and not saved never replaces a newer save without the person
 * choosing so, however often the page is loaded, in whichever tab.
 */
describe("what was typed never replaces a newer save unasked", () => {
  const TYPED = "What the owner typed, and did not save.";
  const newer: EntryForm = { ...saved, bio: "A newer bio, saved somewhere else." };

  it("the reviewer's sequence: typed, a newer save elsewhere, loaded, loaded again, Save: nothing is sent, and the card asks every time", () => {
    const store = new MemoryStore();
    const first = card(store, saved);
    first.type("bio", TYPED);
    expect(first.asks).toBe(false);
    expect(stored(store)).toEqual({
      version: revisionOf(saved),
      at: expect.any(Number),
      values: { bio: TYPED },
    });
    // The entry is saved again somewhere else. The page is loaded: once, twice, ten times.
    for (let load = 1; load <= 10; load++) {
      const page = card(store, newer);
      expect(page.form.bio, `load ${load}`).toBe(TYPED);
      expect(page.asks, `load ${load}`).toBe(true);
      expect(page.canSave, `load ${load}`).toBe(false);
      expect(page.save(), `load ${load}`).toBeNull();
      // What is kept still says which entry it was typed on: loading the page changed nothing.
      expect(stored(store)?.version, `load ${load}`).toBe(revisionOf(saved));
      expect(stored(store)?.values, `load ${load}`).toEqual({ bio: TYPED });
      // Were a save sent all the same, it would name the older entry, and the server refuses
      // that (proposal-entries.test.ts).
      expect(page.base, `load ${load}`).toBe(revisionOf(saved));
      expect(page.base, `load ${load}`).not.toBe(revisionOf(newer));
    }
  });

  it("“Use what is saved” drops what was typed, for good", () => {
    const store = new MemoryStore();
    card(store, saved).type("bio", TYPED);
    const page = card(store, newer);
    expect(page.asks).toBe(true);
    page.useSaved();
    expect(page.asks).toBe(false);
    expect(page.form).toEqual(newer);
    expect(page.save()).toBeNull();
    expect(stored(store)).toBeNull();
    expect(store.whole).not.toContain(TYPED);
    const again = card(store, newer);
    expect(again.form).toEqual(newer);
    expect(again.draft).toEqual(NOTHING_TYPED);
  });

  it("“Keep what I typed” is the one thing that lets Save send it, on the entry as it is saved now", () => {
    const store = new MemoryStore();
    card(store, saved).type("bio", TYPED);
    const page = card(store, newer);
    expect(page.save()).toBeNull();
    page.keepTyped();
    expect(page.asks).toBe(false);
    expect(page.save()).toEqual({
      base: revisionOf(newer),
      values: { ...entryValuesOf(newer), bio: TYPED },
    });
    // The choice is kept with the text: the page, loaded again, does not ask again.
    expect(stored(store)?.version).toBe(revisionOf(newer));
    const again = card(store, newer);
    expect(again.asks).toBe(false);
    expect(again.form.bio).toBe(TYPED);
    // Until the entry is saved once more somewhere else: then it asks once more.
    const newest = { ...newer, bio: "Newer still." };
    const later = card(store, newest);
    expect(later.asks).toBe(true);
    expect(later.save()).toBeNull();
    expect(stored(store)?.version).toBe(revisionOf(newer));
  });

  it("two tabs of one person: text typed in one is not saved over what the other saved, in the tab or after it is loaded again", () => {
    const store = new MemoryStore();
    const a = card(store, saved);
    a.type("bio", "Typed in the first tab.");
    // The second tab opens on the same kept text, changes it and saves it.
    const b = card(store, saved);
    expect(b.form.bio).toBe("Typed in the first tab.");
    expect(b.asks).toBe(false);
    b.type("bio", "Saved from the second tab.");
    const sent = b.save();
    expect(sent?.base).toBe(revisionOf(saved));
    const second = { ...saved, bio: "Saved from the second tab." };
    b.wasSaved(second);
    expect(stored(store)).toBeNull();
    // The first tab still holds its text. Its page is told the proposal changed and loads it
    // again: the card asks, sends nothing, and what it keeps names the entry it was typed on.
    a.shows(second);
    expect(a.form.bio).toBe("Typed in the first tab.");
    expect(a.asks).toBe(true);
    expect(a.save()).toBeNull();
    expect(a.base).toBe(revisionOf(saved));
    expect(stored(store)).toMatchObject({
      version: revisionOf(saved),
      values: { bio: "Typed in the first tab." },
    });
    // The tab is loaded again, and again.
    for (const _ of [1, 2, 3]) {
      const again = card(store, second);
      expect(again.asks).toBe(true);
      expect(again.save()).toBeNull();
    }
    // Both tabs typing at once on one entry: each writes its text with its own base, never
    // one tab's text with the other's.
    const c = card(new MemoryStore(), saved);
    c.type("bio", "One");
    expect(c.base).toBe(revisionOf(saved));
  });

  it("a field nobody typed into follows what is saved: only what was typed can replace anything", () => {
    const store = new MemoryStore();
    card(store, saved).type("bio", TYPED);
    // Somewhere else the name and the link are corrected; the bio is as it was.
    const corrected = { ...saved, name: "Ana L. Pérez", link: "https://ana.example/nueva" };
    const page = card(store, corrected);
    expect(page.form).toEqual({ ...corrected, bio: TYPED });
    // The entry is another one: the card asks all the same, and shows what is saved now.
    expect(page.asks).toBe(true);
    page.keepTyped();
    expect(page.save()?.values).toEqual({ ...entryValuesOf(corrected), bio: TYPED });
  });

  it("text that says what is saved now is nothing to ask about, and a buffer that does not say what it was typed on is never trusted", () => {
    const store = new MemoryStore();
    card(store, saved).type("bio", newer.bio);
    // Someone saved the very text that was typed.
    const page = card(store, newer);
    expect(page.asks).toBe(false);
    expect(page.draft).toEqual(NOTHING_TYPED);
    expect(stored(store)).toBeNull();
    // A buffer with no base, or one that is no revision: typed on no entry there is.
    for (const version of [null, -1, Number.NaN, 1.5]) {
      const draft = draftFrom({ version: version as number | null, values: { bio: TYPED } }, saved);
      expect(draft?.typed).toEqual({ bio: TYPED });
      expect(entryConflict(draft as EntryDraft, saved), String(version)).toBe(true);
    }
  });

  it("generated: whatever is typed, saved elsewhere and loaded, in any order, nothing but the person's choice moves the base, and Save sends only what names the entry as it is saved", () => {
    const field = fc.constantFrom<EntryField>(...ENTRY_FIELDS);
    const value = fc.constantFrom("", "Uno", "Dos", "Tres", saved.bio, saved.name);
    const op = fc.oneof(
      fc.record({ op: fc.constant("type" as const), field, value }),
      fc.record({ op: fc.constant("elsewhere" as const), field, value }),
      fc.record({ op: fc.constant("load" as const) }),
      fc.record({ op: fc.constant("tab" as const) }),
    );
    fc.assert(
      fc.property(fc.array(op, { maxLength: 30 }), (ops) => {
        const store = new MemoryStore();
        let now = saved;
        let page = card(store, now);
        /** The entry the page showed as saved when what is in the form began to be typed. */
        let typedOn: number | null = null;
        for (const step of ops) {
          if (step.op === "type") {
            const before = page.draft.base;
            page.type(step.field, step.value);
            if (before === null) typedOn = revisionOf(page.shown);
          } else if (step.op === "elsewhere") {
            // The page is not told: it finds out when it is loaded.
            now = { ...now, [step.field]: step.value };
          } else if (step.op === "load") {
            page = card(store, now);
          } else {
            // The page is told, and another tab of the same person opens on the same text.
            page.shows(now);
            page = card(store, now);
          }
          if (page.draft.base === null) {
            // Nothing is typed: nothing is kept, and there is nothing to send.
            expect(stored(store)).toBeNull();
            expect(page.save()).toBeNull();
            continue;
          }
          // What is in the form was typed on one entry, and says so: in the page, and in
          // what the browser keeps of it.
          expect(page.draft.base).toBe(typedOn);
          if (stored(store)) expect(stored(store)?.version).toBe(typedOn);
          // The card asks exactly when the entry it shows is another and the text differs.
          expect(page.asks).toBe(
            typedOn !== revisionOf(page.shown) && entryChanged(page.shown, page.form),
          );
          // Whatever a press of Save sends names that entry, which is the one the page shows:
          // the server takes it only if that is the entry as it is saved (the route's test).
          const sent = page.save();
          if (sent) {
            expect(sent.base).toBe(typedOn);
            expect(sent.base).toBe(revisionOf(page.shown));
          }
        }
      }),
      { numRuns: 500 },
    );
  });
});

/*
 * RC-63-003. Kept text for a card goes when the card goes, and when the person signs out.
 */
describe("kept text goes when its card goes", () => {
  const ANA = "0b7c5a52-0000-4000-8000-00000000000a";
  const BRUNO = "0b7c5a52-0000-4000-8000-00000000000b";
  const ELSE = "5ub00000-0000-4000-8000-000000000002";
  /** The owner has typed about three people on one proposal and one on another. */
  function typedAbout() {
    const store = new MemoryStore();
    const keep = (viewer: string, scope: string, text: string) =>
      openUnsaved(store, viewer, scope).write(revisionOf(saved), { bio: text });
    keep(OWNER, entryScope(PROPOSAL, LEO), "About Leo");
    keep(OWNER, entryScope(PROPOSAL, ANA), "About Ana");
    keep(OWNER, entryScope(PROPOSAL, OWNER), "About the owner");
    keep(OWNER, entryScope(ELSE, LEO), "About Leo, on another proposal");
    // The proposal's own form, and someone else's text in the same browser.
    keep(OWNER, `submission:${PROPOSAL}`, "The abstract, half written");
    keep(OTHER, entryScope(PROPOSAL, OTHER), "Typed by another person");
    return store;
  }

  it("the browser says whose cards hold text of this person on this proposal: nobody else's, and no other proposal's", () => {
    const store = typedAbout();
    expect(keptEntryPeople(store, OWNER, PROPOSAL).sort()).toEqual([LEO, ANA, OWNER].sort());
    expect(keptEntryPeople(store, OWNER, ELSE)).toEqual([LEO]);
    expect(keptEntryPeople(store, OTHER, PROPOSAL)).toEqual([OTHER]);
    expect(keptEntryPeople(store, BRUNO, PROPOSAL)).toEqual([]);
    expect(keptEntryPeople(null, OWNER, PROPOSAL)).toEqual([]);
  });

  it("each way a card, or the right to change it, ends: whose text is ended", () => {
    const kept = [LEO, ANA, OWNER];
    // Everyone is still on the proposal and it can be changed: nothing ends.
    expect(entryTextsToEnd(kept, [OWNER, LEO, ANA, BRUNO])).toEqual([]);
    // Ana was removed, declined or left: she is not on the proposal the page shows.
    expect(entryTextsToEnd(kept, [OWNER, LEO])).toEqual([ANA]);
    // The proposal was deleted, withdrawn or decided, the call closed, or it is no longer
    // shown to this person: no card is theirs to change.
    expect(entryTextsToEnd(kept, [])).toEqual(kept);
    // A co-author: their own card and nobody else's, whatever the browser holds.
    expect(entryTextsToEnd(kept, [LEO])).toEqual([ANA, OWNER]);
    expect(entryTextsToEnd([LEO, LEO], [])).toEqual([LEO]);
    expect(entryTextsToEnd([], [LEO])).toEqual([]);
  });

  it("after a sign-out nothing this person typed about anyone is left in the browser, and whoever signs in next is given none of it", () => {
    const store = typedAbout();
    expect(store.whole).toContain("About Leo");
    forgetPerson(store, OWNER);
    for (const text of ["About Leo", "About Ana", "About the owner", "half written"]) {
      expect(store.whole, text).not.toContain(text);
    }
    expect(keptEntryPeople(store, OWNER, PROPOSAL)).toEqual([]);
    expect(keptEntryPeople(store, OWNER, ELSE)).toEqual([]);
    // The other person's own text is theirs still, and only theirs.
    expect(keptEntryPeople(store, OTHER, PROPOSAL)).toEqual([OTHER]);
    // Someone else on the same browser, on the same proposal and the same card: what the
    // first person typed there was never kept under them, signed out or not.
    const again = typedAbout();
    for (const person of [LEO, ANA, OWNER, OTHER]) {
      const theirs = openUnsaved(again, BRUNO, entryScope(PROPOSAL, person));
      expect(theirs.found).toBeNull();
      expect(draftFrom(theirs.found, saved)).toBeNull();
    }
    expect(card(again, saved, BRUNO, LEO).form).toEqual(saved);
    // A form of the first person that was still open in another tab writes nothing back.
    const open = card(typedAbout(), saved);
    const shared = new MemoryStore();
    const tab = card(shared, saved);
    tab.type("bio", "Typed before the sign-out");
    forgetPerson(shared, OWNER);
    tab.type("bio", "Typed after the sign-out, in a tab left open");
    expect(shared.whole).not.toContain("Typed");
    expect(open.form.bio).toBe("About Leo");
  });
});

/*
 * RC-63-004. A card shows the first lines of a long bio, and one button shows the rest.
 */
describe("the first lines of a bio, for a card", () => {
  const sentence = "Olga Marín writes poems for tide tables and river gauges.";

  it("a bio that fits is shown whole, with nothing to press", () => {
    expect(bioPreview(sentence)).toBeNull();
    expect(bioPreview("")).toBeNull();
    expect(bioPreview("Una línea.\nOtra.\nY otra.")).toBeNull();
    // One that is only a little longer than its first lines, too.
    expect(bioPreview("a".repeat(BIO_PREVIEW.whole))).toBeNull();
    expect(bioPreview(`  ${"a ".repeat(BIO_PREVIEW.whole / 2)}  `)).toBeNull();
  });

  it("a longer one shows its beginning, to the end of a word, and says there is more", () => {
    const long = Array.from({ length: 12 }, () => sentence).join(" ");
    const preview = bioPreview(long) as string;
    expect(preview.endsWith("…")).toBe(true);
    const shown = preview.slice(0, -1);
    expect(long.startsWith(shown)).toBe(true);
    expect(shown.length).toBeLessThanOrEqual(BIO_PREVIEW.characters);
    expect(shown.length).toBeGreaterThan(BIO_PREVIEW.characters / 2);
    // It ends where a word ends.
    expect(long[shown.length]).toBe(" ");
    expect(shown.endsWith(" ")).toBe(false);
    // Where the limit falls at the end of a word, that word is the last one shown.
    const exact = `${"palabra ".repeat(20)}`.slice(0, BIO_PREVIEW.characters);
    const fits = `${exact.slice(0, -4)} más ${"y más ".repeat(40)}`;
    expect(fits.charAt(BIO_PREVIEW.characters)).toBe(" ");
    expect(bioPreview(fits)).toBe(`${fits.slice(0, BIO_PREVIEW.characters)}…`);
  });

  it("a word longer than the preview is cut at the limit, on purpose: it has to be cut somewhere, and “Show all” gives the rest", () => {
    // Such a word wraps (overflow-wrap: anywhere, on the page and again on a person's card;
    // the browser test of the cards holds it to that), so what is shown never widens the page.
    const word = "pneumonoultramicroscopicsilicovolcanoconiosis";
    expect(bioPreview(word.repeat(4))).toBe(`${word.repeat(4).slice(0, BIO_PREVIEW.characters)}…`);
    expect(bioPreview("a".repeat(400))).toBe(`${"a".repeat(BIO_PREVIEW.characters)}…`);
    // A long word after shorter ones: the preview ends before it where that leaves enough,
    // and inside it where it would leave next to nothing.
    const after = `${"palabra ".repeat(8)}${word.repeat(4)}`;
    expect(bioPreview(after)).toBe(`${"palabra ".repeat(8).trimEnd()}…`);
    const early = `Una ${word.repeat(4)}`;
    expect(bioPreview(early)).toBe(`${early.slice(0, BIO_PREVIEW.characters)}…`);
    // The same word in a bio that fits is whole, like any other.
    expect(bioPreview(word)).toBeNull();
  });

  it("a bio of many lines shows its first three", () => {
    const lines = ["Uno.", "Dos.", "Tres.", "Cuatro.", "Cinco."];
    expect(bioPreview(lines.join("\n"))).toBe("Uno.\nDos.\nTres.…");
    expect(bioPreview(lines.join("\r\n"))).toBe("Uno.\nDos.\nTres.…");
    // Empty lines between paragraphs count as lines: the card stays short.
    expect(bioPreview("Uno.\n\nDos.\n\nTres.\n\nCuatro.")).toBe("Uno.\n\nDos.…");
  });

  it("never cuts a character in two", () => {
    const woman = String.fromCodePoint(0x1f469, 0x200d, 0x1f4bb);
    const accented = `e${String.fromCodePoint(0x301)}`;
    for (const unit of [woman, accented, String.fromCodePoint(0x1f30a)]) {
      for (let lead = 0; lead < unit.length + 2; lead++) {
        const long = "x".repeat(lead) + unit.repeat(200);
        const preview = (bioPreview(long) as string).slice(0, -1);
        expect(long.startsWith(preview)).toBe(true);
        // Whole units only: what is left after the lead is a whole number of them.
        expect((preview.length - lead) % unit.length, `${lead}`).toBe(0);
        expect(preview.length).toBeLessThanOrEqual(BIO_PREVIEW.characters);
      }
    }
  });

  it("generated: the preview is the bio's own beginning, never longer than the bio, and a bio with a preview is longer than what fits", () => {
    const part = fc.constantFrom("palabra", "y", "la", "\n", " ", "poesía", "🌊", "a".repeat(50));
    fc.assert(
      fc.property(fc.array(part, { maxLength: 80 }), (parts) => {
        const bio = parts.join(" ");
        const preview = bioPreview(bio);
        if (preview === null) {
          expect(bio.trim().length).toBeLessThanOrEqual(BIO_PREVIEW.whole);
          expect(bio.trim().split("\n").length).toBeLessThanOrEqual(BIO_PREVIEW.lines);
          return;
        }
        const shown = preview.slice(0, -1);
        expect(preview.endsWith("…")).toBe(true);
        expect(bio.trim().replace(/\r\n/g, "\n").startsWith(shown)).toBe(true);
        expect(shown.length).toBeLessThan(bio.trim().length);
        expect(shown.split("\n").length).toBeLessThanOrEqual(BIO_PREVIEW.lines);
      }),
      { numRuns: 500 },
    );
  });
});

/*
 * "Use what my account says" (the user tests of 2026-12-04, problem 4): a profile filled in
 * after a draft was started reached no card, and someone who confirmed got their name on their
 * card and neither their affiliation nor their bio.
 */
describe("what a person's own account gives their own card", () => {
  const account = {
    displayName: "  Ana Testa-Uno ",
    affiliation: "Universidad Inventada",
    bios: { en: "Writes about attention.", es: "Escribe sobre la atenci\u00F3n.", pt: "  " },
  };
  const nothing: EntryForm = { name: "", affiliation: "", bio: "", link: "" };
  const at = { language: "es", defaultLanguage: "en" };

  it("fills every part the card lacks: the name, the affiliation, and the bio in the proposal's language", () => {
    expect(fromAccount(account, nothing, at)).toEqual({
      fills: {
        name: "Ana Testa-Uno",
        affiliation: "Universidad Inventada",
        bio: "Escribe sobre la atenci\u00F3n.",
      },
      empty: ["name", "affiliation", "bio"],
    });
  });

  it("takes the nearest bio: the proposal's language, else the conference's, else the first by code", () => {
    const bio = (bios: Record<string, string>, language: string, defaultLanguage = "en") =>
      fromAccount({ ...account, bios }, nothing, { language, defaultLanguage }).fills.bio;
    expect(bio(account.bios, "en")).toBe("Writes about attention.");
    // Portuguese is there and says nothing: the conference's main language.
    expect(bio(account.bios, "pt")).toBe("Writes about attention.");
    expect(bio(account.bios, "pt", "es")).toBe("Escribe sobre la atenci\u00F3n.");
    // Neither: the first there is, by the language's code.
    expect(bio({ pt: "Escreve.", fr: "\u00C9crit." }, "en")).toBe("\u00C9crit.");
    expect(bio({}, "en")).toBeUndefined();
  });

  it("never replaces what the card says: only the empty parts are filled", () => {
    const card: EntryForm = {
      name: "A. Testa",
      affiliation: "",
      bio: "The bio this proposal has.",
      link: "https://example.org/ana",
    };
    expect(fromAccount(account, card, at)).toEqual({
      fills: { affiliation: "Universidad Inventada" },
      empty: ["affiliation"],
    });
    // A card that lacks nothing is offered nothing, and no link ever comes from an account.
    const whole = { ...card, affiliation: "Elsewhere" };
    expect(fromAccount(account, whole, at)).toEqual({ fills: {}, empty: [] });
    expect(fromAccount(account, { ...nothing, link: "" }, at).fills).not.toHaveProperty("link");
  });

  it("gives nothing where the account has nothing for what is empty", () => {
    const bare = { displayName: null, affiliation: " ", bios: {} };
    expect(fromAccount(bare, nothing, at)).toEqual({
      fills: {},
      empty: ["name", "affiliation", "bio"],
    });
    // What it gives goes into the form as text that was typed: a save is still the person's.
    const { fills } = fromAccount(account, nothing, at);
    let draft = NOTHING_TYPED;
    for (const part of ACCOUNT_PARTS) {
      if (fills[part] !== undefined) draft = afterTyping(draft, nothing, part, fills[part]);
    }
    expect(draft.typed).toEqual(fills);
    expect(draft.base).toBe(revisionOf(nothing));
    expect(entryChanged(nothing, formWith(nothing, draft.typed))).toBe(true);
  });
});
