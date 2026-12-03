/**
 * What the chairs typed about someone they invited from a list (spec 05, §1.7): a name, an
 * affiliation, a country, languages. It is the chairs' own. Every detail carries a marker here,
 * the profile's and the typed one apart; each view is rendered for each kind of viewer and
 * searched for what it must not hold.
 */
import {
  type ConferenceConfig,
  ConferenceConfig as ConfigSchema,
  conferences,
  type Person,
  ROLE_INVITATIONS,
  type RoleInvitation,
  type Submission,
} from "@elochair/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { SubmissionContext } from "./access";
import { projectAssignments, projectProposalReviewers, type ReviewersRecord } from "./assignments";
import {
  chairsTyped,
  invitationsLeft,
  type ListRowResult,
  type PeopleRecord,
  projectInvitedList,
  projectPeople,
  projectRoleInvitation,
  reviewerDetails,
} from "./people";
import { findLeaks } from "./testing";
import { type AgentViewer, type PersonViewer, PUBLIC, type Viewer } from "./viewer";

const CONFIG: ConferenceConfig = ConfigSchema.parse(conferences.elo2026);
const [POOL_A] = CONFIG.reviewPools.map((p) => p.key) as [string, string];
const TYPE_A = CONFIG.submissionTypes.find((t) => t.reviewPool === POOL_A)?.key ?? "";
const NOW = new Date(Date.parse(CONFIG.deadlines.submissionsClose) + 1000);
const DAY = 24 * 60 * 60 * 1000;
const at = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString();
const RUNS = { numRuns: 400 };

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CONFERENCE = uuid(1);
const ELSEWHERE = uuid(2);
const CHAIR = uuid(10);
const AUTHOR = uuid(700);
const PROPOSAL = uuid(5001);

const viewer = (
  personId: string,
  grants: PersonViewer["grants"] = [],
  siteAdmin = false,
): PersonViewer => ({ kind: "person", personId, siteAdmin, grants });
const chairOf = (conferenceId: string, personId = CHAIR) =>
  viewer(personId, [{ conferenceId, role: "chair", scope: [] }]);
const agentOf = (owner: PersonViewer, tier: "M" | "C"): AgentViewer => ({
  kind: "agent",
  tokenId: uuid(99),
  tier,
  conferenceId: CONFERENCE,
  owner,
});

const DETAILS = ["name", "affiliation", "country", "languages"] as const;
type Detail = (typeof DETAILS)[number];
type Which = Record<Detail, boolean>;
const ALL: Which = { name: true, affiliation: true, country: true, languages: true };
const NONE: Which = { name: false, affiliation: false, country: false, languages: false };

/** What the chairs typed about person `n`, and what that person's own profile says. */
const typedMark = (detail: Detail, n: number) => `TYPED-${detail.toUpperCase()}-${n}`;
const ownMark = (detail: Detail, n: number) => `OWN-${detail.toUpperCase()}-${n}`;

type State = "waiting" | "expired" | "declined" | "accepted" | "cancelled";

function invitation(
  n: number,
  state: State,
  typed: Which = ALL,
  more: Partial<RoleInvitation> = {},
): RoleInvitation {
  return {
    id: uuid(1000 + n),
    conferenceId: CONFERENCE,
    personId: uuid(n),
    role: "reviewer",
    pools: [POOL_A],
    invitedEmail: `invited-${n}@example.org`,
    invitedName: typed.name ? typedMark("name", n) : null,
    invitedAffiliation: typed.affiliation ? typedMark("affiliation", n) : null,
    invitedCountry: typed.country ? typedMark("country", n) : null,
    invitedLanguages: typed.languages ? [typedMark("languages", n)] : [],
    lang: "en",
    sentAt: at(-40),
    expiresAt: state === "expired" ? at(-1) : at(20),
    answer: state === "accepted" || state === "declined" ? state : null,
    answeredAt: state === "accepted" || state === "declined" ? at(-2) : null,
    cancelledAt: state === "cancelled" ? at(-3) : null,
    ...more,
  };
}

function person(n: number, own: Which = ALL): Person {
  return {
    id: uuid(n),
    email: `invited-${n}@example.org`,
    displayName: own.name ? ownMark("name", n) : null,
    orcid: null,
    affiliation: own.affiliation ? ownMark("affiliation", n) : null,
    country: own.country ? ownMark("country", n) : null,
    languages: own.languages ? [ownMark("languages", n)] : [],
    bios: {},
    pronouns: null,
  };
}

/** A submitted proposal by the author, which takes reviewers: the call has closed. */
function proposal(): SubmissionContext {
  const submission: Submission = {
    id: PROPOSAL,
    conferenceId: CONFERENCE,
    ownerPersonId: AUTHOR,
    version: 1,
    typeKey: TYPE_A,
    trackKey: null,
    topicKeys: [],
    language: "en",
    title: "T",
    abstract: "A",
    fields: {},
    participationMode: null,
    status: "submitted",
    createdAt: at(-30),
    updatedAt: at(-30),
    submittedAt: at(-29),
  };
  return {
    config: CONFIG,
    phase: "reviewing",
    submission,
    contributions: [
      {
        submissionId: PROPOSAL,
        personId: AUTHOR,
        role: "lead",
        position: 0,
        status: "confirmed",
        invitedEmail: null,
        invitedName: null,
        invitedAffiliation: null,
      },
    ],
    assignments: [],
    conflicts: [],
  };
}

describe("what the chairs typed about a reviewer", () => {
  it("is read from the invitations to review that the person accepted, and from no other", () => {
    const typed = (invitations: RoleInvitation[]) => chairsTyped(invitations, CONFERENCE, uuid(50));
    const nothing = { name: null, affiliation: null, country: null, languages: [] };
    expect(typed([invitation(50, "accepted")])).toEqual({
      name: "TYPED-NAME-50",
      affiliation: "TYPED-AFFILIATION-50",
      country: "TYPED-COUNTRY-50",
      languages: ["TYPED-LANGUAGES-50"],
    });
    // One that waits, was declined, expired or cancelled gives a role holder nothing.
    for (const state of ["waiting", "expired", "declined", "cancelled"] as const) {
      expect(typed([invitation(50, state)]), state).toEqual(nothing);
    }
    // Nor does an invitation to be a chair, one of another conference, or another person's.
    expect(typed([invitation(50, "accepted", ALL, { role: "chair", pools: [] })])).toEqual(nothing);
    expect(typed([invitation(50, "accepted", ALL, { conferenceId: ELSEWHERE })])).toEqual(nothing);
    expect(typed([invitation(51, "accepted")])).toEqual(nothing);
    expect(typed([])).toEqual(nothing);
    // An accepted invitation stays one whatever else its row says.
    expect(typed([invitation(50, "accepted", ALL, { cancelledAt: at(-1) })]).name).toBe(
      "TYPED-NAME-50",
    );
  });

  it("is, for each detail, what the invitation answered last says about it", () => {
    const first = invitation(50, "accepted", ALL, { id: uuid(2001), answeredAt: at(-9) });
    const later = invitation(50, "accepted", NONE, {
      id: uuid(2002),
      answeredAt: at(-3),
      invitedAffiliation: "LATER-AFFILIATION",
      invitedName: "   ",
    });
    for (const invitations of [
      [first, later],
      [later, first],
    ]) {
      expect(chairsTyped(invitations, CONFERENCE, uuid(50))).toEqual({
        // The later invitation says nothing of a name (spaces are nothing): the earlier one's.
        name: "TYPED-NAME-50",
        affiliation: "LATER-AFFILIATION",
        country: "TYPED-COUNTRY-50",
        languages: ["TYPED-LANGUAGES-50"],
      });
    }
  });

  it("fills in only what the person's own profile says nothing about, and is marked there", () => {
    const typed = chairsTyped([invitation(50, "accepted")], CONFERENCE, uuid(50));
    expect(reviewerDetails(person(50, ALL), typed)).toEqual({
      displayName: "OWN-NAME-50",
      affiliation: "OWN-AFFILIATION-50",
      country: "OWN-COUNTRY-50",
      worksIn: ["OWN-LANGUAGES-50"],
      typed: [],
    });
    expect(reviewerDetails(person(50, NONE), typed)).toEqual({
      displayName: "TYPED-NAME-50",
      affiliation: "TYPED-AFFILIATION-50",
      country: "TYPED-COUNTRY-50",
      worksIn: ["TYPED-LANGUAGES-50"],
      typed: ["displayName", "affiliation", "country", "worksIn"],
    });
    expect(reviewerDetails(person(50, { ...NONE, name: true, country: true }), typed)).toEqual({
      displayName: "OWN-NAME-50",
      affiliation: "TYPED-AFFILIATION-50",
      country: "OWN-COUNTRY-50",
      worksIn: ["TYPED-LANGUAGES-50"],
      typed: ["affiliation", "worksIn"],
    });
    // A profile that holds only spaces says nothing; and no profile at all is nothing said.
    const blank = { ...person(50, NONE), displayName: "  ", affiliation: " " };
    expect(reviewerDetails(blank, typed).typed).toEqual([
      "displayName",
      "affiliation",
      "country",
      "worksIn",
    ]);
    expect(reviewerDetails(undefined, typed).displayName).toBe("TYPED-NAME-50");
    // Nothing typed and nothing said: nothing, and nothing marked.
    expect(reviewerDetails(person(50, NONE), chairsTyped([], CONFERENCE, uuid(50)))).toEqual({
      displayName: null,
      affiliation: null,
      country: null,
      worksIn: [],
      typed: [],
    });
  });
});

/*
 * The generated property. A conference with people the chairs invited from a list: each in a
 * state of their own, with some details typed by the chairs and some said by their own
 * profile, some of them holding the reviewer's role. Every view that is made from those
 * invitations is rendered for every kind of viewer.
 */
type Invitee = {
  n: number;
  state: State;
  /** Which details the chairs typed, and which the person's own profile says. */
  typed: Which;
  own: Which;
  /** Whether they hold the reviewer's role (by accepting, or given on the server). */
  holds: boolean;
};
const which: fc.Arbitrary<Which> = fc.record({
  name: fc.boolean(),
  affiliation: fc.boolean(),
  country: fc.boolean(),
  languages: fc.boolean(),
});
const scenario: fc.Arbitrary<Invitee[]> = fc.uniqueArray(
  fc
    .record({
      n: fc.integer({ min: 100, max: 130 }),
      state: fc.constantFrom<State>("waiting", "expired", "declined", "accepted", "cancelled"),
      typed: which,
      own: which,
      holds: fc.boolean(),
    })
    // Whoever accepted an invitation to review holds the role, unless it was removed since.
    .map((x) => ({ ...x, holds: x.state === "accepted" ? x.holds || x.n % 4 !== 0 : x.holds })),
  { minLength: 1, maxLength: 8, selector: (x) => x.n },
);

function world(invitees: Invitee[]) {
  const invitations = invitees.map((x) => invitation(x.n, x.state, x.typed));
  const holders = invitees.filter((x) => x.holds);
  const people = new Map<string, Person>([
    [CHAIR, person(10)],
    ...holders.map((x) => [uuid(x.n), person(x.n, x.own)] as [string, Person]),
  ]);
  const grants = holders.map((x) => ({
    personId: uuid(x.n),
    role: "reviewer" as const,
    scope: [POOL_A],
  }));
  const submissions = [proposal()];
  const peopleRecord: PeopleRecord = {
    conferenceId: CONFERENCE,
    poolKeys: CONFIG.reviewPools.map((p) => p.key),
    grants: [{ personId: CHAIR, role: "chair", scope: [] }, ...grants],
    reviewerProfiles: [],
    people,
    invitations,
    sentByViewer: 0,
    submissions,
    sentReviews: [],
  };
  const reviewersRecord: ReviewersRecord = {
    conferenceId: CONFERENCE,
    config: CONFIG,
    phase: "reviewing",
    reviewers: grants.map((g) => ({ personId: g.personId, scope: g.scope })),
    reviewerProfiles: [],
    people,
    // Handed every invitation, in whatever state: the rule says which of them count.
    invitations,
    submissions,
    conflictReleased: new Map(),
    reviews: [],
    declines: [],
  };
  return { invitations, people, peopleRecord, reviewersRecord };
}

/** The rules that render a view from what the chairs typed. A test may hand in broken ones. */
type Rules = {
  people: typeof projectPeople;
  page: typeof projectRoleInvitation;
  reviewers: typeof projectProposalReviewers;
};
const RULES: Rules = {
  people: projectPeople,
  page: projectRoleInvitation,
  reviewers: projectProposalReviewers,
};

const CHAIRS: [string, PersonViewer][] = [
  ["a chair", chairOf(CONFERENCE)],
  ["an admin", viewer(uuid(11), [{ conferenceId: CONFERENCE, role: "admin", scope: [] }])],
  ["a site admin", viewer(uuid(12), [], true)],
];
/** Everyone who is not a chair of the conference in person, the invited people among them. */
const others = (invitees: Invitee[]): [string, Viewer][] => [
  ["the public", PUBLIC],
  ["someone with no role", viewer(uuid(20))],
  ["the proposal's author", viewer(AUTHOR)],
  [
    "another reviewer",
    viewer(uuid(21), [{ conferenceId: CONFERENCE, role: "reviewer", scope: [] }]),
  ],
  [
    "a track chair",
    viewer(uuid(22), [{ conferenceId: CONFERENCE, role: "track_chair", scope: [] }]),
  ],
  ["a chair of another conference", chairOf(ELSEWHERE, uuid(23))],
  ["a test person of the conference", { ...viewer(uuid(24)), testOf: CONFERENCE }],
  ["a chair's tier M agent", agentOf(chairOf(CONFERENCE), "M")],
  ["a chair's tier C agent", agentOf(chairOf(CONFERENCE), "C")],
  ["a site admin's agent", agentOf(viewer(uuid(12), [], true), "C")],
  // The invited people themselves, signed in: as a reviewer if they hold the role.
  ...invitees.map(
    (x) =>
      [
        `invited person ${x.n}`,
        viewer(
          uuid(x.n),
          x.holds ? [{ conferenceId: CONFERENCE, role: "reviewer", scope: [POOL_A] }] : [],
        ),
      ] as [string, Viewer],
  ),
];

/** What a viewer is given of everything that is made from the invitations. */
function given(rules: Rules, v: Viewer, w: ReturnType<typeof world>) {
  const conference = { slug: "made-up", config: CONFIG };
  return {
    people: rules.people(v, w.peopleRecord, NOW),
    pages: w.invitations.map((inv) =>
      rules.page(v, inv, conference, w.people.get(inv.personId), NOW),
    ),
    reviewers: rules.reviewers(v, w.reviewersRecord, PROPOSAL, NOW),
    assignments: projectAssignments(v, w.reviewersRecord, NOW),
    sent: projectInvitedList(v, CONFERENCE, { results: [{ outcome: "sent" }], sentByViewer: 1 }),
  };
}

/** The property: what the chairs typed, and who is given it. */
const typedStaysTheChairs = (rules: Rules) =>
  fc.property(scenario, (invitees) => {
    const w = world(invitees);
    const typedMarks = invitees.flatMap((x) => DETAILS.map((d) => typedMark(d, x.n)));

    // 1. Nobody but a chair of the conference, in person, is given any of it, in any view.
    for (const [who, v] of others(invitees)) {
      const views = given(rules, v, w);
      expect(findLeaks(views, typedMarks), who).toEqual([]);
      expect(views.people, who).toBeNull();
      expect(views.reviewers, who).toBeNull();
    }

    for (const [who, chair] of CHAIRS) {
      const views = given(rules, chair, w);
      // 2. The page an invitation's link opens holds none of it, whoever opens the link.
      expect(findLeaks(views.pages, typedMarks), who).toEqual([]);

      for (const x of invitees) {
        const marks = (d: Detail) => typedMark(d, x.n);
        const listed = views.people?.invitations.find(
          (i) => i.email === `invited-${x.n}@example.org`,
        );
        const row = views.people?.reviewers.find((r) => r.personId === uuid(x.n));
        const candidate = views.reviewers?.candidates.find((c) => c.personId === uuid(x.n));

        // 3. An invitation nobody accepted is listed for the chairs as they typed it.
        if (x.state === "waiting" || x.state === "expired" || x.state === "declined") {
          expect(listed, `${who} ${x.n}`).toMatchObject({
            name: x.typed.name ? marks("name") : null,
            affiliation: x.typed.affiliation ? marks("affiliation") : null,
            country: x.typed.country ? marks("country") : null,
            languages: x.typed.languages ? [marks("languages")] : [],
          });
        } else {
          expect(listed, `${who} ${x.n}`).toBeUndefined();
        }

        // 4. A reviewer is shown by their own profile. What the chairs typed on an invitation
        //    they accepted fills in only what the profile says nothing about, and is marked.
        expect(row !== undefined, `${who} ${x.n}`).toBe(x.holds);
        if (!row) continue;
        const counts = x.state === "accepted";
        const expected = (d: Detail) =>
          x.own[d] ? ownMark(d, x.n) : counts && x.typed[d] ? marks(d) : null;
        expect(
          {
            displayName: row.displayName,
            affiliation: row.affiliation,
            country: row.country,
            worksIn: row.worksIn,
          },
          `${who} ${x.n}`,
        ).toEqual({
          displayName: expected("name"),
          affiliation: expected("affiliation"),
          country: expected("country"),
          worksIn: expected("languages") === null ? [] : [expected("languages")],
        });
        const marked = (["name", "affiliation", "country", "languages"] as const)
          .filter((d) => !x.own[d] && counts && x.typed[d])
          .map((d) => (d === "name" ? "displayName" : d === "languages" ? "worksIn" : d));
        expect(row.typed, `${who} ${x.n}`).toEqual(marked);

        // 5. Whoever assigns is shown the languages the same way, and nothing else that was
        //    typed: a candidate's name is their own.
        expect(candidate, `${who} ${x.n}`).toMatchObject({
          displayName: x.own.name ? ownMark("name", x.n) : null,
          worksIn: row.worksIn,
          worksInTyped: row.typed.includes("worksIn"),
        });
      }
      const neverThere = invitees.flatMap((x) =>
        (["name", "affiliation", "country"] as const).map((d) => typedMark(d, x.n)),
      );
      expect(findLeaks([views.reviewers, views.assignments, views.sent], neverThere), who).toEqual(
        [],
      );
    }
  });

describe("what the chairs typed is the chairs' own", () => {
  it("no reviewer, author, invited person, agent or visitor is given it; the chairs are, marked", () => {
    fc.assert(typedStaysTheChairs(RULES), RUNS);
  });

  it("the property catches a rule that is broken", () => {
    const anyone = chairOf(CONFERENCE);
    const broken: [string, Rules][] = [
      [
        "a People page that does not ask who is looking",
        { ...RULES, people: (_v, rec, now) => projectPeople(anyone, rec, now) },
      ],
      [
        "a People page that an agent reads as the chair it belongs to",
        {
          ...RULES,
          people: (v, rec, now) => projectPeople(v.kind === "agent" ? v.owner : v, rec, now),
        },
      ],
      [
        "an invitation's page that shows the name the chairs typed",
        {
          ...RULES,
          page: (v, inv, conference, invitee, now) => {
            const view = projectRoleInvitation(v, inv, conference, invitee, now);
            return view && ({ ...view, name: inv.invitedName } as typeof view);
          },
        },
      ],
      [
        "an invitation's page that shows the affiliation and the country",
        {
          ...RULES,
          page: (v, inv, conference, invitee, now) => {
            const view = projectRoleInvitation(v, inv, conference, invitee, now);
            return (
              view &&
              ({ ...view, about: [inv.invitedAffiliation, inv.invitedCountry] } as typeof view)
            );
          },
        },
      ],
      [
        "a list of candidates that a reviewer may read",
        {
          ...RULES,
          reviewers: (v, rec, id, now) =>
            projectProposalReviewers(v.kind === "person" ? anyone : v, rec, id, now),
        },
      ],
      [
        "a People page where what was typed takes the profile's place",
        {
          ...RULES,
          people: (v, rec, now) => {
            const view = projectPeople(v, rec, now);
            return (
              view && {
                ...view,
                reviewers: view.reviewers.map((r) => {
                  const typed = chairsTyped(rec.invitations, rec.conferenceId, r.personId);
                  return { ...r, affiliation: typed.affiliation ?? r.affiliation };
                }),
              }
            );
          },
        },
      ],
      [
        "a People page that does not mark what was typed",
        {
          ...RULES,
          people: (v, rec, now) => {
            const view = projectPeople(v, rec, now);
            return view && { ...view, reviewers: view.reviewers.map((r) => ({ ...r, typed: [] })) };
          },
        },
      ],
      [
        "a People page that fills a role holder in from an invitation nobody accepted",
        {
          ...RULES,
          people: (v, rec, now) => {
            const view = projectPeople(v, rec, now);
            const asIfAccepted = projectPeople(
              v,
              {
                ...rec,
                invitations: rec.invitations.map((inv) =>
                  inv.answer === null && inv.cancelledAt === null
                    ? { ...inv, answer: "accepted" as const, answeredAt: at(-1) }
                    : inv,
                ),
              },
              now,
            );
            return view && asIfAccepted && { ...view, reviewers: asIfAccepted.reviewers };
          },
        },
      ],
    ];
    for (const [what, rules] of broken) {
      expect(() => fc.assert(typedStaysTheChairs(rules), RUNS), what).toThrow();
    }
  });

  it("a chair or a track chair is shown by name and address, whatever was typed about them", () => {
    // Someone who accepted an invitation to review, and chairs the conference as well.
    const rec = world([{ n: 100, state: "accepted", typed: ALL, own: NONE, holds: true }]);
    const both: PeopleRecord = {
      ...rec.peopleRecord,
      grants: [
        ...rec.peopleRecord.grants,
        { personId: uuid(100), role: "chair", scope: [] },
        { personId: uuid(100), role: "track_chair", scope: [] },
      ],
    };
    const view = projectPeople(chairOf(CONFERENCE), both, NOW);
    expect(view?.chairs.find((c) => c.personId === uuid(100))).toEqual({
      personId: uuid(100),
      displayName: null,
      email: "invited-100@example.org",
      you: false,
    });
    expect(view?.trackChairs).toEqual([
      { personId: uuid(100), displayName: null, email: "invited-100@example.org", tracks: [] },
    ]);
    // Listed as a reviewer too, and there what was typed fills in.
    expect(view?.reviewers[0]).toMatchObject({ displayName: "TYPED-NAME-100" });
  });
});

describe("what a chair is told after inviting a list", () => {
  const results: ListRowResult[] = [
    { outcome: "sent" },
    { outcome: "already_has_role" },
    { outcome: "already_invited" },
    { outcome: "over_limit" },
    { outcome: "refused", reason: "twice" },
    { outcome: "refused", reason: "invalid", paths: ["email"] },
    { outcome: "sent" },
  ];

  it("is each row's answer in its place, how many went out, and how many are left of the day", () => {
    expect(
      projectInvitedList(chairOf(CONFERENCE), CONFERENCE, { results, sentByViewer: 50 }),
    ).toEqual({ view: "invited_list", results, sent: 2, invitationsLeft: 150 });
    expect(invitationsLeft(0)).toBe(ROLE_INVITATIONS.perInviterPerDay);
    expect(invitationsLeft(ROLE_INVITATIONS.perInviterPerDay)).toBe(0);
    // Never less than none, whatever the ledger holds.
    expect(invitationsLeft(ROLE_INVITATIONS.perInviterPerDay + 30)).toBe(0);
  });

  it("is for a chair of that conference in person, and nobody else", () => {
    const done = { results, sentByViewer: 2 };
    for (const [who, v] of CHAIRS) {
      expect(projectInvitedList(v, CONFERENCE, done), who).not.toBeNull();
    }
    for (const [who, v] of others([])) {
      expect(projectInvitedList(v, CONFERENCE, done), who).toBeNull();
    }
    expect(projectInvitedList(chairOf(CONFERENCE), ELSEWHERE, done)).toBeNull();
  });

  it("the People page says how many invitations the chair looking can still send", () => {
    const rec = world([]).peopleRecord;
    expect(projectPeople(chairOf(CONFERENCE), rec, NOW)?.invitationsLeft).toBe(200);
    expect(
      projectPeople(chairOf(CONFERENCE), { ...rec, sentByViewer: 198 }, NOW)?.invitationsLeft,
    ).toBe(2);
    expect(
      projectPeople(chairOf(CONFERENCE), { ...rec, sentByViewer: 900 }, NOW)?.invitationsLeft,
    ).toBe(0);
  });
});
