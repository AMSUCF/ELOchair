import { describe, expect, it } from "vitest";
import { elo2027 } from "./conferences";
import { ConferenceConfig, type ConferenceConfigInput, effectiveBlindMode } from "./config";
import { statedDeadline } from "./deadline";
import { invitableRoles, rolesOffered, startingRole } from "./roles";
import { validateSubmission } from "./validate";

/*
 * ELO 2027 as its call describes it (https://elo27.eliterature.org/, read 2026-11-10). These
 * tests are the record of what the call says; other tests use a made-up call, so changing the
 * conference only ever means changing this file.
 */

const config = ConferenceConfig.parse(elo2027);
const type = (key: string) => {
  const found = config.submissionTypes.find((t) => t.key === key);
  if (!found) throw new Error(`no format ${key}`);
  return found;
};
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
const lead = [{ role: "lead" as const }];
const submission = (typeKey: string, more: Record<string, unknown> = {}) => ({
  typeKey,
  trackKey: null,
  topicKeys: [],
  language: "en",
  participationMode: "in_person" as const,
  title: "A proposal",
  abstract: words(120),
  fields: {},
  ...more,
});
const codes = (...args: Parameters<typeof validateSubmission>) =>
  validateSubmission(...args).map((i) => `${i.path}: ${i.code}`);

describe("the ELO 2027 call's details", () => {
  it("carries what the published call states", () => {
    expect(config.theme).toMatchObject({
      en: "Ecologies of Attention",
      es: "Ecologías de la atención",
    });
    expect(config.dates).toEqual({ start: "2027-08-03", end: "2027-08-06" });
    // February 14, 2027, 23:59 anywhere on Earth is 11:59 UTC the next day.
    expect(new Date(config.deadlines.submissionsClose).toISOString()).toBe(
      "2027-02-15T11:59:00.000Z",
    );
    expect(config.contactEmail).toBe("elo27@uninorte.edu.co");
    expect(config.website).toBe("https://elo27.eliterature.org/");
    expect(config.coordinates).toEqual({ lat: 10.96, lon: -74.8 });
  });

  it("is still marked provisional", () => {
    expect(config.placeholder).toBe(true);
  });

  it("has every text of the conference in en, es and pt", () => {
    const missing: string[] = [];
    const walk = (v: unknown, path: string) => {
      if (Array.isArray(v)) {
        for (const [i, x] of v.entries()) walk(x, `${path}.${i}`);
      } else if (v && typeof v === "object") {
        const o = v as Record<string, unknown>;
        if ("en" in o && typeof o.en === "string") {
          for (const l of ["es", "pt"]) if (typeof o[l] !== "string") missing.push(`${path}.${l}`);
        } else for (const [k, x] of Object.entries(o)) walk(x, `${path}.${k}`);
      }
    };
    walk(elo2027, "elo2027");
    expect(missing).toEqual([]);
  });
});

describe("the ELO 2027 invitation", () => {
  // The wording of the design preview (docs/design/visitor-preview/copy.js), which the front
  // page and the conference page show.
  it("says what sets this edition apart, and invites work on the theme", () => {
    expect(config.distinction).toMatchObject({
      en: "ELO’s first conference in Latin America",
      es: "Primer congreso de ELO en América Latina",
    });
    expect(config.invitation).toMatchObject({
      en: "We invite work that engages attention as a political, ecological and poetic condition, and the practices through which electronic literature trains, reshapes and resists the overload that keeps it fragmented.",
      es: "Invitamos propuestas que aborden la atención como condición política, ecológica y poética, y las prácticas con las que la literatura electrónica la entrena, la transforma y resiste la sobrecarga que la mantiene fragmentada.",
    });
  });

  it("introduces its formats with the preview's sentence", () => {
    expect(config.formatsIntro).toMatchObject({
      en: "The theme is a frame for reflection, not a boundary. These are the formats it can take.",
      es: "El tema es un marco para la reflexión, no un límite. Estos son los formatos que puede tomar.",
    });
  });

  it("names three ways to contribute, each with the formats its line lists", () => {
    expect(
      config.contributionGroups.map((g) => [g.key, g.name.en, g.name.es, g.formats.join(" ")]),
    ).toEqual([
      ["ideas", "Talks & ideas", "Charlas e ideas", "talk lightning panel artist_talk"],
      ["art", "Art & performance", "Arte y performance", "performance exhibition"],
      ["workshops", "Workshops", "Talleres", "workshop"],
    ]);
    expect(config.contributionGroups.map((g) => [g.summary.en, g.summary.es])).toEqual([
      [
        "Papers, lightning talks, panels and artist talks.",
        "Ponencias, charlas relámpago, paneles y charlas de artista.",
      ],
      [
        "Readings, performances and exhibition works.",
        "Lecturas, performances y obras para la exposición.",
      ],
      [
        "Hands-on sessions for interaction and discussion.",
        "Sesiones prácticas de interacción y diálogo.",
      ],
    ]);
    // Every format submitted here is in a group. The one taken by email is in none: no line
    // of the invitation names it.
    const grouped = config.contributionGroups.flatMap((g) => g.formats);
    expect([...grouped].sort()).toEqual(config.submissionTypes.map((t) => t.key).sort());
    expect(grouped).not.toContain("curatorial_pitch");
  });

  it("states its deadlines as the call does: the closing one anywhere on Earth", () => {
    // (The four the call states. The day reviews are due is the chairs' to set, later.)
    const stated = (key: Exclude<keyof typeof config.deadlines, "reviewsDue">) => {
      const { wallClock, clock } = statedDeadline(config.deadlines[key], config.timezone);
      return `${wallClock.toISOString().slice(0, 16)} ${clock}`;
    };
    // The call says "February 14, 2027, 23:59 anywhere on Earth". In Bogotá that instant is
    // 6:59 on the 15th, which is not what a page should show first.
    expect(stated("submissionsClose")).toBe("2027-02-14T23:59 aoe");
    // The others are written on the conference's own clock.
    expect(stated("submissionsOpen")).toBe("2027-01-11T00:00 conference");
    expect(stated("notification")).toBe("2027-04-30T23:59 conference");
    expect(stated("finalMaterials")).toBe("2027-05-31T23:59 conference");
  });
});

describe("the ELO 2027 call's formats", () => {
  it("offers the seven formats submitted here, in the call's order, and one by email", () => {
    expect(config.submissionTypes.map((t) => [t.key, t.name.en, t.name.es])).toEqual([
      ["talk", "Paper", "Ponencia"],
      ["lightning", "Lightning talk", "Charla relámpago"],
      ["panel", "Panel", "Panel"],
      ["artist_talk", "Artist talk", "Charla de artista"],
      ["workshop", "Workshop", "Taller"],
      ["performance", "Reading or performance", "Lectura o performance"],
      ["exhibition", "Work for the exhibition", "Obra para la exposición"],
    ]);
    expect(config.otherFormats.map((f) => [f.key, f.name.es])).toEqual([
      ["curatorial_pitch", "Propuesta curatorial"],
    ]);
    expect(config.otherFormats[0]?.description.en).toMatch(/by email/);
  });

  it("has the call's lengths: words and minutes", () => {
    const lengths = config.submissionTypes.map((t) => [
      t.key,
      t.abstract.maxWords,
      t.durationMinutes ?? null,
    ]);
    expect(lengths).toEqual([
      ["talk", 300, 15],
      ["lightning", 150, 5],
      ["panel", 150, null],
      ["artist_talk", 300, 15],
      ["workshop", 300, 60],
      ["performance", 300, null],
      ["exhibition", 300, null],
    ]);
    // The call gives no minimum: an abstract only has to be there.
    expect(config.submissionTypes.map((t) => t.abstract.minWords)).toEqual(
      config.submissionTypes.map(() => undefined),
    );
  });

  it("reviews the call's academic formats anonymized and its artistic ones with names", () => {
    const modes = config.submissionTypes.map((t) => [
      t.key,
      t.reviewPool,
      effectiveBlindMode(config, t.key),
    ]);
    expect(modes).toEqual([
      ["talk", "scientific", "double"],
      ["lightning", "scientific", "double"],
      ["panel", "scientific", "double"],
      ["artist_talk", "scientific", "double"],
      ["workshop", "scientific", "double"],
      ["performance", "artistic", "single"],
      ["exhibition", "artistic", "single"],
    ]);
    const reviews = Object.fromEntries(
      config.reviewPools.map((p) => [p.key, p.reviewsPerSubmission]),
    );
    expect(reviews).toEqual({ scientific: 3, artistic: 2 });
  });

  it("takes submissions in English or Spanish, and caps lead or presenting roles at two", () => {
    expect(config.languages).toEqual(["en", "es"]);
    expect(config.rules.presenterCap).toEqual({ max: 2, countedRoles: ["lead", "presenter"] });
    expect(type("panel").countsTowardPresenterCap).toBe(false);
    expect(codes(config, submission("talk", { language: "es" }), lead)).toEqual([]);
    expect(codes(config, submission("talk", { language: "pt" }), lead)).toEqual([
      "language: unknown_language",
    ]);
  });

  it("every format's name, description, labels and help exist in en, es and pt", () => {
    const missing: string[] = [];
    const check = (where: string, text: Record<string, string> | undefined) => {
      for (const lang of ["en", "es", "pt"]) {
        if (text && !text[lang]?.trim()) missing.push(`${where}.${lang}`);
      }
    };
    for (const t of config.submissionTypes) {
      check(`${t.key}.name`, t.name);
      check(`${t.key}.description`, t.description);
      check(`${t.key}.abstract`, t.abstract.label);
      for (const f of t.fields) {
        check(`${t.key}.${f.key}.label`, f.label);
        check(`${t.key}.${f.key}.help`, f.help);
      }
    }
    for (const f of config.otherFormats) {
      check(`${f.key}.name`, f.name);
      check(`${f.key}.description`, f.description);
    }
    expect(missing).toEqual([]);
  });
});

/*
 * What each format calls the people on a proposal (spec 05, §1.1): the owner's words of
 * 2026-12-02, in English and Spanish, the order they are offered in, and the first being what
 * whoever starts a proposal is. The call itself names no roles.
 */
describe("the people of an ELO 2027 proposal", () => {
  const named = (key: string, lang: "en" | "es") =>
    (type(key).roles ?? []).map((r) => [r.key, r.label[lang]]);

  it("every format names its own roles, each in en, es and pt", () => {
    for (const t of config.submissionTypes) {
      expect(t.roles?.length, t.key).toBeGreaterThan(0);
      for (const r of t.roles ?? []) {
        for (const lang of ["en", "es", "pt"]) {
          expect(r.label[lang]?.trim(), `${t.key}.${r.key}.${lang}`).toBeTruthy();
        }
      }
    }
  });

  it("a paper and a lightning talk have a lead author, co-authors and presenters", () => {
    for (const key of ["talk", "lightning"]) {
      expect(named(key, "en")).toEqual([
        ["lead", "Lead author"],
        ["coauthor", "Co-author"],
        ["presenter", "Presenter"],
      ]);
      expect(named(key, "es")).toEqual([
        ["lead", "Autor o autora principal"],
        ["coauthor", "Coautor o coautora"],
        ["presenter", "Ponente"],
      ]);
    }
  });

  it("a panel has whoever organizes or moderates it, and its panelists: no lead", () => {
    expect(named("panel", "en")).toEqual([
      ["moderator", "Organizer or moderator"],
      ["panelist", "Panelist"],
    ]);
    expect(named("panel", "es")).toEqual([
      ["moderator", "Organización o moderación"],
      ["panelist", "Panelista"],
    ]);
    expect(startingRole(type("panel"))).toBe("moderator");
    // So a panel of an organizer and two panelists is complete, and so is one that kept the
    // lead it was started with before the format named its roles.
    const full = submission("panel", { fields: { paper_abstracts: words(450) } });
    const people = (...roles: ("lead" | "moderator" | "panelist")[]) =>
      roles.map((role) => ({ role }));
    expect(codes(config, full, people("moderator", "panelist", "panelist"))).toEqual([]);
    expect(codes(config, full, people("lead", "panelist", "panelist"))).toEqual([]);
  });

  it("an artist talk has its artist and co-presenters; a workshop its facilitators", () => {
    expect(named("artist_talk", "en")).toEqual([
      ["lead", "Artist"],
      ["presenter", "Co-presenter"],
    ]);
    expect(named("artist_talk", "es")).toEqual([
      ["lead", "Artista"],
      ["presenter", "Copresentador o copresentadora"],
    ]);
    expect(named("workshop", "en")).toEqual([
      ["lead", "Lead facilitator"],
      ["presenter", "Co-facilitator"],
    ]);
    expect(named("workshop", "es")).toEqual([
      ["lead", "Facilitador o facilitadora principal"],
      ["presenter", "Cofacilitador o cofacilitadora"],
    ]);
  });

  it("a reading or performance has a lead artist, performers and collaborators", () => {
    expect(named("performance", "en")).toEqual([
      ["lead", "Lead artist"],
      ["presenter", "Performer"],
      ["coauthor", "Collaborator"],
    ]);
    expect(named("performance", "es")).toEqual([
      ["lead", "Artista principal"],
      ["presenter", "Intérprete"],
      ["coauthor", "Colaborador o colaboradora"],
    ]);
  });

  it("a work for the exhibition has a lead artist and artists", () => {
    expect(named("exhibition", "en")).toEqual([
      ["lead", "Lead artist"],
      ["coauthor", "Artist"],
    ]);
    expect(named("exhibition", "es")).toEqual([
      ["lead", "Artista principal"],
      ["coauthor", "Artista"],
    ]);
  });

  it("every format but the panel starts its owner as the lead, and can take a second person", () => {
    for (const t of config.submissionTypes) {
      expect(startingRole(t), t.key).toBe(t.key === "panel" ? "moderator" : "lead");
      expect(t.team.max, t.key).toBeGreaterThan(1);
      expect(invitableRoles(t).length, t.key).toBeGreaterThan(0);
    }
  });

  it("the roles the cap counts are still the lead's and the presenter's, whatever they are called", () => {
    expect(config.rules.presenterCap?.countedRoles).toEqual(["lead", "presenter"]);
    // An exhibition's artists beside the lead are co-authors, which the cap does not count.
    expect(rolesOffered(type("exhibition"))).toEqual(["lead", "coauthor"]);
  });
});

describe("submitting to ELO 2027", () => {
  it("a paper takes up to 300 words and must not be empty", () => {
    expect(codes(config, submission("talk", { abstract: words(300) }), lead)).toEqual([]);
    expect(codes(config, submission("talk", { abstract: words(1) }), lead)).toEqual([]);
    expect(codes(config, submission("talk", { abstract: words(301) }), lead)).toEqual([
      "abstract: too_many_words",
    ]);
    // Missing, not short: there is no minimum to fall under.
    for (const abstract of ["", "  ", " \n\t "]) {
      expect(validateSubmission(config, submission("talk", { abstract }), lead)).toEqual([
        { path: "abstract", code: "required" },
      ]);
    }
  });

  it("a lightning talk takes up to 150 words", () => {
    expect(codes(config, submission("lightning", { abstract: words(150) }), lead)).toEqual([]);
    expect(codes(config, submission("lightning", { abstract: words(151) }), lead)).toEqual([
      "abstract: too_many_words",
    ]);
  });

  it("a panel needs three people or more, a rationale of up to 150 words, and its papers' abstracts", () => {
    const three = [
      { role: "lead" as const },
      { role: "panelist" as const },
      { role: "panelist" as const },
    ];
    const full = submission("panel", { fields: { paper_abstracts: words(450) } });
    expect(codes(config, full, three)).toEqual([]);
    expect(codes(config, full, lead)).toEqual(["contributions: team_size"]);
    expect(codes(config, submission("panel"), three)).toEqual(["fields.paper_abstracts: required"]);
    expect(codes(config, { ...full, abstract: words(151) }, three)).toEqual([
      "abstract: too_many_words",
    ]);
    // Six abstracts of 150 words and their titles fit; a seventh does not.
    const long = { ...full, fields: { paper_abstracts: words(1001) } };
    expect(codes(config, long, three)).toEqual(["fields.paper_abstracts: too_many_words"]);
  });

  it("a panel has room for its papers' co-authors: up to six talks of four authors each", () => {
    const team = (n: number) => [
      { role: "lead" as const },
      ...Array.from({ length: n - 1 }, () => ({ role: "panelist" as const })),
    ];
    const full = submission("panel", { fields: { paper_abstracts: words(450) } });
    // Four papers with two authors each.
    expect(codes(config, full, team(8))).toEqual([]);
    expect(type("panel").team).toEqual({ min: 3, max: 24 });
    expect(type("panel").team.max).toBe(6 * type("lightning").team.max);
    expect(codes(config, full, team(24))).toEqual([]);
    expect(validateSubmission(config, full, team(25))).toEqual([
      { path: "contributions", code: "team_size", params: { count: 25, min: 3, max: 24 } },
    ]);
  });

  it("a workshop says how many people it expects and what it needs", () => {
    expect(codes(config, submission("workshop"), lead)).toEqual([
      "fields.participants: required",
      "fields.needs: required",
    ]);
    const filled = submission("workshop", { fields: { participants: 20, needs: "A projector." } });
    expect(codes(config, filled, lead)).toEqual([]);
    const text = submission("workshop", { fields: { participants: "twenty", needs: "x" } });
    expect(codes(config, text, lead)).toEqual(["fields.participants: wrong_kind"]);
  });

  it("a workshop is for 15 to 30 people, as the call says", () => {
    const withPeople = (participants: number) =>
      validateSubmission(
        config,
        submission("workshop", { fields: { participants, needs: "A projector." } }),
        lead,
      );
    expect(withPeople(15)).toEqual([]);
    expect(withPeople(30)).toEqual([]);
    for (const n of [14, 31, 0, -5]) {
      expect(withPeople(n)).toEqual([
        { path: "fields.participants", code: "out_of_range", params: { min: 15, max: 30 } },
      ]);
    }
  });

  it("a workshop's participants are whole people", () => {
    const withPeople = (participants: number) =>
      validateSubmission(
        config,
        submission("workshop", { fields: { participants, needs: "A projector." } }),
        lead,
      );
    expect(withPeople(20)).toEqual([]);
    expect(withPeople(15.5)).toEqual([{ path: "fields.participants", code: "not_integer" }]);
    // Both things wrong are both said.
    expect(withPeople(30.5).map((i) => i.code)).toEqual(["not_integer", "out_of_range"]);
  });

  it("readings, performances and exhibition works need only an abstract; a link is optional", () => {
    for (const key of ["performance", "exhibition", "artist_talk"]) {
      expect(codes(config, submission(key, { abstract: words(300) }), lead)).toEqual([]);
    }
    const linked = submission("exhibition", { fields: { work_url: "https://example.net/work" } });
    expect(codes(config, linked, lead)).toEqual([]);
    const bad = submission("performance", { fields: { work_url: "not a link" } });
    expect(codes(config, bad, lead)).toEqual(["fields.work_url: wrong_kind"]);
    // The 2026 formats are gone.
    expect(codes(config, submission("experimental"), lead)).toEqual(["typeKey: unknown_type"]);
  });
});

describe("a range on a number field", () => {
  const withField = (field: Record<string, unknown>): string[] => {
    const input = structuredClone(elo2027);
    const workshop = input.submissionTypes.find((t) => t.key === "workshop");
    if (!workshop?.fields?.[0]) throw new Error("no workshop field");
    Object.assign(workshop.fields[0], field);
    const r = ConferenceConfig.safeParse(input);
    return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  };

  it("may have one end only, but not its ends the wrong way round", () => {
    expect(withField({ min: 1, max: undefined })).toEqual([]);
    expect(withField({ min: 30, max: 15 })).toEqual([
      "submissionTypes.4.fields.0: min must not exceed max",
    ]);
  });

  it("when a value is outside, says only the ends the field has", () => {
    const outside = (field: Record<string, unknown>, participants: number) => {
      const input = structuredClone(elo2027);
      const workshop = input.submissionTypes.find((t) => t.key === "workshop");
      if (!workshop?.fields?.[0]) throw new Error("no workshop field");
      Object.assign(workshop.fields[0], field);
      return validateSubmission(
        ConferenceConfig.parse(input),
        submission("workshop", { fields: { participants, needs: "A projector." } }),
        lead,
      );
    };
    expect(outside({ min: 1, max: undefined }, 0)).toEqual([
      { path: "fields.participants", code: "out_of_range", params: { min: 1 } },
    ]);
    expect(outside({ min: undefined, max: 30 }, 31)).toEqual([
      { path: "fields.participants", code: "out_of_range", params: { max: 30 } },
    ]);
    expect(outside({ min: 1, max: undefined }, 500)).toEqual([]);
  });

  it("belongs to number fields only", () => {
    expect(withField({ kind: "text", integer: undefined })).toEqual([
      "submissionTypes.4.fields.0: min and max are for number fields",
    ]);
  });
});

describe("a number field for whole numbers", () => {
  const parsed = (field: Record<string, unknown>) => {
    const input = structuredClone(elo2027);
    const workshop = input.submissionTypes.find((t) => t.key === "workshop");
    if (!workshop?.fields?.[0]) throw new Error("no workshop field");
    Object.assign(workshop.fields[0], field);
    return ConferenceConfig.safeParse(input);
  };
  const withPeople = (c: ConferenceConfig, participants: number) =>
    validateSubmission(
      c,
      submission("workshop", { fields: { participants, needs: "A projector." } }),
      lead,
    ).map((i) => i.code);

  it("is asked for, not assumed: without it a number may have a fraction", () => {
    const r = parsed({ integer: undefined });
    if (!r.success) throw new Error("the configuration should parse");
    expect(withPeople(r.data, 15.5)).toEqual([]);
  });

  it("belongs to number fields only", () => {
    const r = parsed({ kind: "text", min: undefined, max: undefined });
    expect(r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`)).toEqual(
      ["submissionTypes.4.fields.0: integer is for number fields"],
    );
  });

  const problems = (field: Record<string, unknown>): string[] => {
    const r = parsed(field);
    return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  };

  it("needs a whole number between its ends, or nobody could answer", () => {
    expect(problems({ min: 15.1, max: 15.9 })).toEqual([
      "submissionTypes.4.fields.0: a whole-number field needs a whole number between min and max",
    ]);
    expect(problems({ min: 0.2, max: 0.8 })).toHaveLength(1);
    // One whole number is enough, at an end or between the ends.
    expect(problems({ min: 15, max: 15 })).toEqual([]);
    expect(problems({ min: 14.5, max: 15.5 })).toEqual([]);
    expect(problems({ min: 15.1, max: 16 })).toEqual([]);
    const narrow = parsed({ min: 14.5, max: 15.5 });
    if (!narrow.success) throw new Error("the configuration should parse");
    expect(withPeople(narrow.data, 15)).toEqual([]);
    expect(withPeople(narrow.data, 14.6)).toEqual(["not_integer"]);
  });

  it("with one end only always has a whole number to offer", () => {
    expect(problems({ min: 15.1, max: undefined })).toEqual([]);
    expect(problems({ min: undefined, max: 15.9 })).toEqual([]);
  });

  it("is the only kind of field that rule applies to: a fraction may sit between close ends", () => {
    expect(problems({ integer: undefined, min: 15.1, max: 15.9 })).toEqual([]);
    expect(problems({ integer: false, min: 15.1, max: 15.9 })).toEqual([]);
    // Ends the wrong way round are reported as that, once.
    expect(problems({ min: 15.9, max: 15.1 })).toEqual([
      "submissionTypes.4.fields.0: min must not exceed max",
    ]);
  });
});

describe("formats handled outside the portal", () => {
  const withOther = (other: ConferenceConfigInput["otherFormats"]): string[] => {
    const r = ConferenceConfig.safeParse({ ...structuredClone(elo2027), otherFormats: other });
    return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
  };
  const text = { en: "x", es: "x", pt: "x" };

  it("are optional, and need a name and a description in the default language", () => {
    expect(withOther(undefined)).toEqual([]);
    expect(withOther([{ key: "poster", name: text, description: text }])).toEqual([]);
    expect(withOther([{ key: "poster", name: { es: "x" }, description: text }])).toEqual([
      "otherFormats.0.name",
    ]);
  });

  it("cannot repeat a key, or reuse the key of a format that is submitted here", () => {
    const one = { key: "poster", name: text, description: text };
    expect(withOther([one, one])).toEqual(["otherFormats.1.key"]);
    expect(withOther([{ ...one, key: "talk" }])).toEqual(["otherFormats.0.key"]);
  });
});
