import type { ContributionRole, SubmissionType } from "@elochair/schema";
import { CONTRIBUTION_ROLES } from "@elochair/schema/pure";
import { describe, expect, it } from "vitest";
import { isMessageKey, LANGS, type Lang, type MessageKey, translate } from "./i18n";
import { issueMessageKey } from "./issues";
import {
  capSentence,
  onProposal,
  peopleStanding,
  roleName,
  startPeopleSentence,
  withLeadName,
} from "./roles";

/*
 * What the pages say of a proposal's people (spec 05, §1.1 and §1.2): a role under the format's
 * own name, how many people a format takes, and how many are on a proposal.
 */

const t = (lang: Lang) => (key: MessageKey, vars?: Record<string, string | number>) =>
  translate(lang, key, vars);
const en = t("en");
type Format = Pick<SubmissionType, "roles" | "team">;
const format = (team: { min: number; max: number }, roles?: Format["roles"]): Format => ({
  team,
  ...(roles ? { roles } : {}),
});
const piece = format({ min: 1, max: 8 }, [
  { key: "lead", label: { en: "Lead artist", es: "Artista principal" } },
  { key: "coauthor", label: { en: "Artist" } },
]);
const table = format({ min: 3, max: 24 }, [
  { key: "moderator", label: { en: "Organizer or moderator" } },
  { key: "panelist", label: { en: "Panelist" } },
]);
const note = format({ min: 1, max: 4 });

describe("a role as a person reads it", () => {
  it("is the format's own name for it, in the reader's language", () => {
    expect(roleName(en, "en", "en", piece, "lead")).toBe("Lead artist");
    expect(roleName(t("es"), "es", "en", piece, "lead")).toBe("Artista principal");
  });

  it("is the format's name in the conference's main language where it has none in the reader's", () => {
    // As the format's own name is shown: never the catalog's word for another kind of work.
    expect(roleName(t("es"), "es", "en", piece, "coauthor")).toBe("Artist");
    expect(roleName(t("pt"), "pt", "en", piece, "lead")).toBe("Lead artist");
  });

  it("is the catalog's name for a format without a list, exactly as before", () => {
    expect(CONTRIBUTION_ROLES.map((r) => roleName(en, "en", "en", note, r))).toEqual([
      "Lead author",
      "Presenter",
      "Co-author",
      "Panelist",
      "Moderator",
    ]);
    expect(roleName(t("es"), "es", "en", note, "lead")).toBe("Autoría principal");
    expect(roleName(en, "en", "en", undefined, "lead")).toBe("Lead author");
  });

  it("is the catalog's name for a role the format does not offer, which a proposal kept", () => {
    expect(roleName(en, "en", "en", piece, "presenter")).toBe("Presenter");
    expect(roleName(en, "en", "en", table, "lead")).toBe("Lead author");
  });
});

describe("which roles count toward the limit per person", () => {
  const capped = {
    defaultLanguage: "en",
    rules: { presenterCap: { max: 2, countedRoles: ["lead" as const, "presenter" as const] } },
  };
  const counts = (roles: Format["roles"], countsTowardPresenterCap = true) => ({
    countsTowardPresenterCap,
    ...(roles ? { roles } : {}),
  });

  it("is said by the format's own names for them", () => {
    const talk = counts([
      { key: "lead", label: { en: "Artist", es: "Artista" } },
      { key: "presenter", label: { en: "Co-presenter" } },
      { key: "coauthor", label: { en: "Collaborator" } },
    ]);
    expect(capSentence(en, "en", capped, talk)).toBe(
      "These roles count toward the limit of 2 per person: Artist, Co-presenter.",
    );
    expect(capSentence(t("es"), "es", capped, talk)).toBe(
      "Estos roles cuentan para el límite de 2 por persona: Artista, Co-presenter.",
    );
  });

  it("says that a format does not count, where it does not or none of its roles does", () => {
    const not =
      "Proposals in this format do not count toward the limit of 2 lead or presenting roles per person.";
    expect(capSentence(en, "en", capped, counts(table.roles, false))).toBe(not);
    // It counts, and offers no role that is counted.
    expect(capSentence(en, "en", capped, counts(table.roles))).toBe(not);
  });

  it("is the sentence it always was for a format that names no roles, and nothing without a limit", () => {
    const always = "Lead and presenting roles count toward the limit of 2 per person.";
    expect(capSentence(en, "en", capped, counts(undefined))).toBe(always);
    expect(capSentence(en, "en", capped, counts(undefined, false))).toBe(always);
    expect(capSentence(en, "en", capped, undefined)).toBe(always);
    const none = { defaultLanguage: "en", rules: { presenterCap: null } };
    expect(capSentence(en, "en", none, counts(piece.roles))).toBeNull();
  });

  it("never shows an unfilled placeholder, in any language", () => {
    for (const lang of LANGS) {
      for (const type of [counts(piece.roles), counts(table.roles), counts(undefined)]) {
        expect(capSentence(t(lang), lang, capped, type)).not.toMatch(/[{}]/);
      }
    }
  });
});

describe("the start form's sentence about a format's people", () => {
  it("says how many people a format for several takes, and where the others are added", () => {
    expect(startPeopleSentence(en, table)).toBe(
      "This format takes 3 to 24 people. You add the others on the next page.",
    );
    expect(startPeopleSentence(en, piece)).toBe(
      "This format takes up to 8 people. You add the others on the next page.",
    );
    expect(startPeopleSentence(en, format({ min: 2, max: 2 }))).toBe(
      "This format takes 2 people. You add the others on the next page.",
    );
  });

  it("says nothing for a format for one person", () => {
    expect(startPeopleSentence(en, format({ min: 1, max: 1 }))).toBeNull();
  });

  it("is said in Spanish to “tú” and in Portuguese without addressing anyone", () => {
    expect(startPeopleSentence(t("es"), table)).toBe(
      "Este formato admite de 3 a 24 personas. A las demás las añades en la página siguiente.",
    );
    expect(startPeopleSentence(t("pt"), table)).toBe(
      "Este formato admite de 3 a 24 pessoas. As restantes acrescentam-se na página seguinte.",
    );
  });
});

describe("how many people are on a proposal", () => {
  it("fewer than the format needs: how many of how many, and that it cannot be submitted yet", () => {
    expect(peopleStanding(en, table, 1)).toEqual({
      text: "This proposal has 1 of the 3 people it needs. Add 2 more before you submit.",
      blocks: true,
      canAdd: true,
    });
    expect(peopleStanding(en, table, 2).text).toBe(
      "This proposal has 2 of the 3 people it needs. Add 1 more before you submit.",
    );
  });

  it("fewer than the format needs after it was sent in: nobody is told to add them before submitting", () => {
    // A panelist left a submitted panel (the user tests of 2026-12-04, problem 12).
    expect(peopleStanding(en, table, 2, true)).toEqual({
      text: "This proposal has 2 of the 3 people it needs. It stays submitted, and the chairs see it as incomplete: add 1 more.",
      blocks: true,
      canAdd: true,
    });
  });

  it("enough: how many of how many it can have", () => {
    expect(peopleStanding(en, table, 3)).toEqual({
      text: "This proposal has 3 of the 24 people it can have.",
      blocks: false,
      canAdd: true,
    });
    expect(peopleStanding(en, note, 1).text).toBe(
      "This proposal has 1 of the 4 people it can have.",
    );
  });

  it("full: nobody can be added, and the page does not offer to", () => {
    expect(peopleStanding(en, note, 4)).toEqual({
      text: "This proposal has all 4 people it can have.",
      blocks: false,
      canAdd: false,
    });
    expect(peopleStanding(en, format({ min: 1, max: 1 }), 1)).toEqual({
      text: "This format is for one person.",
      blocks: false,
      canAdd: false,
    });
  });

  it("more than the format takes now: the submit check's own sentence", () => {
    expect(peopleStanding(en, note, 5)).toEqual({
      text: "This format needs between 1 and 4 people (5 now).",
      blocks: true,
      canAdd: false,
    });
  });

  it("never shows an unfilled placeholder, in any language and for any number", () => {
    for (const lang of LANGS) {
      for (const type of [
        piece,
        table,
        note,
        format({ min: 1, max: 1 }),
        format({ min: 2, max: 2 }),
      ]) {
        expect(startPeopleSentence(t(lang), type) ?? "").not.toMatch(/[{}]/);
        for (let count = 1; count <= type.team.max + 1; count++) {
          expect(peopleStanding(t(lang), type, count).text, `${lang} ${count}`).not.toMatch(/[{}]/);
        }
      }
    }
  });
});

describe("a problem with a proposal's lead", () => {
  const LEAD = ["no_lead", "multiple_leads", "lead_unconfirmed"];
  const said = (lang: Lang, issue: { code: string; params?: Record<string, string | number> }) => {
    const key = issueMessageKey(issue);
    if (!isMessageKey(key)) throw new Error(`no message ${key}`);
    return translate(lang, key, issue.params);
  };

  it("names the role as the format does", () => {
    const issues = LEAD.map((code) => ({ path: "contributions", code }));
    const named = withLeadName(issues, "en", "en", piece);
    expect(named.map((i) => said("en", i))).toEqual([
      "Someone must have the role “Lead artist”.",
      "Only one person can have the role “Lead artist”.",
      "The person with the role “Lead artist” must have confirmed.",
    ]);
    expect(withLeadName(issues, "es", "en", piece).map((i) => said("es", i))).toEqual([
      "Alguien debe tener el rol «Artista principal».",
      "Solo una persona puede tener el rol «Artista principal».",
      "La persona con el rol «Artista principal» debe haber confirmado.",
    ]);
    for (const lang of LANGS) {
      for (const issue of withLeadName(issues, lang, "en", piece)) {
        expect(said(lang, issue), `${lang} ${issue.code}`).not.toMatch(/[{}]/);
      }
    }
  });

  it("is said in the catalog's words for a format that has no name of its own for the lead", () => {
    const issues = LEAD.map((code) => ({ path: "contributions", code }));
    // The very same list: nothing to change, so nothing takes the focus again.
    expect(withLeadName(issues, "en", "en", note)).toBe(issues);
    expect(withLeadName(issues, "en", "en", table)).toBe(issues);
    expect(issues.map((i) => said("en", i))).toEqual([
      "Someone must be the lead author.",
      "Only one person can be the lead author.",
      "The lead author must have confirmed.",
    ]);
  });

  it("leaves every other problem as it is", () => {
    const other = [
      { path: "contributions", code: "team_size", params: { count: 1, min: 3, max: 24 } },
      { path: "role", code: "role_not_offered" },
    ];
    expect(withLeadName(other, "en", "en", piece)).toEqual(other);
    expect(said("en", other[1] as { code: string })).toBe(
      "This format does not offer that role. Choose one from the list.",
    );
  });
});

describe("what the address check says", () => {
  const ANSWERS: MessageKey[] = [
    "addressCheck_account",
    "addressCheck_no_account",
    "addressCheck_test_person",
    "issue_cannot_be_invited",
    "issue_test_people_only",
    "addressCheckInvalid",
    "addressCheckLimited",
    "addressChecking",
  ];

  it("is the two sentences the owner asked for, in English", () => {
    expect(en("addressCheck_account")).toBe(
      "This address already has an ELOchair account. They will get the invitation by email and see it when they sign in.",
    );
    expect(en("addressCheck_no_account")).toBe(
      "No account uses this address yet. They will be sent an invitation by email, and make their account when they accept.",
    );
  });

  it("has a sentence for every answer in every language, with nothing left to fill in", () => {
    for (const lang of LANGS) {
      for (const key of ANSWERS) {
        const text = t(lang)(key);
        expect(text.length, `${lang} ${key}`).toBeGreaterThan(10);
        expect(text, `${lang} ${key}`).not.toMatch(/[{}]/);
      }
    }
    // Each language says them in its own words.
    for (const key of ANSWERS) {
      expect(new Set(LANGS.map((lang) => t(lang)(key))).size, key).toBe(LANGS.length);
    }
  });
});

/** A role's name is asked for by its key, whichever of the five it is. */
describe("every role has a name in every language", () => {
  it("in the catalogs, for a format that names none", () => {
    for (const lang of LANGS) {
      const names = CONTRIBUTION_ROLES.map((r: ContributionRole) =>
        roleName(t(lang), lang, "en", note, r),
      );
      expect(new Set(names).size, lang).toBe(CONTRIBUTION_ROLES.length);
    }
  });
});

/*
 * "Add a person" (the live pass of 2026-12-04, item 16): checking one's own address, or the
 * address of someone already on the proposal, said only whether it has an account. The page
 * knows who is on the proposal, and says so without asking the server.
 */
describe("whose address it is, of the people a proposal's page lists", () => {
  const people = [
    { email: "Owner@Example.org", isOwner: true, status: "confirmed" },
    { email: "co@example.org", isOwner: false, status: "confirmed" },
    { email: "waiting@example.org", isOwner: false, status: "invited" },
    { email: null, isOwner: false, status: "invited" },
  ];

  it("finds the owner, someone confirmed and someone invited, whatever the capitals and spaces", () => {
    expect(onProposal(people, " owner@example.org ")?.isOwner).toBe(true);
    expect(onProposal(people, "CO@example.org")?.status).toBe("confirmed");
    expect(onProposal(people, "waiting@example.org")?.status).toBe("invited");
  });

  it("finds nobody for another address, for none, and never someone without an address", () => {
    expect(onProposal(people, "someone-else@example.org")).toBeUndefined();
    expect(onProposal(people, "co@example.org.uk")).toBeUndefined();
    expect(onProposal(people, "")).toBeUndefined();
    expect(onProposal(people, "   ")).toBeUndefined();
    expect(onProposal([], "co@example.org")).toBeUndefined();
  });
});
