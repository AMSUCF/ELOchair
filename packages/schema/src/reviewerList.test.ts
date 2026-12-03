import { describe, expect, it } from "vitest";
import { RoleInvitation } from "./domain";
import { RoleInvitationListInput, RoleInvitationListRow } from "./inputs";
import { LIMITS, ROLE_INVITATIONS } from "./limits";

/*
 * Reviewers brought in as a list (spec 05, §1.7): what one request may carry, and what one
 * person of it may say. Every name and address is made up.
 */

const row = (more: Record<string, unknown> = {}) => ({
  email: "ana@example.org",
  lang: "es",
  ...more,
});
const takes = (value: unknown) => RoleInvitationListRow.safeParse(value).success;

describe("one person of a pasted list", () => {
  it("needs an address and the language of the email, and nothing else", () => {
    expect(RoleInvitationListRow.parse(row())).toEqual({
      email: "ana@example.org",
      languages: [],
      lang: "es",
    });
    expect(takes({ email: "ana@example.org" })).toBe(false);
    expect(takes({ lang: "es" })).toBe(false);
    expect(takes(row({ lang: "fr" }))).toBe(false);
  });

  it("takes what the chairs typed: a name, an affiliation, a country's code, languages' codes", () => {
    const whole = row({
      name: "Ana Pérez",
      affiliation: "Universidad del Norte",
      country: "CO",
      languages: ["es", "en", "nah", "pt-BR"],
    });
    expect(RoleInvitationListRow.parse(whole)).toEqual(whole);
    expect(takes(row({ name: "N".repeat(LIMITS.name) }))).toBe(true);
    expect(takes(row({ affiliation: "A".repeat(LIMITS.affiliation) }))).toBe(true);
    expect(
      takes(row({ languages: Array.from({ length: 10 }, (_, i) => `a${"bcdefghijk"[i]}`) })),
    ).toBe(true);
  });

  it("refuses what is not of its kind, at the value", () => {
    const bad: [Record<string, unknown>, string][] = [
      [{ email: "not an address" }, "email"],
      [{ email: "ana@example.org " }, "email"],
      [{ email: `${"a".repeat(250)}@example.org` }, "email"],
      [{ name: "" }, "name"],
      [{ name: "   " }, "name"],
      [{ name: "Two\nlines" }, "name"],
      [{ name: "Hid\u202Eden" }, "name"],
      [{ name: "N".repeat(LIMITS.name + 1) }, "name"],
      [{ name: null }, "name"],
      [{ affiliation: "A".repeat(LIMITS.affiliation + 1) }, "affiliation"],
      [{ affiliation: "\u200B" }, "affiliation"],
      [{ country: "Colombia" }, "country"],
      [{ country: "co" }, "country"],
      [{ country: "COL" }, "country"],
      [{ languages: ["Spanish"] }, "languages"],
      [{ languages: ["es", "es"] }, "languages"],
      [{ languages: "es" }, "languages"],
      [{ languages: Array.from({ length: 11 }, (_, i) => `a${"bcdefghijkl"[i]}`) }, "languages"],
    ];
    for (const [more, path] of bad) {
      const parsed = RoleInvitationListRow.safeParse(row(more));
      expect(parsed.success, JSON.stringify(more)).toBe(false);
      expect(
        parsed.error?.issues.map((i) => i.path[0]),
        JSON.stringify(more),
      ).toContain(path);
    }
  });

  it("names nobody but the address: no person, no role, no pool, no link of the caller's choosing", () => {
    for (const more of [
      { personId: "00000000-0000-4000-8000-000000000001" },
      { role: "chair" },
      { pool: "scientific" },
      { pools: ["scientific"] },
      { token: "x" },
      { expiresAt: "2099-01-01T00:00:00Z" },
      { displayName: "Ana" },
    ]) {
      expect(takes(row(more)), JSON.stringify(more)).toBe(false);
    }
  });
});

describe("a list sent in one request", () => {
  /** The id the page makes for one confirmation of a list. */
  const ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
  const list = (rows: unknown, more: Record<string, unknown> = {}) =>
    RoleInvitationListInput.safeParse({ id: ID, pool: "scientific", rows, ...more });

  it("is one review pool and its rows, which the server reads one by one", () => {
    // A row that is not of its kind does not refuse the list: it is answered for itself.
    const parsed = list([row(), { email: "not an address" }, null, "ana@example.org"]);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.rows).toHaveLength(4);
  });

  it("holds at most as many rows as a chair may send in a day, and at least one", () => {
    expect(ROLE_INVITATIONS.listRequestRows).toBe(ROLE_INVITATIONS.perInviterPerDay);
    const rows = (n: number) =>
      Array.from({ length: n }, (_, i) => row({ email: `p${i}@example.org` }));
    expect(list(rows(ROLE_INVITATIONS.listRequestRows)).success).toBe(true);
    expect(list(rows(ROLE_INVITATIONS.listRequestRows + 1)).success).toBe(false);
    expect(list([]).success).toBe(false);
    expect(list("ana@example.org").success).toBe(false);
    // The page reads more rows than one request carries: what is over the day is given back.
    expect(ROLE_INVITATIONS.listRows).toBeGreaterThan(ROLE_INVITATIONS.listRequestRows);
    expect(ROLE_INVITATIONS.listLanguages).toBe(10);
  });

  it("carries the id of its confirmation: one press of the button is one sending", () => {
    expect(list([row()]).data?.id).toBe(ID);
    for (const id of [undefined, null, "", "one", 7, "0f0e0d0c0b0a49088706050403020100", [ID]]) {
      expect(list([row()], { id }).success, JSON.stringify(id)).toBe(false);
    }
  });

  it("names one pool, and neither a role nor a language for all", () => {
    expect(list([row()], { pool: undefined }).success).toBe(false);
    expect(list([row()], { pool: ["scientific", "artistic"] }).success).toBe(false);
    expect(list([row()], { pool: "Not A Key" }).success).toBe(false);
    for (const more of [{ role: "chair" }, { lang: "en" }, { pools: ["scientific"] }]) {
      expect(list([row()], more).success, JSON.stringify(more)).toBe(false);
    }
  });
});

describe("an invitation's record", () => {
  it("holds what the chairs typed beside the name: null and empty where nothing was", () => {
    const base = {
      id: "00000000-0000-4000-8000-000000000001",
      conferenceId: "00000000-0000-4000-8000-000000000002",
      personId: "00000000-0000-4000-8000-000000000003",
      role: "reviewer",
      pools: ["scientific"],
      invitedEmail: "ana@example.org",
      invitedName: null,
      lang: "es",
      sentAt: "2027-02-01T12:00:00.000Z",
      expiresAt: "2027-03-03T12:00:00.000Z",
      answer: null,
      answeredAt: null,
      cancelledAt: null,
    };
    const typed = {
      invitedAffiliation: "Universidad del Norte",
      invitedCountry: "CO",
      invitedLanguages: ["es", "en"],
    };
    expect(RoleInvitation.parse({ ...base, ...typed })).toMatchObject(typed);
    expect(
      RoleInvitation.safeParse({
        ...base,
        invitedAffiliation: null,
        invitedCountry: null,
        invitedLanguages: [],
      }).success,
    ).toBe(true);
    expect(
      RoleInvitation.safeParse({ ...base, ...typed, invitedCountry: "Colombia" }).success,
    ).toBe(false);
    expect(RoleInvitation.safeParse(base).success).toBe(false);
  });
});
