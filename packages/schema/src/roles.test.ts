import { describe, expect, it } from "vitest";
import {
  ConferenceConfig,
  type ConferenceConfigInput,
  ContributionRole,
  readStoredConfig,
} from "./config";
import { AddressCheckInput, CreateSubmissionInput, InviteInput } from "./inputs";
import {
  addedRole,
  CONTRIBUTION_ROLES,
  invitableRoles,
  offersRole,
  roleLabel,
  rolesOffered,
  startingRole,
} from "./roles";
import { configChanges, settingAt, stageOneSettings, withSetting } from "./settings";
import { teamSizeIssue, validateSubmission } from "./validate";

/*
 * Roles that match the format (spec 05, §1.1). A made-up conference in two languages: a "piece"
 * that names its own roles, a "round table" whose roles leave the lead out, and a "note" that
 * says nothing of roles, as every format did before formats could.
 */
const format = (key: string, more: Record<string, unknown> = {}) => ({
  key,
  name: { en: key },
  description: { en: `A ${key}.` },
  reviewPool: "committee",
  abstract: { label: { en: "Abstract" }, minWords: 0, maxWords: 300 },
  team: { min: 1, max: 4 },
  ...more,
});
const PIECE = [
  { key: "lead", label: { en: "Lead artist", es: "Artista principal" } },
  { key: "coauthor", label: { en: "Artist", es: "Artista" } },
];
const TABLE = [
  { key: "moderator", label: { en: "Organizer or moderator" } },
  { key: "panelist", label: { en: "Speaker at the table" } },
];
const input = {
  slug: "roles-test",
  year: 2031,
  title: { en: "Made-up meeting", es: "Encuentro inventado" },
  theme: { en: "Nothing in particular" },
  host: "Instituto Inventado",
  location: { en: "Nowhere" },
  modality: "online",
  timezone: "America/Bogota",
  defaultLanguage: "en",
  languages: ["en", "es"],
  contactEmail: "meeting@example.org",
  dates: { start: "2031-08-03", end: "2031-08-06" },
  deadlines: {
    submissionsOpen: "2031-01-11T00:00:00-05:00",
    submissionsClose: "2031-02-14T23:59:00-12:00",
    notification: "2031-04-30T23:59:00-05:00",
    finalMaterials: "2031-05-31T23:59:00-05:00",
  },
  rules: { presenterCap: { max: 2, countedRoles: ["lead", "presenter"] } },
  reviewPools: [
    {
      key: "committee",
      name: { en: "Committee" },
      blindMode: "double",
      reviewsPerSubmission: 2,
      criteria: [{ key: "fit", label: { en: "Fit" } }],
    },
  ],
  submissionTypes: [
    format("piece", { roles: PIECE }),
    format("round_table", { roles: TABLE, team: { min: 3, max: 6 } }),
    format("note"),
  ],
} as unknown as ConferenceConfigInput;
const config = ConferenceConfig.parse(input);
const type = (key: string) => {
  const found = config.submissionTypes.find((t) => t.key === key);
  if (!found) throw new Error(`no format ${key}`);
  return found;
};

/** The configuration with one format's roles replaced. */
const withRoles = (key: string, roles: unknown, more: Record<string, unknown> = {}) => {
  const next = structuredClone(input) as unknown as { submissionTypes: Record<string, unknown>[] };
  next.submissionTypes = next.submissionTypes.map((t) =>
    t.key === key ? { ...t, roles, ...more } : t,
  );
  return next as unknown as ConferenceConfigInput;
};
const problems = (candidate: unknown) => {
  const r = ConferenceConfig.safeParse(candidate);
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
};

describe("the five roles", () => {
  it("are one list, which the schema's enumeration is made from", () => {
    expect([...ContributionRole.options]).toEqual([...CONTRIBUTION_ROLES]);
    expect([...CONTRIBUTION_ROLES]).toEqual([
      "lead",
      "presenter",
      "coauthor",
      "panelist",
      "moderator",
    ]);
  });
});

describe("a format's own roles in a configuration", () => {
  it("are an ordered list of keys out of the five, each with its name", () => {
    expect(type("piece").roles).toEqual(PIECE);
    expect(type("round_table").roles?.map((r) => r.key)).toEqual(["moderator", "panelist"]);
  });

  it("are optional: a format without the list reads as it always did", () => {
    expect(type("note").roles).toBeUndefined();
    expect("roles" in type("note")).toBe(false);
  });

  it("take each role at most once", () => {
    expect(problems(withRoles("piece", [...PIECE, PIECE[0]]))).toEqual([
      "submissionTypes.0.roles.2.key",
    ]);
  });

  it("take only the five", () => {
    const made = [{ key: "curator", label: { en: "Curator" } }];
    expect(problems(withRoles("piece", made))).toEqual(["submissionTypes.0.roles.0.key"]);
  });

  it("need a name in the conference's main language, as every text of a configuration does", () => {
    const spanishOnly = [{ key: "lead", label: { es: "Artista principal" } }, PIECE[1]];
    expect(problems(withRoles("piece", spanishOnly))).toEqual(["submissionTypes.0.roles.0.label"]);
    const unnamed = [{ key: "lead", label: {} }, PIECE[1]];
    expect(problems(withRoles("piece", unnamed))).toEqual(["submissionTypes.0.roles.0.label"]);
    expect(problems(withRoles("piece", [{ key: "lead" }, PIECE[1]]))).toEqual([
      "submissionTypes.0.roles.0.label",
    ]);
  });

  it("cannot be an empty list: a format with no role could have nobody on it", () => {
    expect(problems(withRoles("piece", []))).toEqual(["submissionTypes.0.roles"]);
  });

  it("need a role beside the lead's where the format takes more than one person", () => {
    // Nobody is invited as the lead: a second person could never be added.
    const onlyLead = [PIECE[0]];
    const r = ConferenceConfig.safeParse(withRoles("piece", onlyLead));
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => [i.path.join("."), i.code])).toEqual([
      ["submissionTypes.0.team", "custom"],
    ]);
    expect(JSON.stringify(r.error?.issues)).toContain("roles_lead_only");
    // For one person it is the whole list.
    expect(problems(withRoles("piece", onlyLead, { team: { min: 1, max: 1 } }))).toEqual([]);
  });
});

describe("what a format offers", () => {
  it("is its own list in its own order, or all five", () => {
    expect(rolesOffered(type("piece"))).toEqual(["lead", "coauthor"]);
    expect(rolesOffered(type("round_table"))).toEqual(["moderator", "panelist"]);
    expect(rolesOffered(type("note"))).toEqual([...CONTRIBUTION_ROLES]);
    // A format the call no longer has: whatever role a proposal holds is left alone.
    expect(rolesOffered(undefined)).toEqual([...CONTRIBUTION_ROLES]);
  });

  it("says of each role whether the format has it", () => {
    for (const role of CONTRIBUTION_ROLES) {
      expect(offersRole(type("note"), role), role).toBe(true);
      expect(offersRole(type("piece"), role), role).toBe(role === "lead" || role === "coauthor");
    }
    expect(offersRole(type("note"), "curator")).toBe(false);
  });

  it("starts whoever begins a proposal as its first role: the lead where it says nothing", () => {
    expect(startingRole(type("piece"))).toBe("lead");
    expect(startingRole(type("round_table"))).toBe("moderator");
    expect(startingRole(type("note"))).toBe("lead");
    expect(startingRole(undefined)).toBe("lead");
  });

  it("invites to every role it offers but the lead's", () => {
    expect(invitableRoles(type("piece"))).toEqual(["coauthor"]);
    expect(invitableRoles(type("round_table"))).toEqual(["moderator", "panelist"]);
    expect(invitableRoles(type("note"))).toEqual([
      "presenter",
      "coauthor",
      "panelist",
      "moderator",
    ]);
  });

  it("adds a person as the role after the one a proposal starts with, until the owner chooses", () => {
    // A round table is started by whoever organizes it: the people added are its speakers.
    expect(addedRole(type("round_table"))).toBe("panelist");
    expect(addedRole(type("piece"))).toBe("coauthor");
    // A format without a list: a presenter, as the form always began.
    expect(addedRole(type("note"))).toBe("presenter");
    // One role beside the lead's is the one there is; none is nobody to add.
    expect(addedRole({ roles: [{ key: "moderator", label: { en: "Host" } }] })).toBe("moderator");
    expect(addedRole({ roles: [{ key: "lead", label: { en: "Author" } }] })).toBeNull();
  });

  it("names a role in its own words, and has none for a role it does not offer", () => {
    expect(roleLabel(type("piece"), "lead")).toEqual({
      en: "Lead artist",
      es: "Artista principal",
    });
    // A role a proposal kept from before: the app's catalogs name it.
    expect(roleLabel(type("piece"), "presenter")).toBeUndefined();
    expect(roleLabel(type("note"), "lead")).toBeUndefined();
    expect(roleLabel(undefined, "lead")).toBeUndefined();
  });
});

describe("what a request may say of a role", () => {
  it("starting a proposal may leave the role out: the server gives the format's first", () => {
    const made = CreateSubmissionInput.parse({ typeKey: "piece", language: "en" });
    expect(made.ownRole).toBeUndefined();
    expect(CreateSubmissionInput.parse({ ...made, ownRole: "moderator" }).ownRole).toBe(
      "moderator",
    );
    expect(CreateSubmissionInput.safeParse({ ...made, ownRole: "curator" }).success).toBe(false);
  });

  it("an invitation never names the lead's, whatever the format offers", () => {
    const invitation = { version: 1, email: "someone@example.org", lang: "en" };
    expect(InviteInput.safeParse({ ...invitation, role: "coauthor" }).success).toBe(true);
    expect(InviteInput.safeParse({ ...invitation, role: "lead" }).success).toBe(false);
  });

  it("the address check takes one whole address, and nothing else", () => {
    expect(AddressCheckInput.parse({ email: "someone@example.org" })).toEqual({
      email: "someone@example.org",
    });
    for (const refused of [
      {},
      { email: "someone" },
      { email: "someone@" },
      { email: "" },
      { email: "someone@example.org", name: "Someone" },
      { email: "someone@example.org", personId: "4a3c2b1d-0000-4000-8000-000000000000" },
      { email: `${"a".repeat(250)}@example.org` },
    ]) {
      expect(AddressCheckInput.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });
});

describe("the lead of a proposal", () => {
  const proposal = (typeKey: string) => ({
    typeKey,
    trackKey: null,
    topicKeys: [],
    language: "en",
    participationMode: "in_person" as const,
    title: "A proposal",
    abstract: "Some words.",
    fields: {},
  });
  const people = (...roles: ContributionRole[]) => roles.map((role) => ({ role }));
  const codes = (typeKey: string, team: { role: ContributionRole }[]) =>
    validateSubmission(config, proposal(typeKey), team).map((i) => i.code);

  it("is needed where the format has that role: a format that says nothing, as before", () => {
    expect(codes("note", people("lead"))).toEqual([]);
    expect(codes("note", people("presenter"))).toEqual(["no_lead"]);
    expect(codes("piece", people("lead", "coauthor"))).toEqual([]);
    expect(codes("piece", people("coauthor"))).toEqual(["no_lead"]);
  });

  it("is not needed where the format's own roles leave it out", () => {
    expect(codes("round_table", people("moderator", "panelist", "panelist"))).toEqual([]);
    expect(codes("round_table", people("panelist", "panelist", "panelist"))).toEqual([]);
  });

  it("is still one at most, and confirmed, on a proposal that kept a lead from before", () => {
    expect(codes("round_table", people("lead", "panelist", "panelist"))).toEqual([]);
    expect(codes("round_table", people("lead", "lead", "panelist"))).toEqual(["multiple_leads"]);
    expect(
      validateSubmission(config, proposal("round_table"), [
        { role: "lead", status: "invited" },
        { role: "panelist" },
        { role: "panelist" },
      ]).map((i) => i.code),
    ).toEqual(["lead_unconfirmed"]);
  });

  it("a role the format does not offer keeps nothing from being submitted", () => {
    // What is refused is choosing such a role (the server's rule), not having kept one.
    expect(codes("piece", people("lead", "presenter", "moderator"))).toEqual([]);
  });
});

describe("how many people a proposal has of how many its format takes", () => {
  it("is the submit check's own finding, for the page to say beforehand", () => {
    const table = type("round_table");
    expect(teamSizeIssue(table, 1)).toEqual({
      path: "contributions",
      code: "team_size",
      params: { count: 1, min: 3, max: 6 },
    });
    expect(teamSizeIssue(table, 3)).toBeNull();
    expect(teamSizeIssue(table, 6)).toBeNull();
    expect(teamSizeIssue(table, 7)?.params).toEqual({ count: 7, min: 3, max: 6 });
    // The check says exactly that, for every number of people.
    for (let count = 0; count <= 8; count++) {
      const team = Array.from({ length: count }, () => ({ role: "panelist" as const }));
      const said = validateSubmission(
        config,
        {
          typeKey: "round_table",
          trackKey: null,
          topicKeys: [],
          language: "en",
          participationMode: "in_person",
          title: "A proposal",
          abstract: "Some words.",
          fields: {},
        },
        team,
      ).filter((i) => i.code === "team_size");
      expect(said, `${count} people`).toEqual(
        teamSizeIssue(table, count) ? [teamSizeIssue(table, count)] : [],
      );
    }
  });
});

describe("a format's names for its roles on the settings screen", () => {
  const offered = stageOneSettings(config).filter((s) => s.id === "type.role.label");

  it("are offered for each role the format lists, in every language a name can be shown in", () => {
    // The conference's own two languages, then Portuguese, the third the site is offered in.
    expect(offered.map((s) => s.path)).toEqual([
      "submissionTypes.piece.roles.lead.label.en",
      "submissionTypes.piece.roles.lead.label.es",
      "submissionTypes.piece.roles.lead.label.pt",
      "submissionTypes.piece.roles.coauthor.label.en",
      "submissionTypes.piece.roles.coauthor.label.es",
      "submissionTypes.piece.roles.coauthor.label.pt",
      "submissionTypes.round_table.roles.moderator.label.en",
      "submissionTypes.round_table.roles.moderator.label.es",
      "submissionTypes.round_table.roles.moderator.label.pt",
      "submissionTypes.round_table.roles.panelist.label.en",
      "submissionTypes.round_table.roles.panelist.label.es",
      "submissionTypes.round_table.roles.panelist.label.pt",
    ]);
    expect(offered[0]).toMatchObject({ kind: "text", optional: false, value: "Lead artist" });
    // Not written in that language yet: offered all the same, with nothing in it.
    expect(offered.find((s) => s.path.endsWith("moderator.label.es"))?.value).toBeUndefined();
  });

  it("are not offered for a format without a list: giving it one has no screen", () => {
    expect(offered.filter((s) => s.path.startsWith("submissionTypes.note."))).toEqual([]);
  });

  it("are changed by their path, and the change is named by it", () => {
    const path = "submissionTypes.piece.roles.lead.label.en";
    const next = withSetting(config, path, "First artist");
    expect(settingAt(next, path)).toBe("First artist");
    expect(ConferenceConfig.safeParse(next).success).toBe(true);
    expect(configChanges(config, next)).toEqual([
      { path, before: "Lead artist", after: "First artist" },
    ]);
    // The keys, their order and every other format are as they were.
    expect(rolesOffered(next.submissionTypes[0])).toEqual(["lead", "coauthor"]);
    expect(next.submissionTypes.slice(1)).toEqual(config.submissionTypes.slice(1));
  });

  it("cannot be emptied in the conference's main language", () => {
    const cleared = withSetting(config, "submissionTypes.piece.roles.lead.label.en", undefined);
    expect(problems(cleared)).toEqual(["submissionTypes.0.roles.0.label"]);
  });
});

/*
 * A version of the app from before formats could name their roles reads a stored configuration
 * that has the list: its schema for a format is an object that leaves out the keys it does not
 * know, so the conference loads there and offers all five roles under the catalogs' names.
 * That is this version's way with a key of a later one, shown here with a key no version has.
 * (A save by the older version stores the configuration as it read it, without the list.)
 */
describe("a stored configuration with a key of a later version on a format", () => {
  it("is read, and the key is left out", () => {
    const stored = structuredClone(input) as unknown as {
      submissionTypes: Record<string, unknown>[];
    };
    stored.submissionTypes[2] = {
      ...stored.submissionTypes[2],
      rolesOfALaterVersion: [{ key: "curator", label: { en: "Curator" } }],
    };
    const read = readStoredConfig(stored);
    expect(read).toEqual(config);
    expect(JSON.stringify(read)).not.toContain("rolesOfALaterVersion");
    // What comes in is read the same way: a format's unknown key is left out, not refused.
    expect(ConferenceConfig.safeParse(stored).success).toBe(true);
  });
});
