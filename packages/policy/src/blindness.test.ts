/**
 * Blindness suite. Every person, title, abstract and field value carries a unique marker; we
 * project each record for each kind of viewer, serialize the result, and assert that no marker
 * the viewer must not see appears anywhere in it.
 *
 * A person is marked twice (spec 05, §1.4): in their profile, which is the account's own, and
 * in the proposal's entry for them, which is what a proposal shows. The two never hold the
 * same marker, so a view that shows a profile where it should show an entry is caught.
 * Everyone has an entry here, whoever they are: also someone who declined, who in the
 * database has none, since the policy is what holds when a row is wrong.
 *
 * A proposal's files (spec 05, §1.5) are marked too: each file's id and its description. No
 * real conference asks for files, so a third, made-up configuration does (FILES_CALL): one
 * format under each kind of review, each with a files field that says nothing about anonymity
 * (and so is identifying) and one the chairs said may be shown. Every property here runs over
 * it as over the real two; the properties about files themselves are at the end.
 */
import {
  type Assignment,
  CONFERENCE_PHASES,
  type ConferenceConfig,
  type ConferencePhase,
  ConferenceRole,
  ConferenceConfig as ConfigSchema,
  type Conflict,
  type Contribution,
  conferences,
  type Decision,
  effectiveBlindMode,
  findType,
  type Person,
  reviewersCanRead,
  type Submission,
  type SubmissionFile,
  SubmissionStatus,
} from "@elochair/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { submissionAccess } from "./access";
import { projectAuthorDecision, projectProposalDecision } from "./decisions";
import { filesGiven, mayReadFile, shownFiles } from "./files";
import { projectEmailChoices } from "./notifications";
import { projectCheck, projectSubmission, type SubmissionRecord } from "./projections";
import { isReviewerOf, projectOwnReview } from "./reviews";
import { findLeaks } from "./testing";
import type { AgentViewer, PersonViewer, Tier } from "./viewer";

/**
 * A made-up call whose formats ask for files, one under each kind of review. "images" says
 * nothing about anonymity, as a configuration written without a thought for it would not:
 * it is identifying. "diagram" is a files field the chairs said reviewers may always see.
 */
const filesFormat = (key: string, pool: string) => ({
  key,
  name: { en: key, es: key },
  description: { en: "A made-up format.", es: "Un formato inventado." },
  reviewPool: pool,
  abstract: { label: { en: "Abstract", es: "Resumen" }, maxWords: 300 },
  team: { min: 1, max: 6 },
  fields: [
    { key: "notes", label: { en: "Notes", es: "Notas" }, kind: "longtext" as const },
    {
      key: "link",
      label: { en: "Link", es: "Enlace" },
      kind: "url" as const,
      identifying: true,
      public: true,
    },
    { key: "images", label: { en: "Pictures", es: "Imágenes" }, kind: "files" as const },
    {
      key: "diagram",
      label: { en: "Diagram", es: "Diagrama" },
      kind: "files" as const,
      identifying: false,
      maxFiles: 2,
    },
  ],
});
const FILES_CALL = ConfigSchema.parse({
  slug: "files-call",
  year: 2031,
  title: { es: "Encuentro inventado" },
  theme: { es: "Nada en particular" },
  host: "Instituto Inventado",
  location: { es: "Ninguna parte" },
  modality: "online",
  timezone: "America/Bogota",
  defaultLanguage: "es",
  languages: ["es", "en"],
  contactEmail: "meeting@example.org",
  dates: { start: "2031-08-03", end: "2031-08-06" },
  deadlines: {
    submissionsOpen: "2031-01-11T00:00:00-05:00",
    submissionsClose: "2031-02-14T23:59:00-12:00",
    notification: "2031-04-30T23:59:00-05:00",
    finalMaterials: "2031-05-31T23:59:00-05:00",
  },
  rules: { presenterCap: null },
  reviewPools: (["double", "single", "open"] as const).map((blindMode) => ({
    key: `pool_${blindMode}`,
    name: { es: blindMode },
    blindMode,
    reviewsPerSubmission: 2,
    criteria: [{ key: "merit", label: { es: "Mérito" } }],
  })),
  submissionTypes: [
    filesFormat("anon_work", "pool_double"),
    filesFormat("named_work", "pool_single"),
    filesFormat("open_work", "pool_open"),
  ],
});

const CONFIGS: ConferenceConfig[] = [
  ConfigSchema.parse(conferences.elo2026),
  ConfigSchema.parse(conferences.elo2027),
  FILES_CALL,
];
const RUNS = { numRuns: 250 };
const NOT_PUBLISHED: SubmissionStatus[] = [
  "submitted",
  "accepted",
  "waitlisted",
  "rejected",
  "confirmed",
];

type Built = {
  rec: SubmissionRecord;
  conferenceId: string;
  reviewerId: string;
  chairId: string;
  ownerId: string;
  m: {
    /** Profile details of everyone, whatever their status. */
    names: string[];
    emails: string[];
    affiliations: string[];
    bios: string[];
    /** Profile details only chairs see, and only of confirmed people. */
    pronouns: string[];
    orcids: string[];
    /**
     * Country codes, distinct per person. Two letters can occur inside other text, so these are
     * checked as whole values anywhere in the output (valuesIn), not as substrings (findLeaks).
     */
    countries: string[];
    unconfirmedCountries: string[];
    /** Profile details of people who have not confirmed (invited or declined). */
    unconfirmedProfile: string[];
    /** What the owner typed for people still invited. */
    invitedTyped: string[];
    /** What the owner typed for people who declined. */
    declinedTyped: string[];
    /**
     * What the proposal holds about each person (spec 05, §1.4): everyone's, then by where
     * the person stands. A link's marker is its host, in lower case as a link's host is.
     */
    entryNames: string[];
    entryAffiliations: string[];
    entryBios: string[];
    entryLinks: string[];
    /** What ELMS records of an entity (spec 08, §2): the names people are credited under. */
    entryAliases: string[];
    /** The whole entries (name, affiliation, bio, link) of people who confirmed. */
    confirmedEntries: string[];
    /** The names and affiliations alone of people who confirmed. */
    confirmedNamed: string[];
    /** The whole entries of people still invited, and of people who declined. */
    invitedEntries: string[];
    declinedEntries: string[];
    /**
     * Who last saved each entry, and when: one id that is nobody else's here, and a time for
     * each person. For the proposal's people and its chairs, and for nobody else.
     */
    savers: string[];
    /** The times on the entries of people who declined: shown to nobody. */
    declinedSaved: string[];
    content: string[]; // title, abstract
    identifyingFields: string[];
    otherFields: string[];
    /** A custom-field key the type does not define (owner-written text) and its value. */
    unknownField: string[];
    /**
     * The proposal's files (spec 05, §1.5), where its format asks for any: the id and the
     * description of each, by whether its field is identifying. They are among
     * `identifyingFields` and `otherFields` too, so that whatever holds for an answer that is
     * typed is asked of a file as well.
     */
    files: { identifying: string[]; other: string[] };
  };
};

type Scenario = {
  config: ConferenceConfig;
  /** The phase the conference is in: any of them, unless a test says otherwise. */
  phase: ConferencePhase;
  typePick: number;
  nContrib: number;
  statuses: Contribution["status"][];
  status: SubmissionStatus;
  ids: string[];
  unknownField: boolean;
};

/** The phases in which an assigned reviewer reads (spec 03, §1.3), and those before them. */
const READING = CONFERENCE_PHASES.filter(reviewersCanRead);
const BEFORE_REVIEW = CONFERENCE_PHASES.filter((p) => !reviewersCanRead(p));

const scenarioIn = (phases: readonly ConferencePhase[]): fc.Arbitrary<Scenario> =>
  fc.record({
    config: fc.constantFrom(...CONFIGS),
    phase: fc.constantFrom(...phases),
    typePick: fc.nat(),
    nContrib: fc.integer({ min: 1, max: 6 }),
    statuses: fc.array(
      fc.constantFrom<Contribution["status"]>("confirmed", "invited", "declined"),
      { minLength: 6, maxLength: 6 },
    ),
    status: fc.constantFrom(...NOT_PUBLISHED),
    ids: fc.uniqueArray(fc.uuid(), { minLength: 12, maxLength: 12 }),
    unknownField: fc.boolean(),
  });

/**
 * A proposal with one assigned reviewer, at a conference in any phase. What a chair, an agent, a
 * contributor and the public are given does not depend on the phase, and every property below
 * that uses this scenario shows it. What a reviewer is given does: the properties about what a
 * reviewer reads use `reading`.
 */
const scenario = scenarioIn(CONFERENCE_PHASES);
/** The same, at a conference that is in review or past it: the reviewer reads the proposal. */
const reading = scenarioIn(READING);
/** The same, at a conference that is not in review yet. */
const beforeReview = scenarioIn(BEFORE_REVIEW);

const COUNTRIES = ["AR", "BR", "CL", "MX", "PE", "UY"];
/** Who is marked as having last saved every entry: an id no scenario gives anyone. */
const SAVER = "5a5a5a5a-5a5a-4a5a-8a5a-5a5a5a5a5a5a";

/**
 * A valid ORCID iD (ISO 7064 MOD 11-2 check digit), unique to `seed`, whose check digit is X.
 * Nothing else in a projection (UUIDs are lowercase hex, dates and numbers have no X) can
 * contain it, so it works as a substring marker. One of any 100 consecutive iDs that share
 * their first 13 digits ends in X, so the search stays within seed * 100 + [0, 100).
 */
function orcidMarker(seed: number): string {
  for (let n = seed * 100; ; n++) {
    const base = String(n).padStart(15, "0");
    let total = 0;
    for (const d of base) total = (total + Number(d)) * 2;
    if ((12 - (total % 11)) % 11 === 10) {
      return `${base.slice(0, 4)}-${base.slice(4, 8)}-${base.slice(8, 12)}-${base.slice(12)}X`;
    }
  }
}

function build({
  config,
  phase,
  typePick,
  nContrib,
  statuses,
  status,
  ids,
  unknownField,
}: Scenario): Built {
  const id = (i: number) => ids[i] as string;
  const [conferenceId, submissionId, reviewerId, chairId] = [id(0), id(1), id(2), id(3)];
  const type = config.submissionTypes[typePick % config.submissionTypes.length]!;
  const tag = id(1).slice(0, 8);

  const people = new Map<string, Person>();
  const contributions: Contribution[] = [];
  const m: Built["m"] = {
    names: [],
    emails: [],
    affiliations: [],
    bios: [],
    pronouns: [],
    orcids: [],
    countries: [],
    unconfirmedCountries: [],
    unconfirmedProfile: [],
    invitedTyped: [],
    declinedTyped: [],
    entryNames: [],
    entryAffiliations: [],
    entryBios: [],
    entryLinks: [],
    entryAliases: [],
    confirmedEntries: [],
    confirmedNamed: [],
    invitedEntries: [],
    declinedEntries: [],
    savers: [SAVER],
    declinedSaved: [],
    content: [],
    identifyingFields: [],
    otherFields: [],
    unknownField: [],
    files: { identifying: [], other: [] },
  };
  for (let i = 0; i < nContrib; i++) {
    const pid = id(4 + i);
    // The owner (position 0) is always confirmed; the others vary.
    const cstatus = i === 0 ? "confirmed" : (statuses[i] ?? "confirmed");
    const p: Person = {
      id: pid,
      email: `mail${i}x${tag}@example.test`,
      displayName: `NAME${i}x${tag}`,
      orcid: orcidMarker(Number.parseInt(tag, 16) * 10 + i),
      affiliation: `AFF${i}x${tag}`,
      country: COUNTRIES[i]!,
      languages: ["es"],
      bios: { es: `BIO${i}x${tag}` },
      pronouns: `PRON${i}x${tag}`,
    };
    people.set(pid, p);
    const profile = [
      p.displayName!,
      p.email,
      p.affiliation!,
      `BIO${i}x${tag}`,
      p.pronouns!,
      p.orcid!,
    ];
    m.names.push(p.displayName!);
    m.emails.push(p.email);
    m.affiliations.push(p.affiliation!);
    m.bios.push(`BIO${i}x${tag}`);
    m.pronouns.push(p.pronouns!);
    m.orcids.push(p.orcid!);
    m.countries.push(p.country!);
    if (cstatus !== "confirmed") {
      m.unconfirmedProfile.push(...profile);
      m.unconfirmedCountries.push(p.country!);
    }
    const typed =
      i === 0
        ? { invitedEmail: null, invitedName: null, invitedAffiliation: null }
        : {
            invitedEmail: `invmb${i}x${tag}@example.test`,
            invitedName: `INVNM${i}x${tag}`,
            invitedAffiliation: `INVORG${i}x${tag}`,
          };
    if (i > 0) {
      const values = [typed.invitedEmail!, typed.invitedName!, typed.invitedAffiliation!];
      if (cstatus === "invited") m.invitedTyped.push(...values);
      if (cstatus === "declined") m.declinedTyped.push(...values);
    }
    // The proposal's entry for the person, last saved by the owner. Someone who declined is
    // given one too: no row should hold it, and no view may show it if one does.
    const entry = {
      name: `LISTED${i}x${tag}`,
      affiliation: `HOUSE${i}x${tag}`,
      bio: `VITA${i}x${tag}`,
      link: `https://folio${i}x${tag}.example/work`,
      // What ELMS records of an entity (spec 08, §2): a credited name that is nobody else's
      // text, a country, roles, and the first person as the work's lead entity.
      entity: {
        type: i % 2 === 0 ? ("person" as const) : ("group" as const),
        country: "CO",
        creditedAs: `ALIAS${i}x${tag}`,
        relators: ["aut", "prg"],
        primary: i === 0,
      },
      savedByPersonId: SAVER,
      savedAt: `2027-01-1${i}T09:00:00Z`,
    };
    m.entryAliases.push(entry.entity.creditedAs);
    m.savers.push(entry.savedAt);
    if (cstatus === "declined") m.declinedSaved.push(entry.savedAt);
    const whole = [entry.name, entry.affiliation, entry.bio, `folio${i}x${tag}`];
    m.entryNames.push(entry.name);
    m.entryAffiliations.push(entry.affiliation);
    m.entryBios.push(entry.bio);
    m.entryLinks.push(`folio${i}x${tag}`);
    if (cstatus === "confirmed") {
      m.confirmedEntries.push(...whole);
      m.confirmedNamed.push(entry.name, entry.affiliation);
    }
    if (cstatus === "invited") m.invitedEntries.push(...whole);
    if (cstatus === "declined") m.declinedEntries.push(...whole);
    contributions.push({
      submissionId,
      personId: pid,
      role: i === 0 ? "lead" : "presenter",
      position: i,
      status: cstatus,
      ...typed,
      entry,
    });
  }

  const fields: Submission["fields"] = {};
  const files: SubmissionFile[] = [];
  for (const f of type.fields) {
    if (f.kind === "files") {
      // Two files under each files field: the answer is the files, and no value in `fields`.
      for (const n of [1, 2]) {
        const file: SubmissionFile = {
          id: `FILE${n}${f.key}x${tag}`,
          fieldKey: f.key,
          kind: "png",
          bytes: 1000 + n,
          width: 40,
          height: 30,
          description: `SHOWS${n}${f.key}x${tag}`,
          addedByPersonId: id(4),
          addedAt: `2027-01-2${n}T09:00:00Z`,
        };
        files.push(file);
        const marks = [file.id, file.description];
        (f.identifying ? m.files.identifying : m.files.other).push(...marks);
        (f.identifying ? m.identifyingFields : m.otherFields).push(...marks);
      }
      continue;
    }
    const v = f.kind === "url" ? `https://FIELD${f.key}x${tag}.example/` : `FIELD${f.key}x${tag}`;
    fields[f.key] = v;
    (f.identifying ? m.identifyingFields : m.otherFields).push(v);
  }
  if (unknownField) {
    // As if saved before unknown keys were refused: the key itself is the owner's text.
    const key = `unknownkeyx${tag}`;
    fields[key] = `UNKNOWNVALx${tag}`;
    m.unknownField.push(key, `UNKNOWNVALx${tag}`);
  }
  const title = `TITLEx${tag}`;
  const abstract = `ABSTRACTx${tag} words words words`;
  m.content.push(title, `ABSTRACTx${tag}`);

  const now = "2027-02-01T12:00:00Z";
  const submission: Submission = {
    id: submissionId,
    conferenceId,
    ownerPersonId: id(4),
    version: 3,
    typeKey: type.key,
    trackKey: null,
    topicKeys: [],
    language: "es",
    title,
    abstract,
    fields,
    participationMode: "online",
    status,
    createdAt: now,
    updatedAt: now,
    submittedAt: now,
    ...(files.length > 0 ? { files } : {}),
  };
  const assignments: Assignment[] = [
    {
      id: id(11),
      conferenceId,
      reviewerId,
      submissionId,
      createdAt: now,
      dueAt: null,
      assignedByPersonId: null,
    },
  ];
  return {
    rec: { config, phase, submission, contributions, assignments, conflicts: [], people },
    conferenceId,
    reviewerId,
    chairId,
    ownerId: id(4),
    m,
  };
}

/** One fixed scenario for examples: an owner, an invitee and someone who declined. */
const example = (over: Partial<Scenario> = {}): Built =>
  build({
    config: CONFIGS[1]!,
    phase: "reviewing",
    typePick: 0,
    nContrib: 3,
    statuses: ["confirmed", "invited", "declined", "confirmed", "confirmed", "confirmed"],
    status: "submitted",
    ids: Array.from(
      { length: 12 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    ),
    unknownField: false,
    ...over,
  });

const reviewer = (b: Built, scope: string[] = []): PersonViewer => ({
  kind: "person",
  personId: b.reviewerId,
  siteAdmin: false,
  grants: [{ conferenceId: b.conferenceId, role: "reviewer", scope }],
});
const chair = (b: Built, personId = b.chairId): PersonViewer => ({
  kind: "person",
  personId,
  siteAdmin: false,
  grants: [{ conferenceId: b.conferenceId, role: "chair", scope: [] }],
});
const agent = (owner: PersonViewer, tier: Tier, conferenceId: string): AgentViewer => ({
  kind: "agent",
  tokenId: "tok",
  tier,
  conferenceId,
  owner,
});
const identity = (b: Built) => [
  ...b.m.names,
  ...b.m.emails,
  ...b.m.affiliations,
  ...b.m.bios,
  ...b.m.pronouns,
  ...b.m.orcids,
];
/** Profile details nobody but chairs sees (of confirmed people only). */
const chairOnly = (b: Built) => [...b.m.pronouns, ...b.m.orcids];
/**
 * What a profile holds that a proposal has an entry for: a name, an affiliation, bios. The
 * profile stays the account's own (spec 05, §1.4): no view of a proposal shows any of these,
 * of anyone, to anyone.
 */
const profileOnly = (b: Built) => [...b.m.names, ...b.m.affiliations, ...b.m.bios];
/** Everything a proposal holds about its people: every entry, whole. */
const entries = (b: Built) => [
  ...b.m.entryNames,
  ...b.m.entryAffiliations,
  ...b.m.entryBios,
  ...b.m.entryLinks,
];
/** Every key of a value, at any depth: for saying that a view holds no such thing at all. */
const keysIn = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap(keysIn)
    : value && typeof value === "object"
      ? Object.entries(value).flatMap(([key, inner]) => [key, ...keysIn(inner)])
      : [];
/** The text of the entries that only some may read: the bios and the links. */
const entryTexts = (b: Built) => [...b.m.entryBios, ...b.m.entryLinks];
/**
 * Everything about people who have not confirmed: their profiles, what the owner typed, and
 * the proposal's entries for them.
 */
const unconfirmed = (b: Built) => [
  ...b.m.unconfirmedProfile,
  ...b.m.invitedTyped,
  ...b.m.declinedTyped,
  ...b.m.invitedEntries,
  ...b.m.declinedEntries,
];

/**
 * Every string anywhere in `out` (values and keys) that is one of `values`. For short markers
 * such as country codes, where a substring search would find them inside unrelated text.
 */
function valuesIn(out: unknown, values: Iterable<string>): string[] {
  const wanted = new Set(values);
  const found = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === "string") {
      if (wanted.has(v)) found.add(v);
    } else if (Array.isArray(v)) {
      v.forEach(walk);
    } else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        if (wanted.has(k)) found.add(k);
        walk(x);
      }
    }
  };
  walk(JSON.parse(JSON.stringify(out ?? null)));
  return [...found].sort();
}

/**
 * The record as it is once its one assignment has been released: the assignment is gone (its
 * record is kept elsewhere, where the policy does not read), whatever the reason was.
 */
function released(b: Built): SubmissionRecord {
  return { ...b.rec, assignments: [] };
}
/** Someone with the same roles and no tie to the proposal: an id no scenario uses. */
const strangerLike = (viewer: PersonViewer): PersonViewer => ({
  ...viewer,
  personId: "99999999-9999-4999-8999-999999999999",
});

/**
 * What the blind mode of a proposal's format keeps from its reviewers. Under anonymized
 * review that is everything about its people: every entry, whole. Where names are shown, the
 * bios and the links stay hidden; where review is open, nothing of a confirmed person's entry
 * is. In every mode: every profile, every address, and everyone who has not confirmed.
 */
function hiddenFromReviewer(b: Built): string[] {
  const mode = effectiveBlindMode(b.rec.config, b.rec.submission.typeKey);
  const forbidden =
    mode === "double"
      ? [...entries(b), ...b.m.identifyingFields]
      : mode === "single"
        ? entryTexts(b)
        : [];
  return [...forbidden, ...identity(b), ...unconfirmed(b), ...b.m.savers, ...b.m.unknownField];
}
/** What a reviewer is shown of the proposal's people under its blind mode: the rest of it. */
function shownToReviewer(b: Built): string[] {
  const mode = effectiveBlindMode(b.rec.config, b.rec.submission.typeKey);
  return mode === "double" ? [] : mode === "single" ? b.m.confirmedNamed : b.m.confirmedEntries;
}

describe("reviewers", () => {
  it("never see what their submission type's blind mode hides, nor anyone unconfirmed", () => {
    fc.assert(
      fc.property(reading, (s) => {
        const b = build(s);
        const out = projectSubmission(reviewer(b), b.rec);
        expect(out?.view).toBe("reviewer");
        expect(findLeaks(out, hiddenFromReviewer(b))).toEqual([]);
        expect(valuesIn(out, b.m.countries)).toEqual([]);
        // ...while still getting what they need to review.
        expect(findLeaks(out, b.m.content)).toEqual(b.m.content);
        // And of its people what the committee's review shows: the proposal's entries for
        // those who confirmed, by their names where names are shown, whole where it is open.
        expect(findLeaks(out, shownToReviewer(b))).toEqual(shownToReviewer(b));
      }),
      RUNS,
    );
  });

  it("are never given what ELMS records of the people who made a work: not under anonymized review, and not under any other", () => {
    // Who made a work, under which name and in what role (spec 08, §2) is for the
    // proposal's people and the conference's chairs. A reviewer's view has none of it, in
    // any phase and under every kind of review; the same proposal shows it to its owner and
    // to a chair.
    fc.assert(
      fc.property(reading, (s) => {
        const b = build(s);
        const out = projectSubmission(reviewer(b), b.rec);
        expect(out?.view).toBe("reviewer");
        expect(findLeaks(out, b.m.entryAliases)).toEqual([]);
        expect(keysIn(out)).not.toContain("entity");
        expect(keysIn(out)).not.toContain("relators");
        const live = b.rec.contributions.filter((c) => c.status !== "declined");
        const owner: PersonViewer = {
          kind: "person",
          personId: b.rec.submission.ownerPersonId,
          siteAdmin: false,
          grants: [],
        };
        for (const viewer of [owner, chair(b)]) {
          const theirs = projectSubmission(viewer, b.rec);
          if (!theirs || !("contributors" in theirs)) continue;
          const shown = (theirs.contributors as { personId: string; entity?: unknown }[]).filter(
            (c) => c.entity,
          );
          // Each person who is on the proposal, and nobody who declined.
          expect(shown.map((c) => c.personId).sort()).toEqual(live.map((c) => c.personId).sort());
        }
      }),
    );
  });

  it("under anonymized review are given nothing the proposal holds about its people, whoever saved it and whatever it says", () => {
    // The scientific committee is double-blind: a reviewer of an anonymized format is given
    // no name, no affiliation, no bio and no link, of anyone on the proposal, and no list of
    // people at all, in any phase in which they read. A bio that names its person, and a link
    // whose address does, change nothing of what the reviewer is given.
    fc.assert(
      fc.property(reading, fc.string(), (s, written) => {
        const b = build(s);
        if (effectiveBlindMode(b.rec.config, b.rec.submission.typeKey) !== "double") return;
        const out = projectSubmission(reviewer(b), b.rec);
        expect(out?.view).toBe("reviewer");
        expect(findLeaks(out, entries(b))).toEqual([]);
        expect(out && "contributors" in out).toBe(false);
        for (const c of b.rec.contributions) {
          if (c.entry) c.entry.bio = `${written} ${c.entry.name} ${c.entry.affiliation}`;
        }
        expect(projectSubmission(reviewer(b), b.rec)).toEqual(out);
      }),
      RUNS,
    );
  });

  it("see nothing when unassigned, conflicted, or outside their pool", () => {
    fc.assert(
      fc.property(reading, fc.nat({ max: 3 }), (s, how) => {
        const b = build(s);
        // Assigned, in the pool, without a conflict, in a phase of review: the reviewer reads it.
        expect(projectSubmission(reviewer(b), b.rec)?.view).toBe("reviewer");
        let viewer = reviewer(b);
        if (how === 0) b.rec.assignments = [];
        if (how === 1 || how === 2) {
          const c: Conflict = {
            id: s.ids[10]!,
            conferenceId: b.conferenceId,
            personId: b.reviewerId,
            submissionId: how === 1 ? b.rec.submission.id : null,
            otherPersonId: how === 2 ? b.ownerId : null,
            kind: how === 1 ? "declared" : "institution",
            declaredBy: "reviewer",
          };
          b.rec.conflicts = [c];
        }
        if (how === 3) viewer = reviewer(b, ["some_other_pool"]);
        expect(projectSubmission(viewer, b.rec)).toBeNull();
      }),
      RUNS,
    );
  });

  it("read their assignments once the conference is in review, and not before", () => {
    // Spec 03, §1.3: a chair assigns from the day the call closes; the reviewer opens the
    // proposal once the phase is `reviewing`. On each side of that line, the same assignment.
    expect(BEFORE_REVIEW).toEqual(["draft", "cfp_open"]);
    expect(READING).toEqual([
      "reviewing",
      "deciding",
      "confirming",
      "scheduling",
      "published",
      "archived",
    ]);
    fc.assert(
      fc.property(beforeReview, fc.constantFrom(...READING), (s, later) => {
        const b = build(s);
        const stranger = strangerLike(reviewer(b));
        // Before review, the assigned reviewer gets what a stranger with the same role gets.
        expect(submissionAccess(reviewer(b), b.rec)).toBe("none");
        expect(submissionAccess(reviewer(b), b.rec)).toBe(submissionAccess(stranger, b.rec));
        expect(projectSubmission(reviewer(b), b.rec)).toBeNull();
        expect(projectCheck(reviewer(b), b.rec, 0)).toBeNull();
        // The phase is all that stands in the way: in review the very same record is theirs.
        const inReview = { ...b.rec, phase: later };
        expect(projectSubmission(reviewer(b), inReview)?.view).toBe("reviewer");
        expect(projectSubmission(stranger, inReview)).toBeNull();
        // A chair's view of it is the same on both sides, the reviewer's id included.
        expect(projectSubmission(chair(b), b.rec)).toEqual(projectSubmission(chair(b), inReview));
        expect(findLeaks(projectSubmission(chair(b), b.rec), [b.reviewerId])).toEqual([
          b.reviewerId,
        ]);
      }),
      RUNS,
    );
  });

  it("a phase that is not one is not a phase of review", () => {
    const b = example();
    for (const phase of ["", "nonsense", "REVIEWING", "reviewing "]) {
      expect(projectSubmission(reviewer(b), { ...b.rec, phase }), phase).toBeNull();
    }
  });

  it("released from a proposal, get what a stranger gets", () => {
    fc.assert(
      fc.property(reading, (s) => {
        const b = build(s);
        // Assigned, they read it. Released, the assignment is no longer there.
        expect(projectSubmission(reviewer(b), b.rec)?.view).toBe("reviewer");
        const rec = released(b);
        const stranger = strangerLike(reviewer(b));
        expect(submissionAccess(reviewer(b), rec)).toBe("none");
        expect(submissionAccess(reviewer(b), rec)).toBe(submissionAccess(stranger, rec));
        expect(projectSubmission(reviewer(b), rec)).toBeNull();
        // And nobody is told that they ever reviewed it: not a chair, and not a chair's agent.
        for (const viewer of [chair(b), agent(chair(b), "M", b.conferenceId)]) {
          const out = projectSubmission(viewer, rec);
          expect(out && "assignedReviewerIds" in out && out.assignedReviewerIds).toEqual([]);
          expect(findLeaks(out, [b.reviewerId, b.rec.assignments[0]!.id])).toEqual([]);
        }
      }),
      RUNS,
    );
  });

  it("get the same view whether or not a cited surname belongs to an author (double-blind)", () => {
    fc.assert(
      fc.property(reading, (s) => {
        const b = build(s);
        if (effectiveBlindMode(b.rec.config, b.rec.submission.typeKey) !== "double") return;
        b.rec.submission.abstract = "As shown before (Quintanilla 2020), electronic literature";
        const a = projectSubmission(reviewer(b), b.rec);
        // The name the proposal has for its owner is what is looked for in anonymized text.
        const own = b.rec.contributions.find((c) => c.personId === b.ownerId)!;
        own.entry = { ...own.entry!, name: "Ana Quintanilla" };
        expect(projectSubmission(chair(b), b.rec)).toMatchObject({ selfIdWarningCount: 1 });
        expect(projectSubmission(reviewer(b), b.rec)).toEqual(a);
      }),
      RUNS,
    );
  });
});

describe("tier M agents (cloud-safe)", () => {
  it("never receive names, contact details, titles, abstracts or field text", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const b = build(s);
        const out = projectSubmission(agent(chair(b), "M", b.conferenceId), b.rec);
        expect(out?.view).toBe("metadata");
        const forbidden = [
          ...identity(b),
          ...unconfirmed(b),
          ...entries(b),
          ...b.m.content,
          ...b.m.identifyingFields,
          ...b.m.otherFields,
          ...b.m.unknownField,
        ];
        expect(findLeaks(out, forbidden)).toEqual([]);
        expect(valuesIn(out, b.m.countries)).toEqual([]);
        if (out?.view === "metadata") {
          expect(typeof out.selfIdWarningCount).toBe("number");
          expect(
            out.contributors.every((c) => ["invited", "confirmed", "declined"].includes(c.status)),
          ).toBe(true);
          // Field keys come from the configuration, never from what was saved.
          const type = b.rec.config.submissionTypes.find((t) => t.key === b.rec.submission.typeKey);
          expect(out.filledFieldKeys).toEqual((type?.fields ?? []).map((f) => f.key).sort());
        }
      }),
      RUNS,
    );
  });

  it("list only configured field keys that hold a value", () => {
    fc.assert(
      fc.property(scenario, fc.nat(), (s, pick) => {
        const b = build(s);
        const type = b.rec.config.submissionTypes.find((t) => t.key === b.rec.submission.typeKey)!;
        // Blank out one configured field (if any): blank text, an empty list, an unticked box,
        // and for a files field no file.
        const blanked = type.fields[pick % Math.max(type.fields.length, 1)];
        if (blanked?.kind === "files") {
          b.rec.submission.files = b.rec.submission.files?.filter(
            (f) => f.fieldKey !== blanked.key,
          );
        } else if (blanked) {
          b.rec.submission.fields[blanked.key] =
            blanked.kind === "boolean" ? false : blanked.kind === "multiselect" ? [] : "  ";
        }
        const out = projectSubmission(agent(chair(b), "M", b.conferenceId), b.rec);
        if (out?.view !== "metadata") throw new Error("expected the metadata view");
        const expected = type.fields
          .filter((f) => f.key !== blanked?.key)
          .map((f) => f.key)
          .sort();
        expect(out.filledFieldKeys).toEqual(expected);
      }),
      RUNS,
    );
  });

  it("get only what is already public once a submission is published, without its people's bios and links", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const b = build(s);
        b.rec.submission.status = "published";
        const out = projectSubmission(agent(chair(b), "M", b.conferenceId), b.rec);
        expect(out?.view).toBe("public");
        expect(
          findLeaks(out, [
            ...identity(b),
            ...entryTexts(b),
            ...b.m.savers,
            ...b.m.otherFields,
            ...b.m.unknownField,
            ...unconfirmed(b),
          ]),
        ).toEqual([]);
        expect(valuesIn(out, b.m.countries)).toEqual([]);
        // The names the program prints are public, as they were: those of the people who
        // confirmed, as the proposal has them.
        expect(findLeaks(out, b.m.confirmedNamed)).toEqual(b.m.confirmedNamed);
      }),
      RUNS,
    );
  });

  it("are never given a bio or a link of anyone on a proposal: in any status, whoever their owner is", () => {
    // An agent of tier M runs on someone else's computers. What a person wrote about
    // themself is never handed to one (spec 05, §1.4), also once it is public: whoever its
    // owner is to the proposal (its chair, its owner, a co-author, its reviewer, a stranger,
    // a site admin), whatever the status and the phase.
    fc.assert(
      fc.property(
        scenario,
        fc.constantFrom(...SubmissionStatus.options),
        fc.boolean(),
        fc.constantFrom<"chair" | "owner" | "coauthor" | "reviewer" | "stranger">(
          "chair",
          "owner",
          "coauthor",
          "reviewer",
          "stranger",
        ),
        fc.boolean(),
        fc.boolean(),
        (s, status, sentIn, who, chairs, siteAdmin) => {
          const b = build(s);
          b.rec.submission.status = status;
          b.rec.submission.submittedAt =
            status === "draft" || !sentIn ? null : b.rec.submission.submittedAt;
          const personId =
            who === "chair"
              ? b.chairId
              : who === "owner"
                ? b.ownerId
                : who === "coauthor"
                  ? (b.rec.contributions[1]?.personId ?? b.ownerId)
                  : who === "reviewer"
                    ? b.reviewerId
                    : "99999999-9999-4999-8999-999999999999";
          const owner: PersonViewer = {
            kind: "person",
            personId,
            siteAdmin,
            grants: [
              ...(chairs
                ? [{ conferenceId: b.conferenceId, role: "chair" as const, scope: [] }]
                : []),
              ...(who === "reviewer"
                ? [{ conferenceId: b.conferenceId, role: "reviewer" as const, scope: [] }]
                : []),
            ],
          };
          const out = projectSubmission(agent(owner, "M", b.conferenceId), b.rec);
          expect(findLeaks(out, entryTexts(b))).toEqual([]);
          expect(findLeaks(out, [...profileOnly(b), ...b.m.emails, ...b.m.savers])).toEqual([]);
          // While it is not published, nothing of its people at all.
          if (status !== "published") expect(findLeaks(out, entries(b))).toEqual([]);
        },
      ),
      { numRuns: 1000 },
    );
  });
});

describe("tier C agents (local models)", () => {
  it("see exactly what their owner sees, with a number in place of each field's files", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const b = build(s);
        const owner = chair(b);
        const theirs = projectSubmission(owner, b.rec);
        // No agent is given a file or its description (spec 05, §1.5): where the owner's view
        // lists a format's files, the agent's says how many each field holds. A view of a
        // format that asks for no files is the owner's own, as it always was.
        let expected: unknown = theirs;
        if (theirs && "files" in theirs && theirs.files) {
          const { files, ...rest } = theirs;
          const fileCounts: Record<string, number> = {};
          for (const f of files) fileCounts[f.fieldKey] = (fileCounts[f.fieldKey] ?? 0) + 1;
          expected = { ...rest, fileCounts };
        }
        expect(projectSubmission(agent(owner, "C", b.conferenceId), b.rec)).toEqual(expected);
      }),
      RUNS,
    );
  });
});

describe("agents in general", () => {
  it("get nothing for other conferences or when their owner does not chair", () => {
    fc.assert(
      fc.property(scenario, fc.constantFrom<Tier>("M", "C"), (s, tier) => {
        const b = build(s);
        expect(projectSubmission(agent(chair(b), tier, s.ids[9]!), b.rec)).toBeNull();
        expect(projectSubmission(agent(reviewer(b), tier, b.conferenceId), b.rec)).toBeNull();
      }),
      RUNS,
    );
  });
});

describe("contributors and invitations", () => {
  const asPerson = (personId: string, grants: PersonViewer["grants"] = []): PersonViewer => ({
    kind: "person",
    personId,
    siteAdmin: false,
    grants,
  });

  /** The addresses the owner typed for people still invited. */
  const invitedAddresses = (b: Built) =>
    b.rec.contributions.flatMap((c) =>
      c.status === "invited" && c.invitedEmail ? [c.invitedEmail] : [],
    );
  /** The entries of everyone who is on the proposal: confirmed or invited, never declined. */
  const liveEntries = (b: Built) => [...b.m.confirmedEntries, ...b.m.invitedEntries];
  /** The account addresses of the people who confirmed. */
  const confirmedAddresses = (b: Built) =>
    b.rec.contributions.flatMap((c) =>
      c.status === "confirmed" ? [b.rec.people.get(c.personId)?.email ?? ""] : [],
    );

  it("the owner and co-authors see everyone on the proposal by its entries: never a profile, and nothing of whoever declined", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const b = build(s);
        for (const c of b.rec.contributions.filter((x) => x.status === "confirmed")) {
          const out = projectSubmission(asPerson(c.personId), b.rec);
          expect(out?.view).toBe("submitter");
          expect(
            findLeaks(out, [
              ...profileOnly(b),
              ...b.m.unconfirmedProfile,
              ...chairOnly(b),
              ...b.m.declinedTyped,
              ...b.m.declinedEntries,
              ...b.m.declinedSaved,
            ]),
          ).toEqual([]);
          expect(valuesIn(out, b.m.countries)).toEqual([]);
          // The proposal's entries for whoever is on it, whole, with who saved each and when;
          // the address of someone confirmed is their account's, of someone invited the one
          // the owner typed.
          const shown = [...liveEntries(b), ...confirmedAddresses(b), ...invitedAddresses(b)];
          expect(findLeaks(out, shown)).toEqual(shown);
          expect(findLeaks(out, [SAVER])).toEqual([SAVER]);
          // What the owner typed of an invited person's name is where their entry began, and
          // is not what is shown: the entry is.
          const typedNames = b.rec.contributions.flatMap((x) =>
            x.status === "invited" ? [x.invitedName ?? "", x.invitedAffiliation ?? ""] : [],
          );
          expect(findLeaks(out, typedNames)).toEqual([]);
        }
      }),
      RUNS,
    );
  });

  it("chairs see everyone on the proposal by its entries, whoever declined only as typed, and of an account only what no entry holds", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const b = build(s);
        const out = projectSubmission(chair(b), b.rec);
        expect(out?.view).toBe("chair");
        // Never a profile's name, affiliation or bio, of anyone; never anything of the
        // account of someone who has not confirmed; never an entry of someone who declined.
        expect(
          findLeaks(out, [
            ...profileOnly(b),
            ...b.m.unconfirmedProfile,
            ...b.m.declinedEntries,
            ...b.m.declinedSaved,
          ]),
        ).toEqual([]);
        expect(valuesIn(out, b.m.unconfirmedCountries)).toEqual([]);
        // The entries of whoever is on it, whole; whoever declined, and the address of
        // whoever is invited, as the owner typed them.
        const typed = [...b.m.invitedTyped, ...b.m.declinedTyped];
        expect(findLeaks(out, typed)).toEqual(typed);
        expect(findLeaks(out, liveEntries(b))).toEqual(liveEntries(b));
        // Of a confirmed person's account: the address, the pronouns and the ORCID iD.
        const confirmed = (xs: string[]) => xs.filter((x) => !b.m.unconfirmedProfile.includes(x));
        const account = confirmed([...b.m.emails, ...b.m.pronouns, ...b.m.orcids]);
        expect(findLeaks(out, account)).toEqual(account);
        const countries = b.m.countries.filter((c) => !b.m.unconfirmedCountries.includes(c));
        expect(valuesIn(out, countries)).toEqual([...countries].sort());
      }),
      RUNS,
    );
  });

  it("an invited contributor appears to chairs by the proposal's entry, and one who declined exactly as the owner typed them", () => {
    const b = example();
    const out = projectSubmission(chair(b), b.rec);
    if (out?.view !== "chair") throw new Error("expected the chair view");
    const [owner, invited, declined] = out.contributors;
    expect(owner).toMatchObject({
      status: "confirmed",
      displayName: "LISTED0x00000000",
      affiliation: "HOUSE0x00000000",
      bio: "VITA0x00000000",
      link: "https://folio0x00000000.example/work",
      savedBy: SAVER,
      savedAt: "2027-01-10T09:00:00Z",
      email: "mail0x00000000@example.test",
    });
    expect(owner?.pronouns).toBe("PRON0x00000000");
    expect(owner?.country).toBe("AR");
    // Invited: the entry, the address the owner typed, and nothing of an account.
    expect(invited).toMatchObject({
      status: "invited",
      displayName: "LISTED1x00000000",
      affiliation: "HOUSE1x00000000",
      bio: "VITA1x00000000",
      link: "https://folio1x00000000.example/work",
      email: "invmb1x00000000@example.test",
      country: null,
      pronouns: null,
      orcid: null,
    });
    // Declined: what the owner typed when inviting, and no entry, whatever the row holds.
    expect(declined).toMatchObject({
      status: "declined",
      displayName: "INVNM2x00000000",
      email: "invmb2x00000000@example.test",
      affiliation: "INVORG2x00000000",
      bio: null,
      link: null,
      savedBy: null,
      savedAt: null,
      country: null,
      pronouns: null,
      orcid: null,
    });
    // No view holds a profile's bios any more: there is no such key.
    expect(JSON.stringify(out)).not.toContain('"bios"');
  });

  it("an invitee sees the submission but nobody's email, and no unconfirmed profile", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const b = build(s);
        const invitee = b.rec.contributions.find((c) => c.status === "invited");
        if (!invitee) return;
        const out = projectSubmission(asPerson(invitee.personId), b.rec);
        expect(out?.view).toBe("invitee");
        const typedEmails = b.rec.contributions
          .map((c) => c.invitedEmail)
          .filter((e): e is string => !!e);
        expect(
          findLeaks(out, [
            ...profileOnly(b),
            ...b.m.emails,
            ...typedEmails,
            ...b.m.unconfirmedProfile,
            ...chairOnly(b),
            ...b.m.declinedTyped,
            ...b.m.declinedEntries,
            ...b.m.declinedSaved,
          ]),
        ).toEqual([]);
        expect(valuesIn(out, b.m.countries)).toEqual([]);
        // One of the proposal's people: they read its entries, their own among them.
        expect(findLeaks(out, liveEntries(b))).toEqual(liveEntries(b));
      }),
      RUNS,
    );
  });

  it("someone who is only invited is given what a confirmed person is, without anyone's address, and nothing more", () => {
    // The page of someone who has confirmed shows them the whole form (the answers to the
    // format's own questions and their pictures); the page of someone who is only invited
    // does not. What each is GIVEN is decided here, and is pinned as it stands: an invited
    // person's view is a confirmed person's without the addresses, key for key. Whatever a
    // confirmed person is given from now on has to be decided for the invited one on purpose.
    fc.assert(
      fc.property(scenario, (s) => {
        const b = build(s);
        const invited = b.rec.contributions.find((c) => c.status === "invited");
        const confirmedOne = b.rec.contributions.find((c) => c.status === "confirmed");
        if (!invited || !confirmedOne) return;
        const theirs = projectSubmission(asPerson(invited.personId), b.rec);
        const whole = projectSubmission(asPerson(confirmedOne.personId), b.rec);
        if (theirs?.view !== "invitee" || whole?.view !== "submitter") {
          throw new Error(`views: ${theirs?.view}, ${whole?.view}`);
        }
        expect(theirs).toEqual({
          ...whole,
          view: "invitee",
          contributors: whole.contributors.map((c) => ({ ...c, email: null })),
        });
        expect(Object.keys(theirs).sort()).toEqual(Object.keys(whole).sort());
      }),
      RUNS,
    );
  });

  it("someone who declined is no longer a contributor and sees nothing", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const b = build(s);
        const declined = b.rec.contributions.find((c) => c.status === "declined");
        if (!declined) return;
        expect(projectSubmission(asPerson(declined.personId), b.rec)).toBeNull();
      }),
      RUNS,
    );
  });

  it("a chair who is also a contributor sees only the submitter view", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const b = build(s);
        const out = projectSubmission(chair(b, b.ownerId), b.rec);
        expect(out?.view).toBe("submitter");
        expect(findLeaks(out, [b.reviewerId, ...b.m.bios, ...chairOnly(b)])).toEqual([]);
      }),
      RUNS,
    );
  });

  it("a chair-contributor's tier M agent never learns who reviews their submission", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const b = build(s);
        const out = projectSubmission(agent(chair(b, b.ownerId), "M", b.conferenceId), b.rec);
        expect(out?.view).toBe("metadata");
        expect(findLeaks(out, [b.reviewerId])).toEqual([]);
        expect(out && "assignedReviewerIds" in out).toBe(false);
      }),
      RUNS,
    );
  });

  it("a chair-contributor's tier M agent sees no more people than the chair's own view", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const b = build(s);
        const own = projectSubmission(chair(b, b.ownerId), b.rec);
        const out = projectSubmission(agent(chair(b, b.ownerId), "M", b.conferenceId), b.rec);
        if (own?.view !== "submitter" || out?.view !== "metadata") {
          throw new Error("expected the submitter and metadata views");
        }
        const declined = b.rec.contributions
          .filter((c) => c.status === "declined")
          .map((c) => c.personId);
        expect(findLeaks(out, declined)).toEqual([]);
        expect(out.contributors.map((c) => c.personId)).toEqual(
          own.contributors.map((c) => c.personId),
        );
        // A chair who is not a contributor still sees everyone, declined people included.
        const managed = projectSubmission(agent(chair(b), "M", b.conferenceId), b.rec);
        expect(findLeaks(managed, declined)).toEqual(declined);
      }),
      RUNS,
    );
  });

  it("work never submitted is visible to contributors only, whatever its status", () => {
    fc.assert(
      fc.property(scenario, fc.constantFrom<SubmissionStatus>("draft", "withdrawn"), (s, st) => {
        const b = build(s);
        b.rec.submission.status = st;
        b.rec.submission.submittedAt = null;
        expect(projectSubmission(chair(b), b.rec)).toBeNull();
        expect(projectSubmission(reviewer(b), b.rec)).toBeNull();
        expect(projectSubmission(agent(chair(b), "C", b.conferenceId), b.rec)).toBeNull();
        expect(projectSubmission(asPerson(b.ownerId), b.rec)?.view).toBe("submitter");
      }),
      RUNS,
    );
  });

  it("the public sees published work only, confirmed people only by the proposal's entries, without private fields", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const b = build(s);
        // Nothing of anyone until it is published: no entry, in any other status.
        expect(projectSubmission({ kind: "public" }, b.rec)).toBeNull();
        b.rec.submission.status = "published";
        const out = projectSubmission({ kind: "public" }, b.rec);
        expect(out?.view).toBe("public");
        expect(
          findLeaks(out, [
            ...identity(b),
            ...b.m.savers,
            ...b.m.otherFields,
            ...b.m.unknownField,
            ...unconfirmed(b),
          ]),
        ).toEqual([]);
        expect(valuesIn(out, b.m.countries)).toEqual([]);
        // What the program prints of the people who confirmed: their entries, whole.
        expect(findLeaks(out, b.m.confirmedEntries)).toEqual(b.m.confirmedEntries);
      }),
      RUNS,
    );
  });

  it("a profile's name, affiliation and bios are in no view of a proposal, and neither is the entry of someone who declined: for anyone", () => {
    // The profile stays the account's own (spec 05, §1.4), and an entry goes when its person
    // declines or leaves. Both hold for every viewer there is, in every status: the owner, a
    // co-author, an invitee, someone who declined, a chair, a chair who is on it, the
    // reviewer, the public, and an agent of either tier.
    fc.assert(
      fc.property(scenario, fc.constantFrom(...SubmissionStatus.options), (s, status) => {
        const b = build(s);
        b.rec.submission.status = status;
        const never = [...profileOnly(b), ...b.m.declinedEntries, ...b.m.declinedSaved];
        const viewers = [
          ...b.rec.contributions.map((c) => asPerson(c.personId)),
          chair(b),
          chair(b, b.ownerId),
          reviewer(b),
          { kind: "public" as const },
          agent(chair(b), "M", b.conferenceId),
          agent(chair(b), "C", b.conferenceId),
          agent(chair(b, b.ownerId), "M", b.conferenceId),
          agent(chair(b, b.ownerId), "C", b.conferenceId),
        ];
        for (const viewer of viewers) {
          expect(findLeaks(projectSubmission(viewer, b.rec), never)).toEqual([]);
        }
      }),
      RUNS,
    );
  });
});

describe("the submission check", () => {
  it("tells a contributor only their own cap count, never other people or submissions", () => {
    fc.assert(
      fc.property(scenario, fc.nat({ max: 5 }), (s, own) => {
        const b = build(s);
        const out = projectCheck(
          { kind: "person", personId: b.ownerId, siteAdmin: false, grants: [] },
          b.rec,
          own,
        );
        expect(out).not.toBeNull();
        const cap = b.rec.config.rules.presenterCap;
        expect(out?.presenterCap).toEqual(cap ? { count: own, max: cap.max } : null);
        const others = b.rec.contributions.map((c) => c.personId);
        expect(findLeaks(out, [...others, b.reviewerId, b.rec.submission.id])).toEqual([]);
        expect(
          out?.selfIdentification.every((w) => Object.keys(w).sort().join() === "kind,path"),
        ).toBe(true);
      }),
      RUNS,
    );
  });

  it("notes whoever is on the proposal without a bio, or with one longer than the conference's limit: by its entries, never a profile", () => {
    const words = (n: number) => Array.from({ length: n }, (_, i) => `palabra${i}`).join(" ");
    const b = example({
      nContrib: 5,
      statuses: ["confirmed", "confirmed", "invited", "confirmed", "declined", "confirmed"],
    });
    const max = b.rec.config.rules.bio?.maxWords;
    expect(max).toBe(300);
    expect(b.rec.config.rules.bio?.requested).toBe(true);
    const [owner, coauthor, invitee, other, gone] = b.rec.contributions;
    const bio = (c: Contribution | undefined, text: string | null) => {
      if (c?.entry) c.entry.bio = text;
    };
    // Over the limit; exactly at it; over it and only invited; none at all; and someone who
    // declined, whose entry (no row should hold one) counts for nothing.
    bio(owner, words(301));
    bio(coauthor, words(300));
    bio(invitee, `${words(300)}, ${words(1)}.`);
    bio(other, "  ");
    bio(gone, words(400));
    // Every profile is long, and has bios: none of it is read.
    for (const p of b.rec.people.values()) p.bios = { es: words(500), en: words(500) };
    const viewer: PersonViewer = {
      kind: "person",
      personId: b.ownerId,
      siteAdmin: false,
      grants: [],
    };
    expect(projectCheck(viewer, b.rec, 0)).toMatchObject({ longBios: [0, 2], missingBios: [3] });
    // Without profiles at all, the same.
    expect(projectCheck(viewer, { ...b.rec, people: new Map() }, 0)).toMatchObject({
      longBios: [0, 2],
      missingBios: [3],
    });
    // Without bio rules, nothing is too long and nothing is missing.
    b.rec.config = CONFIGS[0]!;
    expect(b.rec.config.rules.bio).toBeUndefined();
    expect(projectCheck(viewer, b.rec, 0)).toMatchObject({ longBios: [], missingBios: [] });
  });

  it("is not available to reviewers, strangers or agents", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const b = build(s);
        expect(projectCheck(reviewer(b), b.rec, 0)).toBeNull();
        expect(
          projectCheck(
            { kind: "person", personId: "stranger", siteAdmin: false, grants: [] },
            b.rec,
            0,
          ),
        ).toBeNull();
        expect(projectCheck(agent(chair(b), "C", b.conferenceId), b.rec, 0)).toBeNull();
      }),
      RUNS,
    );
  });
});

describe("track chairs", () => {
  it("chair only their own tracks", () => {
    const b = build({
      config: CONFIGS[0]!,
      phase: "cfp_open",
      typePick: 1,
      nContrib: 1,
      statuses: ["confirmed", "confirmed", "confirmed", "confirmed", "confirmed", "confirmed"],
      status: "submitted",
      ids: Array.from(
        { length: 12 },
        (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      ),
      unknownField: false,
    });
    b.rec.submission.trackKey = "narratives_worlds";
    const tc = (scope: string[]): PersonViewer => ({
      kind: "person",
      personId: b.chairId,
      siteAdmin: false,
      grants: [{ conferenceId: b.conferenceId, role: "track_chair", scope }],
    });
    expect(submissionAccess(tc(["narratives_worlds"]), b.rec)).toBe("chair");
    expect(submissionAccess(tc([]), b.rec)).toBe("chair");
    expect(submissionAccess(tc(["hypertexts_fictions"]), b.rec)).toBe("none");
  });
});

/**
 * Test proposals (spec 04) are kept apart from everything real, and the other way round. Both
 * properties are over anyone at all: a viewer here is made of every part a viewer can have,
 * the parts that go together and the ones that never should (a test person with a chair's
 * grants, a real person on a test proposal's row), since the policy is what holds when a row
 * of the database is wrong.
 */
describe("test proposals and test people", () => {
  const ELSEWHERE = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const STRANGER = "99999999-9999-4999-8999-999999999999";

  type Who = {
    /** Whose id they carry: nobody's, the assigned reviewer's, the chair's, or a contributor's. */
    id: "stranger" | "reviewer" | "chair" | number;
    /**
     * `scope` is a track for a track chair and a committee for a reviewer: none (all of them),
     * the proposal's own, or another one.
     */
    roles: { role: ConferenceRole; here: boolean; scope: "all" | "its" | "another" }[];
    siteAdmin: boolean;
    testOf: "nowhere" | "here" | "elsewhere";
    /** A chair's session acting as them ("View as"). Only a test person is ever acted as. */
    acting: boolean;
    /** Themselves, or an agent of theirs: either tier, a token for this conference or another. */
    as: "person" | Tier;
    tokenHere: boolean;
    /** A conflict with the proposal is on record for them. */
    conflicted: boolean;
  };
  const who: fc.Arbitrary<Who> = fc.record({
    id: fc.oneof(
      fc.constantFrom<"stranger" | "reviewer" | "chair">("stranger", "reviewer", "chair"),
      fc.integer({ min: 0, max: 5 }),
    ),
    roles: fc.array(
      fc.record({
        role: fc.constantFrom(...ConferenceRole.options),
        here: fc.boolean(),
        scope: fc.constantFrom<"all" | "its" | "another">("all", "its", "another"),
      }),
      { maxLength: 4 },
    ),
    siteAdmin: fc.boolean(),
    testOf: fc.constantFrom<Who["testOf"]>("nowhere", "here", "elsewhere"),
    acting: fc.boolean(),
    as: fc.constantFrom<Who["as"]>("person", "person", "person", "M", "C"),
    tokenHere: fc.boolean(),
    conflicted: fc.constantFrom(false, false, false, true),
  });

  const TRACK = "its_track";
  /** The record, in any status, sent in or never, in a track, as a test proposal or a real one. */
  function proposal(b: Built, status: SubmissionStatus, sentIn: boolean, test: boolean): Built {
    b.rec.submission.status = status;
    b.rec.submission.submittedAt = status === "draft" || !sentIn ? null : "2027-02-01T12:00:00Z";
    b.rec.submission.trackKey = TRACK;
    if (test) b.rec.submission.test = true;
    return b;
  }
  const idOf = (b: Built, w: Who): string =>
    w.id === "stranger"
      ? STRANGER
      : w.id === "reviewer"
        ? b.reviewerId
        : w.id === "chair"
          ? b.chairId
          : (b.rec.contributions[w.id]?.personId ?? STRANGER);
  function personOf(b: Built, w: Who): PersonViewer {
    const testOf =
      w.testOf === "here" ? b.conferenceId : w.testOf === "elsewhere" ? ELSEWHERE : null;
    return {
      kind: "person",
      personId: idOf(b, w),
      siteAdmin: w.siteAdmin,
      grants: w.roles.map((r) => ({
        conferenceId: r.here ? b.conferenceId : ELSEWHERE,
        role: r.role,
        scope:
          r.scope === "all"
            ? []
            : r.scope === "another"
              ? ["another_one"]
              : [r.role === "reviewer" ? poolOf(b) : TRACK],
      })),
      ...(testOf ? { testOf } : {}),
      ...(testOf && w.acting ? { acting: { by: b.chairId, conferenceId: testOf } } : {}),
    };
  }
  const poolOf = (b: Built) =>
    findType(b.rec.config, b.rec.submission.typeKey)?.reviewPool ?? "no_pool";
  /** The record with a conflict on record for whoever `w` is, where `w` says so. */
  function withConflict(b: Built, w: Who): SubmissionRecord {
    if (!w.conflicted) return b.rec;
    const conflict: Conflict = {
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      conferenceId: b.conferenceId,
      personId: idOf(b, w),
      submissionId: b.rec.submission.id,
      otherPersonId: null,
      kind: "declared",
      declaredBy: "reviewer",
    };
    return { ...b.rec, conflicts: [conflict] };
  }
  const viewerOf = (b: Built, w: Who): PersonViewer | AgentViewer =>
    w.as === "person"
      ? personOf(b, w)
      : agent(personOf(b, w), w.as, w.tokenHere ? b.conferenceId : ELSEWHERE);
  const everything = (b: Built) => [
    ...identity(b),
    ...unconfirmed(b),
    ...entries(b),
    ...b.m.savers,
    ...b.m.content,
    ...b.m.identifyingFields,
    ...b.m.otherFields,
    ...b.m.unknownField,
  ];

  it("a test proposal is given to its own test people, to the test reviewers assigned to it and, once sent in, to the chair group: to nobody else, in any status", () => {
    fc.assert(
      fc.property(
        scenario,
        fc.constantFrom(...SubmissionStatus.options),
        fc.boolean(),
        who,
        (s, status, sentIn, w) => {
          const b = proposal(build(s), status, sentIn, true);
          const rec = withConflict(b, w);
          const out = projectSubmission(viewerOf(b, w), rec);
          expect(projectSubmission({ kind: "public" }, rec)).toBeNull();

          const person = w.as === "person";
          const row = typeof w.id === "number" ? b.rec.contributions[w.id] : undefined;
          const itsOwn =
            person && w.testOf === "here" && row !== undefined
              ? row.status === "confirmed"
                ? "submitter"
                : row.status === "invited"
                  ? "invitee"
                  : null
              : null;
          // The chair group: its chairs and admins and the site admins, as real people.
          const chairs =
            person &&
            w.testOf === "nowhere" &&
            (w.siteAdmin ||
              w.roles.some((r) => r.here && (r.role === "chair" || r.role === "admin")));
          // Its reviewer: a test person of this conference who carries the assigned reviewer's
          // id and holds the reviewer's role here for its committee (the first such grant is
          // the one read), with no conflict on record, while it is something reviewers read.
          const reviews = w.roles.find((r) => r.here && r.role === "reviewer");
          const itsReviewer =
            person &&
            w.testOf === "here" &&
            w.id === "reviewer" &&
            reviews !== undefined &&
            reviews.scope !== "another" &&
            !w.conflicted &&
            NOT_PUBLISHED.includes(status);
          const wasSentIn = b.rec.submission.submittedAt !== null;
          if (itsOwn) expect(out?.view).toBe(itsOwn);
          else if (chairs && wasSentIn) expect(out?.view).toBe("chair");
          else if (itsReviewer && wasSentIn) {
            // The reviewer's view and no more: exactly what a real reviewer of the same
            // proposal, were it real and its conference in review, is given.
            const real = build({ ...s, phase: "reviewing" });
            real.rec.submission.status = status;
            real.rec.submission.trackKey = TRACK;
            expect(out?.view).toBe("reviewer");
            expect(out).toEqual(projectSubmission(reviewer(real), real.rec));
            expect(findLeaks(out, hiddenFromReviewer(b))).toEqual([]);
            expect(valuesIn(out, b.m.countries)).toEqual([]);
          } else {
            expect(out).toBeNull();
            expect(findLeaks(out, everything(b))).toEqual([]);
          }
        },
      ),
      { numRuns: 3000 },
    );
  });

  it("an assigned test reviewer, a released one, the other committee's and a test author: what each can learn", () => {
    // At a conference that is not in review: a test proposal is reviewed whatever the phase.
    const b = proposal(example({ phase: "cfp_open" }), "submitted", true, true);
    const testReviewer = (over: Partial<Who> = {}): Who => ({
      id: "reviewer",
      roles: [{ role: "reviewer", here: true, scope: "its" }],
      siteAdmin: false,
      testOf: "here",
      acting: true,
      as: "person",
      tokenHere: true,
      conflicted: false,
      ...over,
    });
    const view = (w: Who, rec = withConflict(b, w)) => projectSubmission(viewerOf(b, w), rec);
    // An assigned test reviewer, whatever the phase: the reviewer's view under the committee's
    // blind mode. Names, addresses and the identifying fields stay hidden where it is double.
    const assigned = view(testReviewer());
    expect(assigned?.view).toBe("reviewer");
    expect(findLeaks(assigned, hiddenFromReviewer(b))).toEqual([]);
    expect(findLeaks(assigned, b.m.content)).toEqual(b.m.content);
    // And nothing of who else is on it as a reviewer, or of anyone's id.
    expect(findLeaks(assigned, [b.reviewerId, b.chairId, b.ownerId])).toEqual([]);
    // Released: the assignment is no longer there, and neither is the proposal.
    expect(view(testReviewer(), released(b))).toBeNull();
    // The other committee's test reviewer, and one with a conflict on record.
    expect(
      view(testReviewer({ roles: [{ role: "reviewer", here: true, scope: "another" }] })),
    ).toBeNull();
    expect(view(testReviewer({ conflicted: true }))).toBeNull();
    // A real reviewer with the same assignment and committee has nothing of it. A real one
    // who chairs too is given it as a chair, and is not its reviewer: they write no review.
    expect(view(testReviewer({ testOf: "nowhere", acting: false }))).toBeNull();
    const chairToo = testReviewer({
      testOf: "nowhere",
      acting: false,
      roles: [
        { role: "chair", here: true, scope: "all" },
        { role: "reviewer", here: true, scope: "its" },
      ],
    });
    expect(view(chairToo)?.view).toBe("chair");
    expect(isReviewerOf(viewerOf(b, chairToo), b.rec)).toBe(false);
    expect(isReviewerOf(viewerOf(b, testReviewer()), b.rec)).toBe(true);
    // A test reviewer of another conference, and any agent of the test reviewer.
    expect(view(testReviewer({ testOf: "elsewhere" }))).toBeNull();
    expect(view(testReviewer({ as: "C" }))).toBeNull();
    expect(view(testReviewer({ as: "M" }))).toBeNull();
    // A test author: the one on it has it as an author has theirs, with nothing of who
    // reviews it; the other test author has nothing of it.
    const itsAuthor = view(testReviewer({ id: 0, roles: [] }));
    expect(itsAuthor?.view).toBe("submitter");
    expect(findLeaks(itsAuthor, [b.reviewerId])).toEqual([]);
    expect(view(testReviewer({ id: "stranger", roles: [] }))).toBeNull();
    // And no author is shown a review, or that one exists: the reviewer's own is the reviewer's.
    const author = viewerOf(b, testReviewer({ id: 0, roles: [] }));
    expect(projectOwnReview(author, b.rec, null)).toBeNull();
    expect(projectOwnReview(viewerOf(b, testReviewer()), b.rec, null)?.open).toBe(true);
    // Once it is withdrawn or back to a draft, its reviewer has nothing of it.
    for (const status of ["withdrawn", "draft"] as const) {
      const gone = proposal(example({ phase: "reviewing" }), status, true, true);
      expect(projectSubmission(viewerOf(gone, testReviewer()), gone.rec)).toBeNull();
    }
  });

  it("a test person is given of a real proposal what the public is, whoever a row says they are", () => {
    fc.assert(
      fc.property(
        scenarioIn(CONFERENCE_PHASES),
        fc.constantFrom(...SubmissionStatus.options),
        fc.boolean(),
        who,
        fc.constantFrom<"here" | "elsewhere">("here", "elsewhere"),
        (s, status, sentIn, w, testOf) => {
          const b = proposal(build(s), status, sentIn, false);
          const forPublic = projectSubmission({ kind: "public" }, b.rec);
          expect(forPublic === null).toBe(status !== "published");
          // The owner, a co-author, the assigned reviewer or the chair, by id; any roles, a site
          // admin even; themselves or an agent of theirs: and a test person all the same.
          const out = projectSubmission(viewerOf(b, { ...w, testOf }), b.rec);
          // An agent whose token is for another conference is given nothing of this one, as
          // ever; and an agent of tier M what the public is without the people's bios and
          // links, as ever too (spec 05, §1.4).
          const forM =
            forPublic?.view === "public"
              ? {
                  ...forPublic,
                  contributors: forPublic.contributors.map(({ bio: _b, link: _l, ...c }) => c),
                }
              : forPublic;
          expect(out).toEqual(
            w.as !== "person" && !w.tokenHere ? null : w.as === "M" ? forM : forPublic,
          );
          if (status !== "published") expect(findLeaks(out, everything(b))).toEqual([]);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("choices about emails are a reviewer's and a chair's at a conference that is not archived: in an archived one, a test reviewer's at its own conference and nobody else's", () => {
    fc.assert(
      fc.property(scenario, fc.constantFrom(...CONFERENCE_PHASES), who, (s, phase, w) => {
        const b = build({ ...s, phase });
        const conference = { id: b.conferenceId, slug: "k", phase, config: b.rec.config };
        const out = projectEmailChoices(viewerOf(b, w), conference, null);
        const person = w.as === "person";
        const holds = (roles: ConferenceRole[]) =>
          w.roles.some((r) => r.here && roles.includes(r.role));
        // A test person is a reviewer at its own conference only, and a chair nowhere.
        const reviewer = person && holds(["reviewer"]) && w.testOf !== "elsewhere";
        const chairs = person && holds(["chair", "admin"]) && w.testOf === "nowhere";
        // The rule the reviews follow: a test reviewer's are there whatever the phase.
        const shown = (reviewer || chairs) && (phase !== "archived" || w.testOf === "here");
        if (shown) {
          expect(out?.reviewer === null).toBe(!reviewer);
          expect(out?.chair === null).toBe(!chairs);
        } else {
          expect(out).toBeNull();
        }
      }),
      { numRuns: 2000 },
    );
  });

  it("a decision and the reviewers' comments are the proposal's confirmed people's once it is sent: a test proposal's its test people's, a real one's its real people's, and nobody else's", () => {
    const COMMENT = "MARK-comment-for-the-authors-KRAM";
    fc.assert(
      fc.property(
        scenario,
        fc.constantFrom(...SubmissionStatus.options),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        who,
        (s, status, sentIn, test, told, w) => {
          const b = proposal(build(s), status, sentIn, test);
          const rec = withConflict(b, w);
          const decision: Decision = {
            id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
            conferenceId: b.conferenceId,
            submissionId: rec.submission.id,
            outcome: "accepted",
            decidedByPersonId: b.chairId,
            decidedAt: "2027-02-01T12:00:00Z",
            sentAt: told ? "2027-02-02T12:00:00Z" : null,
            sentByPersonId: told ? b.chairId : null,
            comments: told ? [COMMENT] : null,
          };
          const viewer = viewerOf(b, w);
          const person = w.as === "person";
          const row = typeof w.id === "number" ? b.rec.contributions[w.id] : undefined;
          // Its own confirmed people, of its own world, in person: a test proposal's are test
          // people of its conference, a real one's are real people.
          const itsOwn =
            person &&
            row?.status === "confirmed" &&
            (test ? w.testOf === "here" : w.testOf === "nowhere");
          const out = projectAuthorDecision(viewer, rec, [decision]);
          if (itsOwn && told) {
            expect(out).toMatchObject({ outcome: "accepted", comments: [COMMENT] });
          } else {
            // Nobody else, and nobody before it is sent: an invited person, its reviewer, a
            // chair, a stranger, the public, an agent of either tier, anyone of the other world.
            expect(out).toBeNull();
          }
          // What a chair is shown of it never holds the comments. For a test proposal it is
          // the chair group's, as real people and in person, once the proposal was sent in.
          const section = projectProposalDecision(
            viewer,
            {
              conferenceId: b.conferenceId,
              config: rec.config,
              phase: rec.phase,
              ...(test ? { test: true } : {}),
              submissions: [rec],
              decisions: [decision],
              reviews: [],
            },
            rec.submission.id,
          );
          expect(findLeaks(section, [COMMENT])).toEqual([]);
          if (test) {
            const chairs =
              person &&
              w.testOf === "nowhere" &&
              (w.siteAdmin ||
                w.roles.some((r) => r.here && (r.role === "chair" || r.role === "admin")));
            expect(section !== null).toBe(chairs && rec.submission.submittedAt !== null);
          }
        },
      ),
      { numRuns: 3000 },
    );
  });
});

describe("a proposal's files (spec 05, §1.5)", () => {
  /** A proposal of the made-up call that asks for files, in a format under any kind of review. */
  const withFiles = (phases: readonly ConferencePhase[]) =>
    scenarioIn(phases).map((s) => ({ ...s, config: FILES_CALL }));
  const filesOf = (b: Built) => b.rec.submission.files ?? [];
  const allFiles = (b: Built) => [...b.m.files.identifying, ...b.m.files.other];
  const modeOf = (b: Built) => effectiveBlindMode(b.rec.config, b.rec.submission.typeKey);
  const asPerson = (personId: string): PersonViewer => ({
    kind: "person",
    personId,
    siteAdmin: false,
    grants: [],
  });
  /** The ids of the files a view lists. */
  const listed = (out: unknown): string[] =>
    out && typeof out === "object" && "files" in out && Array.isArray(out.files)
      ? out.files.map((f: { id: string }) => f.id)
      : [];
  /** The numbers a view gives for its format's files fields, where it gives any. */
  const counted = (out: unknown): unknown =>
    out && typeof out === "object" && "fileCounts" in out ? out.fileCounts : undefined;

  it("every scenario here has files under an identifying field and under one that is not", () => {
    // A real conference's format asks for no files, and a proposal in it has none.
    expect(example().m.files).toEqual({ identifying: [], other: [] });
    const withThem = build({
      config: FILES_CALL,
      phase: "reviewing",
      typePick: 0,
      nContrib: 2,
      statuses: ["confirmed", "confirmed", "confirmed", "confirmed", "confirmed", "confirmed"],
      status: "submitted",
      ids: Array.from(
        { length: 12 },
        (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      ),
      unknownField: false,
    });
    expect(withThem.m.files.identifying).toHaveLength(4);
    expect(withThem.m.files.other).toHaveLength(4);
    // "images" says nothing about anonymity in the configuration, and is identifying.
    const fields = findType(FILES_CALL, "anon_work")?.fields ?? [];
    expect(fields.find((f) => f.key === "images")?.identifying).toBe(true);
    expect(fields.find((f) => f.key === "diagram")?.identifying).toBe(false);
  });

  it("a reviewer under anonymized review is given nothing of an identifying files field: no file, no description, and not how many there are", () => {
    fc.assert(
      fc.property(withFiles(READING), fc.nat({ max: 6 }), (s, more) => {
        const b = build(s);
        const out = projectSubmission(reviewer(b), b.rec);
        expect(out?.view).toBe("reviewer");
        if (modeOf(b) !== "double") {
          // Where names are shown, every file with its description.
          expect(findLeaks(out, allFiles(b))).toEqual(allFiles(b));
          expect(listed(out).sort()).toEqual(
            filesOf(b)
              .map((f) => f.id)
              .sort(),
          );
          return;
        }
        expect(findLeaks(out, b.m.files.identifying)).toEqual([]);
        // The field's own key is nowhere either: no list and no number is kept under it.
        expect(valuesIn(out, ["images"])).toEqual([]);
        expect(counted(out)).toBeUndefined();
        // What the chairs said may be shown is shown: the file and what it is said to show.
        expect(findLeaks(out, b.m.files.other)).toEqual(b.m.files.other);
        for (const f of filesOf(b)) {
          expect(mayReadFile(reviewer(b), b.rec, f.id)).toBe(f.fieldKey === "diagram");
        }
        // And the view does not depend on the identifying files at all: with none of them,
        // or with more, the reviewer is given the very same thing.
        const without = structuredClone(b.rec);
        without.people = b.rec.people;
        without.submission.files = filesOf(b).filter((f) => f.fieldKey !== "images");
        expect(projectSubmission(reviewer(b), without)).toEqual(out);
        const extra = structuredClone(b.rec);
        extra.people = b.rec.people;
        for (let i = 0; i < more; i++) {
          extra.submission.files?.push({
            ...(filesOf(b)[0] as SubmissionFile),
            id: `MORE${i}`,
            fieldKey: "images",
            description: `ANOTHER${i}`,
          });
        }
        expect(projectSubmission(reviewer(b), extra)).toEqual(out);
      }),
      RUNS,
    );
  });

  it("a reviewer who does not read the proposal is given none of its files: before review, released, in another committee, with a conflict", () => {
    fc.assert(
      fc.property(withFiles(CONFERENCE_PHASES), fc.nat({ max: 3 }), (s, how) => {
        const b = build(s);
        const reads = reviewersCanRead(b.rec.phase);
        const rec =
          how === 1
            ? released(b)
            : how === 3
              ? {
                  ...b.rec,
                  conflicts: [
                    {
                      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
                      conferenceId: b.conferenceId,
                      personId: b.reviewerId,
                      submissionId: b.rec.submission.id,
                      otherPersonId: null,
                      kind: "declared" as const,
                      declaredBy: "reviewer" as const,
                    },
                  ],
                }
              : b.rec;
        const viewer = how === 2 ? reviewer(b, ["another_committee"]) : reviewer(b);
        if (how === 0 && reads) return;
        expect(projectSubmission(viewer, rec)).toBeNull();
        expect(shownFiles(viewer, rec)).toEqual([]);
        for (const f of filesOf(b)) expect(mayReadFile(viewer, rec, f.id)).toBe(false);
      }),
      RUNS,
    );
  });

  it("no agent is given a file, a file's id or what a picture is said to show: numbers only, whatever its tier and whoever it acts for", () => {
    fc.assert(
      fc.property(
        withFiles(CONFERENCE_PHASES),
        fc.constantFrom(...SubmissionStatus.options),
        fc.constantFrom<Tier>("M", "C"),
        fc.constantFrom<"chair" | "owner" | "coauthor" | "reviewer" | "stranger">(
          "chair",
          "owner",
          "coauthor",
          "reviewer",
          "stranger",
        ),
        fc.boolean(),
        fc.boolean(),
        (s, status, tier, who, chairs, siteAdmin) => {
          const b = build(s);
          b.rec.submission.status = status;
          const personId =
            who === "chair"
              ? b.chairId
              : who === "owner"
                ? b.ownerId
                : who === "coauthor"
                  ? (b.rec.contributions[1]?.personId ?? b.ownerId)
                  : who === "reviewer"
                    ? b.reviewerId
                    : "99999999-9999-4999-8999-999999999999";
          const owner: PersonViewer = {
            kind: "person",
            personId,
            siteAdmin,
            grants: [
              ...(chairs
                ? [{ conferenceId: b.conferenceId, role: "chair" as const, scope: [] }]
                : []),
              ...(who === "reviewer"
                ? [{ conferenceId: b.conferenceId, role: "reviewer" as const, scope: [] }]
                : []),
            ],
          };
          const viewer = agent(owner, tier, b.conferenceId);
          const out = projectSubmission(viewer, b.rec);
          expect(findLeaks(out, allFiles(b))).toEqual([]);
          expect(listed(out)).toEqual([]);
          expect(shownFiles(viewer, b.rec)).toEqual([]);
          for (const f of filesOf(b)) expect(mayReadFile(viewer, b.rec, f.id)).toBe(false);
          // Where it is given numbers, they are the numbers: by the configuration's keys.
          const access = submissionAccess(viewer, b.rec);
          if (access === "none" || access === "public" || access === "public_metadata") {
            expect(counted(out)).toBeUndefined();
          } else {
            expect(counted(out)).toEqual({ images: 2, diagram: 2 });
          }
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("an agent of tier M counts a files field as filled in once it holds a file, and says how many", () => {
    fc.assert(
      fc.property(withFiles(CONFERENCE_PHASES), fc.nat({ max: 2 }), (s, kept) => {
        const b = build(s);
        // Keep none, one or both of the diagram's two files.
        b.rec.submission.files = filesOf(b).filter(
          (f, i) => f.fieldKey !== "diagram" || i % 2 < kept,
        );
        const diagram = filesOf(b).filter((f) => f.fieldKey === "diagram").length;
        const out = projectSubmission(agent(chair(b), "M", b.conferenceId), b.rec);
        if (out?.view !== "metadata") throw new Error("expected the metadata view");
        expect(out.fileCounts).toEqual({ images: 2, diagram });
        expect(out.filledFieldKeys.includes("diagram")).toBe(diagram > 0);
        expect(out.filledFieldKeys.includes("images")).toBe(true);
      }),
      RUNS,
    );
  });

  it("the public and strangers are given no file, published or not; the proposal's people and its chairs every one", () => {
    fc.assert(
      fc.property(
        withFiles(CONFERENCE_PHASES),
        fc.constantFrom(...SubmissionStatus.options),
        (s, status) => {
          const b = build(s);
          b.rec.submission.status = status;
          const outsiders = [
            { kind: "public" as const },
            asPerson("99999999-9999-4999-8999-999999999999"),
            strangerLike(reviewer(b)),
          ];
          for (const viewer of outsiders) {
            const out = projectSubmission(viewer, b.rec);
            expect(findLeaks(out, allFiles(b))).toEqual([]);
            expect(counted(out)).toBeUndefined();
            expect(valuesIn(out, ["images", "diagram"])).toEqual([]);
            for (const f of filesOf(b)) expect(mayReadFile(viewer, b.rec, f.id)).toBe(false);
          }
          const every = filesOf(b)
            .map((f) => f.id)
            .sort();
          for (const c of b.rec.contributions) {
            const viewer = asPerson(c.personId);
            const out = projectSubmission(viewer, b.rec);
            if (c.status === "declined") {
              // Someone who declined or left is a stranger to it again.
              expect(findLeaks(out, allFiles(b))).toEqual([]);
              expect(shownFiles(viewer, b.rec)).toEqual([]);
              continue;
            }
            expect(findLeaks(out, allFiles(b))).toEqual(allFiles(b));
            expect(listed(out).sort()).toEqual(every);
            for (const f of filesOf(b)) expect(mayReadFile(viewer, b.rec, f.id)).toBe(true);
          }
          // A chair, of work that was sent in and is not published. (Published work is given
          // to a chair who is not on it as it is to the public.)
          const sentIn = NOT_PUBLISHED.includes(status) || status === "withdrawn";
          const out = projectSubmission(chair(b), b.rec);
          if (sentIn) {
            expect(out?.view).toBe("chair");
            expect(findLeaks(out, allFiles(b))).toEqual(allFiles(b));
            expect(listed(out).sort()).toEqual(every);
          } else if (status === "draft") {
            expect(out).toBeNull();
          }
        },
      ),
      RUNS,
    );
  });

  it("a file is sent only to someone whose page lists it: for anyone at all, in person or through an agent", () => {
    type Anyone = {
      id: "stranger" | "reviewer" | "chair" | number;
      roles: ConferenceRole[];
      siteAdmin: boolean;
      as: "person" | Tier;
      conflicted: boolean;
    };
    const anyone: fc.Arbitrary<Anyone> = fc.record({
      id: fc.oneof(
        fc.constantFrom<"stranger" | "reviewer" | "chair">("stranger", "reviewer", "chair"),
        fc.integer({ min: 0, max: 5 }),
      ),
      roles: fc.subarray([...ConferenceRole.options]),
      siteAdmin: fc.boolean(),
      as: fc.constantFrom<Anyone["as"]>("person", "person", "person", "M", "C"),
      conflicted: fc.constantFrom(false, false, true),
    });
    fc.assert(
      fc.property(
        withFiles(CONFERENCE_PHASES),
        fc.constantFrom(...SubmissionStatus.options),
        fc.boolean(),
        anyone,
        (s, status, sentIn, w) => {
          const b = build(s);
          b.rec.submission.status = status;
          b.rec.submission.submittedAt =
            status === "draft" || !sentIn ? null : b.rec.submission.submittedAt;
          const personId =
            w.id === "stranger"
              ? "99999999-9999-4999-8999-999999999999"
              : w.id === "reviewer"
                ? b.reviewerId
                : w.id === "chair"
                  ? b.chairId
                  : (b.rec.contributions[w.id]?.personId ?? "99999999-9999-4999-8999-999999999999");
          const person: PersonViewer = {
            kind: "person",
            personId,
            siteAdmin: w.siteAdmin,
            grants: w.roles.map((role) => ({ conferenceId: b.conferenceId, role, scope: [] })),
          };
          const rec: SubmissionRecord = w.conflicted
            ? {
                ...b.rec,
                conflicts: [
                  {
                    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
                    conferenceId: b.conferenceId,
                    personId,
                    submissionId: b.rec.submission.id,
                    otherPersonId: null,
                    kind: "declared",
                    declaredBy: "reviewer",
                  },
                ],
              }
            : b.rec;
          const viewer = w.as === "person" ? person : agent(person, w.as, b.conferenceId);
          const out = projectSubmission(viewer, rec);
          const access = submissionAccess(viewer, rec);
          const onPage = listed(out);
          for (const f of filesOf(b)) {
            expect(mayReadFile(viewer, rec, f.id)).toBe(
              viewer.kind === "person" && onPage.includes(f.id),
            );
          }
          // Whatever the page lists is what the access is given, and never an identifying
          // file under anonymized review, a file for the public, or a file for an agent.
          expect(onPage).toEqual(
            (filesGiven(access, rec, { agent: viewer.kind === "agent" }).files ?? []).map(
              (f) => f.id,
            ),
          );
          if (access === "reviewer_double") {
            expect(findLeaks(out, b.m.files.identifying)).toEqual([]);
          }
          if (["none", "public", "public_metadata", "metadata", "metadata_own"].includes(access)) {
            expect(findLeaks(out, allFiles(b))).toEqual([]);
          }
          if (viewer.kind === "agent") expect(findLeaks(out, allFiles(b))).toEqual([]);
          // An id that is no file of this proposal is nobody's to read.
          expect(mayReadFile(viewer, rec, "00000000-0000-4000-8000-ffffffffffff")).toBe(false);
        },
      ),
      { numRuns: 3000 },
    );
  });

  it("what a picture is said to show is looked through for the authors' details only where reviewers under anonymized review are shown it", () => {
    fc.assert(
      fc.property(withFiles(READING), (s) => {
        const b = build(s);
        const owner = asPerson(b.ownerId);
        // The owner's affiliation, as the proposal lists it: one word is enough to be found.
        const house = b.rec.contributions[0]?.entry?.affiliation ?? "";
        const say = (fieldKey: string) => {
          const rec = structuredClone(b.rec);
          rec.people = b.rec.people;
          const file = rec.submission.files?.find((f) => f.fieldKey === fieldKey);
          if (file) file.description = `A plan of the gallery at ${house}`;
          return projectCheck(owner, rec, 0)?.selfIdentification.map((w) => w.path) ?? [];
        };
        if (modeOf(b) === "double") {
          expect(say("diagram")).toContain("fields.diagram");
          // An identifying field is not shown to them, so nothing in it can name anyone to them.
          expect(say("images")).not.toContain("fields.images");
        } else {
          expect(say("diagram")).toEqual([]);
          expect(say("images")).toEqual([]);
        }
      }),
      RUNS,
    );
  });
});
