import type { Person } from "@elochair/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { projectManaged, projectMenu } from "./projections";
import { findLeaks } from "./testing";
import type { AgentViewer, PersonViewer, Viewer } from "./viewer";

/*
 * What the frame of every page is told about whoever is looking: their own name and address,
 * and which of their own pages the menu offers. It is asked by everyone on every page, signed
 * in or not, so it must hold nothing of anybody else.
 */

const person = (id: string, change: Partial<Person> = {}): Person => ({
  id,
  email: `${id}@example.org`,
  displayName: `Name of ${id}`,
  affiliation: null,
  country: null,
  languages: [],
  pronouns: null,
  orcid: null,
  bios: {},
  ...change,
});
const signedIn = (personId: string, grants: PersonViewer["grants"] = []): PersonViewer => ({
  kind: "person",
  personId,
  siteAdmin: false,
  grants,
});
const NOTHING_TO_MANAGE = { count: 0, open: null };
const NOBODY = {
  view: "menu",
  account: null,
  submissions: false,
  reviews: false,
  manages: NOTHING_TO_MANAGE,
  acting: null,
};

describe("what the frame is told about whoever is looking", () => {
  it("is a person's own name and address, and which of their pages the menu offers", () => {
    const ana = person("ana");
    expect(projectMenu(signedIn("ana"), ana, { submissions: false })).toEqual({
      view: "menu",
      account: { name: "Name of ana", email: "ana@example.org" },
      submissions: false,
      reviews: false,
      manages: NOTHING_TO_MANAGE,
      acting: null,
    });
    expect(projectMenu(signedIn("ana"), ana, { submissions: true }).submissions).toBe(true);
    // Someone who has not said what they are called yet is known by their address.
    expect(
      projectMenu(signedIn("ana"), person("ana", { displayName: null }), { submissions: false })
        .account,
    ).toEqual({ name: null, email: "ana@example.org" });
  });

  it("offers the reviews to someone who reviews somewhere, whatever else they are", () => {
    const menu = (grants: PersonViewer["grants"]) =>
      projectMenu(signedIn("ana", grants), person("ana"), { submissions: false });
    expect(menu([{ conferenceId: "k", role: "reviewer", scope: ["pool"] }]).reviews).toBe(true);
    expect(
      menu([
        { conferenceId: "k", role: "chair", scope: [] },
        { conferenceId: "j", role: "reviewer", scope: ["pool"] },
      ]).reviews,
    ).toBe(true);
    expect(menu([{ conferenceId: "k", role: "chair", scope: [] }]).reviews).toBe(false);
    expect(menu([{ conferenceId: "k", role: "track_chair", scope: ["t"] }]).reviews).toBe(false);
  });

  it("tells the public and an agent that nobody is signed in, and nothing else", () => {
    const owner = signedIn("ana", [{ conferenceId: "k", role: "reviewer", scope: ["pool"] }]);
    const agent: AgentViewer = {
      kind: "agent",
      tokenId: "token",
      tier: "M",
      conferenceId: "k",
      owner,
    };
    for (const viewer of [{ kind: "public" }, agent] as Viewer[]) {
      expect(projectMenu(viewer, person("ana"), { submissions: true })).toEqual(NOBODY);
      expect(projectMenu(viewer, null, { submissions: true })).toEqual(NOBODY);
    }
    // A person whose record is gone has no account to show.
    expect(projectMenu(owner, null, { submissions: true })).toEqual(NOBODY);
  });

  it("never holds anything of another person, whoever's record it is handed", () => {
    const marker = fc.stringMatching(/^[a-z0-9]{6,12}$/).map((s) => `MARK-${s}-KRAM`);
    fc.assert(
      fc.property(marker, marker, marker, fc.boolean(), (name, mail, more, submissions) => {
        const other = person("bruno", {
          displayName: name,
          email: `${mail}@example.org`,
          affiliation: more,
          bios: { en: more },
        });
        const told = projectMenu(signedIn("ana"), other, { submissions });
        expect(told).toEqual(NOBODY);
        expect(findLeaks(told, [name, mail, more])).toEqual([]);
        // And of their own record it holds the name and the address, never the rest.
        const own = projectMenu(
          signedIn("ana"),
          person("ana", { affiliation: more, bios: { en: more }, pronouns: more, orcid: more }),
          { submissions },
        );
        expect(findLeaks(own, [more])).toEqual([]);
      }),
    );
  });
});

/*
 * "Manage conference": who is shown the way in, and where it leads. A chair, a conference's
 * admin and a site admin are one group; a track chair manages the proposals of their tracks.
 * It is navigation only: what a page lets someone do is decided where it is done.
 */
describe("what the frame is told about the conferences a person manages", () => {
  const conference = (slug: string, phase: string, start = "2027-03-30") => ({
    id: `id-of-${slug}`,
    slug,
    phase,
    config: {
      title: { en: `Title of ${slug}` },
      defaultLanguage: "en",
      dates: { start, end: start },
    } as unknown as Parameters<typeof projectManaged>[1][number]["config"],
  });
  const draft = conference("a-draft", "draft", "2028-01-01");
  const open = conference("an-open-call", "cfp_open", "2027-03-30");
  const reviewing = conference("in-review", "reviewing", "2027-06-01");
  const archived = conference("long-ago", "archived", "2025-07-01");
  const all = [archived, open, draft, reviewing];
  const at = (k: { id: string }, role: PersonViewer["grants"][number]["role"]) => ({
    conferenceId: k.id,
    role,
    scope: [],
  });
  const manages = (viewer: Viewer, conferences = all) =>
    projectMenu(viewer, person("ana"), { submissions: false, conferences }).manages;
  const listed = (viewer: Viewer, conferences = all) =>
    projectManaged(viewer, conferences).conferences.map((k) => k.slug);

  it("is nothing for someone with no role, a reviewer, the public and an agent", () => {
    const reviewer = signedIn("ana", [at(open, "reviewer")]);
    const chair = signedIn("ana", [at(open, "chair")]);
    expect(manages(signedIn("ana"))).toEqual(NOTHING_TO_MANAGE);
    expect(manages(reviewer)).toEqual(NOTHING_TO_MANAGE);
    expect(listed(signedIn("ana"))).toEqual([]);
    expect(listed(reviewer)).toEqual([]);
    for (const tier of ["M", "C"] as const) {
      // An agent of a chair is no person: it is told what the public is told.
      const agent: AgentViewer = {
        kind: "agent",
        tokenId: "token",
        tier,
        conferenceId: open.id,
        owner: chair,
      };
      expect(projectMenu(agent, person("ana"), { submissions: true, conferences: all })).toEqual(
        NOBODY,
      );
      expect(listed(agent), tier).toEqual([]);
    }
    expect(projectMenu({ kind: "public" }, null, { submissions: false, conferences: all })).toEqual(
      NOBODY,
    );
    expect(listed({ kind: "public" })).toEqual([]);
  });

  it("opens a chair's one conference straight away, and an admin's the same", () => {
    for (const role of ["chair", "admin"] as const) {
      const viewer = signedIn("ana", [at(reviewing, role)]);
      expect(manages(viewer), role).toEqual({ count: 1, open: "in-review" });
      expect(listed(viewer), role).toEqual(["in-review"]);
    }
    // A conference still in draft is its chairs' to manage: nobody else sees it at all.
    expect(manages(signedIn("ana", [at(draft, "chair")]))).toEqual({ count: 1, open: "a-draft" });
  });

  it("opens a track chair's conference too, but not while it is a draft", () => {
    const viewer = signedIn("ana", [
      { conferenceId: reviewing.id, role: "track_chair", scope: ["a_track"] },
    ]);
    expect(manages(viewer)).toEqual({ count: 1, open: "in-review" });
    expect(listed(viewer)).toEqual(["in-review"]);
    const early = signedIn("ana", [
      { conferenceId: draft.id, role: "track_chair", scope: ["a_track"] },
    ]);
    expect(manages(early)).toEqual(NOTHING_TO_MANAGE);
    expect(listed(early)).toEqual([]);
  });

  it("leads to the list when there is more than one to choose from, newest first", () => {
    const two = signedIn("ana", [at(open, "chair"), at(reviewing, "track_chair")]);
    expect(manages(two)).toEqual({ count: 2, open: null });
    expect(listed(two)).toEqual(["in-review", "an-open-call"]);
    // An archived one beside a current one: the entry opens the current one, and the list
    // has both.
    const withOld = signedIn("ana", [at(open, "chair"), at(archived, "chair")]);
    expect(manages(withOld)).toEqual({ count: 2, open: "an-open-call" });
    expect(listed(withOld)).toEqual(["an-open-call", "long-ago"]);
    // Only archived ones: there is none to open straight away.
    expect(manages(signedIn("ana", [at(archived, "chair")]))).toEqual({ count: 1, open: null });
  });

  it("gives a site admin every conference, the drafts and the archived among them", () => {
    const admin: PersonViewer = { ...signedIn("ana"), siteAdmin: true };
    expect(manages(admin)).toEqual({ count: 4, open: null });
    expect(listed(admin)).toEqual(["a-draft", "in-review", "an-open-call", "long-ago"]);
    expect(manages(admin, [open, archived])).toEqual({ count: 2, open: "an-open-call" });
    expect(manages(admin, [])).toEqual(NOTHING_TO_MANAGE);
  });

  it("no longer counts a conference once the role there is gone", () => {
    const before = signedIn("ana", [at(open, "chair"), at(reviewing, "chair")]);
    const after = signedIn("ana", [at(reviewing, "chair")]);
    expect(manages(before)).toEqual({ count: 2, open: null });
    expect(manages(after)).toEqual({ count: 1, open: "in-review" });
    expect(listed(after)).toEqual(["in-review"]);
  });

  it("never names a conference the person does not manage, nor more of one than its name", () => {
    // Three marks that are never one string, whatever is drawn: each carries a word of its own.
    // Drawn alike, two of them were now and then the same string (fast-check favours a few,
    // "caller" and "length" among them), and the name of the person's own conference, which
    // they are rightly told, was then taken for a leak of the other one or of what is inside.
    const marker = (of: "theirs" | "others" | "inside") =>
      fc.stringMatching(/^[a-z0-9]{6,12}$/).map((s) => `mark-${of}-${s}-kram`);
    const role = fc.constantFrom("reviewer", "track_chair", "chair", "admin" as const);
    const [theirMark, othersMark, insideMark] = [
      marker("theirs"),
      marker("others"),
      marker("inside"),
    ];
    fc.assert(
      fc.property(theirMark, othersMark, insideMark, role, (theirs, others, inside, held) => {
        const mine = {
          ...conference(theirs, "reviewing"),
          config: {
            title: { en: "A conference of theirs" },
            defaultLanguage: "en",
            dates: { start: "2027-01-01", end: "2027-01-02" },
            // What a conference's configuration holds besides: none of it is for the list.
            contactEmail: `${inside}@example.org`,
            reviewPools: [{ key: inside }],
          } as unknown as ReturnType<typeof conference>["config"],
        };
        const other = {
          ...conference(others, "reviewing"),
          config: {
            ...conference(others, "reviewing").config,
            title: { en: `Title ${others}` },
          },
        };
        const viewer = signedIn("ana", [
          { conferenceId: mine.id, role: held, scope: [] },
          { conferenceId: "id-of-no-conference", role: "chair", scope: [] },
        ]);
        const told = [
          projectMenu(viewer, person("ana"), { submissions: false, conferences: [mine, other] }),
          projectManaged(viewer, [mine, other]),
        ];
        expect(findLeaks(told, [others, inside])).toEqual([]);
        // A reviewer manages nothing: their own conference is not named either.
        if (held === "reviewer") expect(findLeaks(told, [theirs])).toEqual([]);
        else expect(findLeaks(told, [theirs])).toEqual([theirs]);
      }),
    );
  });
});
