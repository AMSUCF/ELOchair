/**
 * What is looked for in anonymized text (spec 05, §1.4; RC-63-001). A proposal names each of
 * its people by its entry for them, which its owner can change to anything; who they are does
 * not change with it. So the scan looks for both: what the entries say, and the account of
 * everyone who has confirmed, as it did before there were entries. It is never weaker than it
 * was, for any proposal, and what it hands out is a place and a kind: never the words.
 */
import {
  ConferenceConfig as ConfigSchema,
  type Contribution,
  conferences,
  effectiveBlindMode,
  type IdentityHint,
  type Person,
  type PersonEntry,
  type SelfIdWarning,
  type Submission,
  selfIdentificationWarnings,
} from "@elochair/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { blindTexts, identityHints, selfIdFindings } from "./derived";
import { projectCheck, projectSubmission, type SubmissionRecord } from "./projections";
import { findLeaks } from "./testing";
import type { PersonViewer } from "./viewer";

const config = ConfigSchema.parse(conferences.elo2027);
const anonymized = config.submissionTypes.find(
  (t) => effectiveBlindMode(config, t.key) === "double",
);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NOW = "2027-02-01T12:00:00Z";

/**
 * The scan as it was before the proposal's entries (main): the account of whoever confirmed,
 * and what the owner typed of whoever is invited. Kept here word for word, as what the scan
 * must go on finding.
 */
function hintsBeforeEntries(
  contributions: Contribution[],
  people: Map<string, Person>,
): IdentityHint[] {
  return contributions
    .filter((c) => c.status !== "declined")
    .map((c) => {
      const p = people.get(c.personId);
      if (c.status === "confirmed" && p) {
        return {
          displayName: p.displayName,
          affiliation: p.affiliation,
          email: p.email,
          orcid: p.orcid,
        };
      }
      return {
        displayName: c.invitedName,
        affiliation: c.invitedAffiliation,
        email: c.invitedEmail ?? "",
        orcid: null,
      };
    });
}

type One = {
  status: Contribution["status"];
  account: { displayName: string | null; affiliation: string | null; orcid: string | null };
  typed: { name: string | null; affiliation: string | null };
  entry: { name: string | null; affiliation: string | null } | null;
};

function record(team: One[], abstract: string, title = "Sin título"): SubmissionRecord {
  const people = new Map<string, Person>();
  const contributions: Contribution[] = team.map((one, i) => {
    people.set(id(i), {
      id: id(i),
      email: `cuenta${i}@casa${i}.example`,
      displayName: one.account.displayName,
      orcid: one.account.orcid,
      affiliation: one.account.affiliation,
      country: "CO",
      languages: ["es"],
      bios: {},
      pronouns: null,
    });
    const entry: PersonEntry | undefined = one.entry
      ? { ...one.entry, bio: null, link: null, savedByPersonId: null, savedAt: null }
      : undefined;
    return {
      submissionId: id(100),
      personId: id(i),
      role: i === 0 ? "lead" : "coauthor",
      position: i,
      // The owner has always confirmed.
      status: i === 0 ? "confirmed" : one.status,
      invitedEmail: i === 0 ? null : `invitada${i}@otra${i}.example`,
      invitedName: i === 0 ? null : one.typed.name,
      invitedAffiliation: i === 0 ? null : one.typed.affiliation,
      ...(entry ? { entry } : {}),
    };
  });
  const submission: Submission = {
    id: id(100),
    conferenceId: id(101),
    ownerPersonId: id(0),
    version: 1,
    typeKey: anonymized?.key ?? "",
    trackKey: null,
    topicKeys: [],
    language: "es",
    title,
    abstract,
    fields: {},
    participationMode: "in_person",
    status: "draft",
    createdAt: NOW,
    updatedAt: NOW,
    submittedAt: null,
  };
  return {
    config,
    phase: "cfp_open",
    submission,
    contributions,
    assignments: [],
    conflicts: [],
    people,
  };
}

const found = (rec: SubmissionRecord) =>
  selfIdFindings(rec.config, rec.submission, rec.contributions, rec.people);
const kinds = (rec: SubmissionRecord) =>
  found(rec)
    .map((w) => w.kind)
    .sort();
const key = (w: SelfIdWarning) => `${w.path}|${w.kind}|${w.match}`;
const owner: PersonViewer = { kind: "person", personId: id(0), siteAdmin: false, grants: [] };
const person = (
  status: One["status"],
  account: [string | null, string | null],
  typed: [string | null, string | null],
  entry: [string | null, string | null] | null,
): One => ({
  status,
  account: { displayName: account[0], affiliation: account[1], orcid: null },
  typed: { name: typed[0], affiliation: typed[1] },
  entry: entry && { name: entry[0], affiliation: entry[1] },
});

describe("what is looked for in anonymized text", () => {
  it("has an anonymized format to look in", () => {
    expect(anonymized).toBeDefined();
  });

  it("the account of whoever has confirmed, whatever the proposal calls them: an entry named X hides nobody", () => {
    // The reviewer's case, word for word.
    const text = "Ana Pérez works at Universidad del Norte. Pérez (2024)";
    const ana = person(
      "confirmed",
      ["Ana Pérez", "Universidad del Norte"],
      [null, null],
      ["X", null],
    );
    expect(kinds(record([ana], text))).toEqual(["affiliation", "citation", "name"]);
    // As it was found before there were entries, and with the entry saying the same.
    const before = selfIdentificationWarnings(
      blindTexts(config, record([ana], text).submission),
      hintsBeforeEntries(record([ana], text).contributions, record([ana], text).people),
    );
    expect(before.map((w) => w.kind).sort()).toEqual(["affiliation", "citation", "name"]);
    const named = person(
      "confirmed",
      ["Ana Pérez", "Universidad del Norte"],
      [null, null],
      ["Ana Pérez", "Universidad del Norte"],
    );
    expect(kinds(record([named], text))).toEqual(["affiliation", "citation", "name"]);
    // A co-author who has confirmed, in the same way, and their address and ORCID iD.
    const co: One = {
      ...person("confirmed", ["Bruno Lima", "Taller del Sur"], ["B.", null], ["X", "Y"]),
      account: {
        displayName: "Bruno Lima",
        affiliation: "Taller del Sur",
        orcid: "0000-0002-1825-0097",
      },
    };
    expect(
      kinds(
        record(
          [named, co],
          "Bruno Lima (Taller del Sur) writes from cuenta1@casa1.example, 0000-0002-1825-0097.",
        ),
      ),
    ).toEqual(["affiliation", "email", "name", "orcid"]);
  });

  it("what the entry says, where it says something else than the account", () => {
    const ana = person(
      "confirmed",
      ["Ana Pérez", "Universidad del Norte"],
      [null, null],
      ["Ana P. Quintanilla", "Instituto de Letras"],
    );
    expect(
      kinds(record([ana], "As Ana P. Quintanilla showed at the Instituto de Letras.")),
    ).toEqual(["affiliation", "name"]);
    expect(kinds(record([ana], "Quintanilla (2021) and Pérez (2024) agree."))).toEqual([
      "citation",
      "citation",
    ]);
  });

  it("of someone who is only invited: what the owner typed and what the entry says, and nothing of their account", () => {
    const invited = person(
      "invited",
      ["Carla Dueñas", "Casa de Cuenta"],
      ["Carla Typed", "Typed House"],
      ["Carla Listed", "Listed House"],
    );
    const lead = person("confirmed", ["Olga Marín", null], [null, null], ["Olga Marín", null]);
    const about = (text: string) => kinds(record([lead, invited], text));
    expect(about("Carla Typed of Typed House.")).toEqual(["affiliation", "name"]);
    expect(about("Carla Listed of Listed House.")).toEqual(["affiliation", "name"]);
    // Their account is not the proposal's until they confirm: not its name, not its address.
    expect(about("Carla Dueñas of Casa de Cuenta, cuenta1@casa1.example, Dueñas (2020).")).toEqual(
      [],
    );
    // The address the owner invited them at is looked for, as before.
    expect(about("Write to invitada1@otra1.example.")).toEqual(["email"]);
    // Once they confirm, it is.
    const joined = { ...invited, status: "confirmed" as const };
    expect(kinds(record([lead, joined], "Carla Dueñas of Casa de Cuenta."))).toEqual([
      "affiliation",
      "name",
    ]);
  });

  it("the name a work credits them under (spec 08), which names them as their own does", () => {
    const ana = person("confirmed", ["Ana Pérez", null], [null, null], ["Ana Pérez", null]);
    const gone = person("declined", ["Dario Espinel", null], ["Dario Typed", null], null);
    /** The record, with what its people's entries say of the name they are credited under. */
    const credited = (text: string, names: (string | null)[]) => {
      const rec = record([ana, gone], text);
      rec.contributions.forEach((c, i) => {
        c.entry = {
          name: c.entry?.name ?? null,
          affiliation: c.entry?.affiliation ?? null,
          bio: null,
          link: null,
          savedByPersonId: null,
          savedAt: null,
          entity: {
            type: "group",
            country: null,
            creditedAs: names[i] ?? null,
            relators: ["aut"],
            primary: false,
          },
        };
      });
      return kinds(rec);
    };
    const text = "A piece by Colectivo Inventado, after the Grupo Ausente.";
    expect(credited(text, [null, null])).toEqual([]);
    expect(credited(text, ["Colectivo Inventado", null])).toEqual(["name"]);
    // Without regard to case and accents, as every name is looked for.
    expect(credited("By COLECTIVO INVENTADO.", ["Colectivo Inventado", null])).toEqual(["name"]);
    // Of someone who declined, nothing is looked for: not this either.
    expect(credited(text, [null, "Grupo Ausente"])).toEqual([]);
    // The same name as their own is looked for once.
    expect(credited("By Ana Pérez.", ["Ana Pérez", null])).toEqual(["name"]);
  });

  it("of someone who declined or left: nothing at all", () => {
    const lead = person("confirmed", ["Olga Marín", null], [null, null], ["Olga Marín", null]);
    const gone = person(
      "declined",
      ["Dario Espinel", "Casa de Cuenta"],
      ["Dario Typed", "Typed House"],
      ["Dario Listed", "Listed House"],
    );
    expect(
      kinds(
        record(
          [lead, gone],
          "Dario Espinel, Dario Typed, Dario Listed: Casa de Cuenta, Typed House, Listed House.",
        ),
      ),
    ).toEqual([]);
  });

  it("tells the proposal's people the place and the kind of what was found, and nobody the words or whose they are", () => {
    const lead = person("confirmed", ["Olga Marín", "Casa Propia"], [null, null], ["O. M.", null]);
    const co = person("confirmed", ["Bruno Lima", "Taller del Sur"], ["B.", null], ["X", "Y"]);
    const invited = person("invited", ["Carla Dueñas", null], ["C.", null], ["Z", null]);
    const rec = record([lead, co, invited], "Bruno Lima of Taller del Sur, with Olga Marín.");
    const accounts = ["Bruno", "Lima", "Taller", "Olga", "Marín", "Casa Propia", "Carla", "Dueñas"];
    for (const viewer of [owner, { ...owner, personId: id(1) }, { ...owner, personId: id(2) }]) {
      const check = projectCheck(viewer, rec, 0);
      expect(check?.selfIdentification).toEqual([
        { path: "abstract", kind: "name" },
        { path: "abstract", kind: "affiliation" },
      ]);
      expect(findLeaks(check, accounts)).toEqual([]);
      // And the proposal as it is shown to them holds the co-author's account nowhere but
      // in the words of the abstract, which are the owner's own.
      const shown = projectSubmission(viewer, rec);
      expect(findLeaks({ ...shown, abstract: "" }, ["Bruno", "Lima", "Taller", "Dueñas"])).toEqual(
        [],
      );
    }
  });

  /*
   * Generated. Fictional people (house rule 10) with names of several words, some of whose
   * parts they share; each is on the proposal confirmed, invited or declined, with an account,
   * with what the owner typed, and with an entry that says the same as the account, something
   * else, nothing, or is missing. The text is made of their names, surnames as citations,
   * affiliations, addresses and ORCID iDs, and of words that are nobody's.
   */
  const NAMES = [
    "Ana Lucía Pérez Gómez",
    "João Carlos Gonçalves da Silva",
    "María José Rodríguez Vera",
    "Søren Østergaard",
    "Juan de la Cruz Ramírez",
    "Sofía Paz Herrera",
    "X",
    "Pérez",
  ];
  const HOUSES = [
    "Universidad del Norte",
    "Taller de Letras Móviles",
    "Instituto Ficticio",
    "Casa",
    "Universidade do Sul",
  ];
  const ORCIDS = ["0000-0002-1825-0097", "0000-0001-5109-3700"];
  const name = fc.option(fc.constantFrom(...NAMES), { nil: null, freq: 5 });
  const house = fc.option(fc.constantFrom(...HOUSES), { nil: null, freq: 3 });
  const one: fc.Arbitrary<One> = fc.record({
    status: fc.constantFrom<One["status"]>("confirmed", "confirmed", "invited", "declined"),
    account: fc.record({
      displayName: name,
      affiliation: house,
      orcid: fc.option(fc.constantFrom(...ORCIDS), { nil: null }),
    }),
    typed: fc.record({ name, affiliation: house }),
    entry: fc.option(fc.record({ name, affiliation: house }), { nil: null, freq: 6 }),
  });
  const piece = fc.oneof(
    fc.constantFrom(...NAMES),
    fc.constantFrom(...HOUSES),
    fc.constantFrom(...ORCIDS),
    fc.constantFrom("Pérez (2024)", "(Gonçalves 2019)", "Ramírez, 2020", "Paz y Herrera (2018)"),
    fc.nat({ max: 5 }).map((i) => `cuenta${i}@casa${i}.example`),
    fc.nat({ max: 5 }).map((i) => `invitada${i}@otra${i}.example`),
    fc.nat({ max: 5 }).map((i) => `https://casa${i}.example/obra`),
    fc.constantFrom("la poesía digital", "works at", "and", "the hypertext of", "y", "."),
  );
  const text = fc.array(piece, { maxLength: 12 }).map((pieces) => pieces.join(" "));
  const proposal = fc.record({
    team: fc.array(one, { minLength: 1, maxLength: 6 }),
    abstract: text,
    title: text,
  });

  it("generated: finds at least everything the scan found before there were entries, for any proposal", () => {
    fc.assert(
      fc.property(proposal, ({ team, abstract, title }) => {
        const rec = record(team, abstract, title);
        const before = selfIdentificationWarnings(
          blindTexts(config, rec.submission),
          hintsBeforeEntries(rec.contributions, rec.people),
        );
        const now = new Set(found(rec).map(key));
        for (const w of before) expect(now.has(key(w)), key(w)).toBe(true);
        // And the hints themselves: each of the earlier ones is still one of them.
        const hints = identityHints(rec.contributions, rec.people).map((h) => JSON.stringify(h));
        for (const h of hintsBeforeEntries(rec.contributions, rec.people)) {
          expect(hints).toContain(JSON.stringify(h));
        }
      }),
      { numRuns: 1000 },
    );
  });

  it("generated: finds what the entries say as well, and of nobody's account who has not confirmed", () => {
    fc.assert(
      fc.property(proposal, ({ team, abstract, title }) => {
        const rec = record(team, abstract, title);
        const now = new Set(found(rec).map(key));
        // The entries of whoever is on the proposal, looked for by themselves.
        const entries: IdentityHint[] = rec.contributions
          .filter((c) => c.status !== "declined")
          .map((c) => ({
            displayName: c.entry?.name?.trim() ? c.entry.name : null,
            affiliation: c.entry?.affiliation?.trim() ? c.entry.affiliation : null,
            email: "",
            orcid: null,
          }));
        for (const w of selfIdentificationWarnings(blindTexts(config, rec.submission), entries)) {
          expect(now.has(key(w)), key(w)).toBe(true);
        }
        // Nothing is found that neither the entries nor the earlier scan would find: the
        // account of someone invited or declined is never looked for.
        const allowed = new Set(
          selfIdentificationWarnings(blindTexts(config, rec.submission), [
            ...entries,
            ...hintsBeforeEntries(rec.contributions, rec.people),
          ]).map(key),
        );
        for (const k of now) expect(allowed.has(k), k).toBe(true);
        // What the owner is told is each place and kind once: no words, and no count.
        const check = projectCheck(owner, rec, 0);
        const places = [...new Set(found(rec).map((w) => `${w.path}|${w.kind}`))];
        expect(check?.selfIdentification.map((w) => `${w.path}|${w.kind}`)).toEqual(places);
        expect(
          check?.selfIdentification.every((w) => Object.keys(w).sort().join() === "kind,path"),
        ).toBe(true);
      }),
      { numRuns: 1000 },
    );
  });
});
