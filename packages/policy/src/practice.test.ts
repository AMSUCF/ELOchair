import {
  CONFERENCE_PHASES,
  ConferenceConfig,
  type ConferenceRole,
  conferences,
  practiceTitle,
} from "@elochair/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { projectEmailChoices } from "./notifications";
import { seesConference } from "./page";
import { isPractice, listsConference, projectPractice } from "./practice";
import { projectManaged, projectMenu } from "./projections";
import { projectMyReviews } from "./reviews";
import type { AgentViewer, PersonViewer, Viewer } from "./viewer";

/*
 * A practice conference (spec 07): hidden from every list and menu for whoever holds no role
 * in it, reached by its address by whoever could see any conference in that phase, and never
 * counted or opened as if it were the real one.
 */

const REAL = "the-real-conference";
const COPY = "its-practice-copy";
const ELSEWHERE = "another-conference";

const person = (
  grants: PersonViewer["grants"] = [],
  more: Partial<PersonViewer> = {},
): PersonViewer => ({ kind: "person", personId: "someone", siteAdmin: false, grants, ...more });
const granted = (role: ConferenceRole, conferenceId = COPY) =>
  person([{ conferenceId, role, scope: [] }]);
const agent = (owner: PersonViewer, conferenceId = COPY): AgentViewer => ({
  kind: "agent",
  tokenId: "token",
  tier: "M",
  conferenceId,
  owner,
});

const TITLE = { en: "A meeting", es: "Un encuentro" };
const config = ConferenceConfig.parse({
  ...conferences.elo2027,
  slug: "meeting",
  aliases: [],
  title: TITLE,
});
type Glance = {
  id: string;
  slug: string;
  phase: string;
  practiceOf: string | null;
  config: ConferenceConfig;
};
const real = (phase = "cfp_open"): Glance => ({
  id: REAL,
  slug: "meeting",
  phase,
  practiceOf: null,
  config,
});
const copy = (phase = "cfp_open"): Glance => ({
  id: COPY,
  slug: "meeting-practice",
  phase,
  practiceOf: REAL,
  config: { ...config, slug: "meeting-practice", title: practiceTitle(TITLE) },
});
const COPY_TITLE = { en: "A meeting (practice)", es: "Un encuentro (práctica)" };

/** Everyone who holds a role in the practice conference, or runs every conference. */
const inside: [string, Viewer][] = [
  ["a chair of it", granted("chair")],
  ["an admin of it", granted("admin")],
  ["a track chair of it", granted("track_chair")],
  ["a reviewer of it", granted("reviewer")],
  ["a site admin", person([], { siteAdmin: true })],
  ["a test person of it", person([], { testOf: COPY })],
  ["a chair's agent, for it", agent(granted("chair"))],
];
/** Everyone else, the real conference's own people among them. */
const outside: [string, Viewer][] = [
  ["the public", { kind: "public" }],
  ["someone signed in with no role", person()],
  ["a chair of the real conference only", granted("chair", REAL)],
  ["a reviewer of the real conference only", granted("reviewer", REAL)],
  ["a chair of another conference", granted("chair", ELSEWHERE)],
  ["a test person of the real conference", person([], { testOf: REAL })],
  // A test person exists at its own conference and nowhere else, whatever its rows say.
  [
    "a test person of another conference with a row here",
    person([{ conferenceId: COPY, role: "reviewer", scope: [] }], { testOf: ELSEWHERE }),
  ],
  ["a chair's agent, for the real conference", agent(granted("chair"), REAL)],
  // An agent is its token's conference's, whatever its owner holds elsewhere.
  [
    "an agent for another conference whose owner chairs this one too",
    agent(
      person([
        { conferenceId: COPY, role: "chair", scope: [] },
        { conferenceId: ELSEWHERE, role: "chair", scope: [] },
      ]),
      ELSEWHERE,
    ),
  ],
];

describe("a practice conference", () => {
  it("is one that was copied from another, and no other conference is", () => {
    expect(isPractice(copy())).toBe(true);
    expect(isPractice(real())).toBe(false);
    expect(isPractice({})).toBe(false);
    expect(isPractice({ practiceOf: null })).toBe(false);
  });

  it("is in the lists and menus of whoever holds a role in it, and of nobody else", () => {
    for (const [name, viewer] of inside) expect(listsConference(viewer, copy()), name).toBe(true);
    for (const [name, viewer] of outside) {
      expect(listsConference(viewer, copy()), name).toBe(false);
      // A real conference in the same phase is listed for all of them.
      expect(listsConference(viewer, real()), name).toBe(true);
    }
  });

  it("is reached by its address by anyone who could see a normal conference in that phase: being hidden from lists takes nothing away", () => {
    for (const phase of CONFERENCE_PHASES) {
      for (const [name, viewer] of [...inside, ...outside]) {
        expect(seesConference(viewer, copy(phase)), `${name}, ${phase}`).toBe(
          seesConference(viewer, { id: COPY, phase }),
        );
      }
    }
    for (const [name, viewer] of outside) {
      expect(seesConference(viewer, copy("reviewing")), name).toBe(true);
    }
  });

  it("is never listed for someone who may not see it at all, and never hides a real conference: for every viewer and phase", () => {
    const viewers = [...inside, ...outside].map(([, viewer]) => viewer);
    fc.assert(
      fc.property(
        fc.constantFrom(...viewers),
        fc.constantFrom(...CONFERENCE_PHASES),
        (viewer, phase) => {
          const k = copy(phase);
          if (listsConference(viewer, k)) expect(seesConference(viewer, k)).toBe(true);
          expect(listsConference(viewer, real(phase))).toBe(seesConference(viewer, real(phase)));
        },
      ),
    );
    // While it is a draft, it is its chairs' and its test people's, as any draft is.
    expect(listsConference(granted("reviewer"), copy("draft"))).toBe(false);
    expect(listsConference(granted("chair"), copy("draft"))).toBe(true);
  });

  it("tells whoever may see it that it is one, and where the real conference is, if they may see that too", () => {
    for (const [name, viewer] of [...inside, ...outside]) {
      expect(projectPractice(viewer, copy(), real()), name).toEqual({
        view: "practice",
        practice: true,
        of: { slug: "meeting", title: TITLE, defaultLanguage: "en" },
      });
      expect(projectPractice(viewer, real(), null), name).toEqual({
        view: "practice",
        practice: false,
      });
    }
    // The real conference is still a draft: only who may see it is told where it is.
    const draft = real("draft");
    expect(projectPractice({ kind: "public" }, copy(), draft)).toEqual({
      view: "practice",
      practice: true,
      of: null,
    });
    expect(projectPractice(granted("chair"), copy(), draft)?.practice).toBe(true);
    expect(projectPractice(granted("chair"), copy(), draft)).toMatchObject({ of: null });
    expect(
      projectPractice(
        person([
          { conferenceId: COPY, role: "chair", scope: [] },
          { conferenceId: REAL, role: "chair", scope: [] },
        ]),
        copy(),
        draft,
      ),
    ).toMatchObject({ of: { slug: "meeting" } });
    // Nothing is said of a conference the viewer may not see, practice or not.
    expect(projectPractice({ kind: "public" }, copy("draft"), real())).toBeNull();
    expect(projectPractice(person(), real("draft"), null)).toBeNull();
    // Handed a conference that is not the one it was copied from, it names none.
    expect(
      projectPractice(person(), copy(), { ...real(), id: ELSEWHERE, slug: "other" }),
    ).toMatchObject({ practice: true, of: null });
    // And never another practice conference as "the real one".
    expect(projectPractice(person(), copy(), { ...real(), practiceOf: ELSEWHERE })).toMatchObject({
      practice: true,
      of: null,
    });
  });

  it("is in the list of the conferences a person manages, marked, and is not what 'Manage conference' opens", () => {
    const own = {
      id: "someone",
      email: "someone@example.org",
      displayName: "Someone",
    };
    const both = person([
      { conferenceId: REAL, role: "chair", scope: [] },
      { conferenceId: COPY, role: "chair", scope: [] },
    ]);
    // The real one is opened straight away, as when it was the only one; both are counted,
    // so the menu of a management page offers the list.
    expect(
      projectMenu(both, own, { submissions: false, conferences: [real(), copy()] }).manages,
    ).toEqual({ count: 2, open: "meeting" });
    expect(
      projectMenu(both, own, { submissions: false, conferences: [copy(), real()] }).manages,
    ).toEqual({ count: 2, open: "meeting" });
    // Someone who manages the practice conference only is led to the list, which has it.
    expect(
      projectMenu(granted("chair"), own, { submissions: false, conferences: [real(), copy()] })
        .manages,
    ).toEqual({ count: 1, open: null });
    const managed = projectManaged(both, [copy(), real()]);
    expect(managed.conferences).toEqual([
      { slug: "meeting", title: TITLE, defaultLanguage: "en", phase: "cfp_open" },
      {
        slug: "meeting-practice",
        title: COPY_TITLE,
        defaultLanguage: "en",
        phase: "cfp_open",
        practice: true,
      },
    ]);
    // A real conference's entry says nothing about practice: it is what it was.
    expect(Object.keys(managed.conferences[0] ?? {})).not.toContain("practice");
    // Someone with no role in it is not shown it there, whatever they are handed.
    expect(projectManaged(granted("chair", REAL), [copy(), real()]).conferences).toHaveLength(1);
  });

  it("is marked among a person's choices about email and in their list of reviews, and a real conference's entry is what it was", () => {
    const reviewer = person([
      { conferenceId: REAL, role: "reviewer", scope: [] },
      { conferenceId: COPY, role: "reviewer", scope: [] },
    ]);
    expect(projectEmailChoices(reviewer, copy(), null)?.conference).toEqual({
      slug: "meeting-practice",
      title: COPY_TITLE,
      defaultLanguage: "en",
      practice: true,
    });
    expect(projectEmailChoices(reviewer, real(), null)?.conference).toEqual({
      slug: "meeting",
      title: TITLE,
      defaultLanguage: "en",
    });
    // And so is their list of reviews there.
    expect(projectMyReviews(reviewer, copy("reviewing"), [], [])?.conference).toMatchObject({
      slug: "meeting-practice",
      practice: true,
    });
    expect(
      Object.keys(projectMyReviews(reviewer, real("reviewing"), [], [])?.conference ?? {}),
    ).toEqual(["slug", "title", "timezone", "defaultLanguage"]);
  });
});
