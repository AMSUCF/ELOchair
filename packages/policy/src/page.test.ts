import { ConferencePage, ConferenceRole } from "@elochair/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  canEditLook,
  canEditPage,
  type LookRecord,
  type PageImage,
  type PageRecord,
  pageImageAccess,
  projectLook,
  projectPageDraft,
  projectPublicPage,
  seesConference,
} from "./page";
import type { AgentViewer, PersonViewer, Viewer } from "./viewer";

const HERE = "conference-here";
const ELSEWHERE = "conference-elsewhere";

const person = (
  grants: PersonViewer["grants"] = [],
  more: Partial<PersonViewer> = {},
): PersonViewer => ({ kind: "person", personId: "someone", siteAdmin: false, grants, ...more });
const granted = (role: ConferenceRole, conferenceId = HERE) =>
  person([{ conferenceId, role, scope: [] }]);
const agent = (owner: PersonViewer, tier: "M" | "C", conferenceId = HERE): AgentViewer => ({
  kind: "agent",
  tokenId: "token",
  tier,
  conferenceId,
  owner,
});

/** Everyone who is not a chair of the conference in person. */
const others: [string, Viewer][] = [
  ["the public", { kind: "public" }],
  ["someone signed in with no role", person()],
  ["a reviewer", granted("reviewer")],
  ["a track chair", granted("track_chair")],
  ["a chair of another conference", granted("chair", ELSEWHERE)],
  ["a test person of the conference", person([], { testOf: HERE })],
  [
    "a chair acting as a test person",
    person([], { testOf: HERE, acting: { by: "the-chair", conferenceId: HERE } }),
  ],
  ["a chair's agent of tier M", agent(granted("chair"), "M")],
  ["a chair's agent of tier C", agent(granted("chair"), "C")],
  ["a site admin's agent", agent(person([], { siteAdmin: true }), "M")],
];
const chairs: [string, Viewer][] = [
  ["a chair", granted("chair")],
  ["an admin", granted("admin")],
  ["a site admin", person([], { siteAdmin: true })],
];

const image = (id: string, description: string): PageImage => ({
  id,
  kind: "png",
  bytes: 1234,
  width: 40,
  height: 30,
  description,
  addedAt: "2027-01-01T00:00:00.000Z",
});
const PUBLISHED = "11111111-1111-4111-8111-111111111111";
const DRAFTED = "22222222-2222-4222-8222-222222222222";
const BEFORE = "33333333-3333-4333-8333-333333333333";
const UNPLACED = "44444444-4444-4444-8444-444444444444";
const ELSEWHERE_PICTURE = "55555555-5555-4555-8555-555555555555";

const page = (words: string, picture: string) =>
  ConferencePage.parse({
    sections: [
      { kind: "text", anchor: "call", body: { en: [{ type: "p", runs: [{ text: words }] }] } },
      { kind: "picture", anchor: "venue", image: { id: picture, alt: { en: `${words} picture` } } },
    ],
  });

const record = (phase = "cfp_open", words = ["PUBLISHED", "DRAFT", "BEFORE"]): PageRecord => ({
  conference: { id: HERE, phase },
  version: 7,
  published: page(words[0] ?? "", PUBLISHED),
  draft: page(words[1] ?? "", DRAFTED),
  previous: page(words[2] ?? "", BEFORE),
  publishedAt: "2027-01-02T00:00:00.000Z",
  draftSavedAt: "2027-01-03T00:00:00.000Z",
  draftIsPublished: false,
  images: [
    image(PUBLISHED, "DESCRIBED-PUBLISHED"),
    image(DRAFTED, "DESCRIBED-DRAFT"),
    image(BEFORE, "DESCRIBED-BEFORE"),
    image(UNPLACED, "DESCRIBED-UNPLACED"),
  ],
});

describe("who changes a conference's page", () => {
  it("is its chairs, its admins and the site admins, in person", () => {
    for (const [name, viewer] of chairs) expect(canEditPage(viewer, HERE), name).toBe(true);
  });

  it("is nobody else: not the public, a reviewer, a track chair, a chair elsewhere, a test person, or an agent of any tier whoever it acts for", () => {
    for (const [name, viewer] of others) expect(canEditPage(viewer, HERE), name).toBe(false);
  });

  it("is settled for every role there is", () => {
    const may = ConferenceRole.options.filter((role) => canEditPage(granted(role), HERE));
    expect(may).toEqual(["admin", "chair"]);
  });
});

describe("who reads a conference's page", () => {
  it("gives everyone the published page of a conference that is public, and of each picture it uses the size and nothing else", () => {
    for (const [name, viewer] of [...others, ...chairs]) {
      const view = projectPublicPage(viewer, record());
      expect(view?.page, name).toEqual(record().published);
      expect(view?.pictures, name).toEqual({ [PUBLISHED]: { width: 40, height: 30 } });
    }
  });

  it("gives nobody a draft conference's page but its chairs, their agents for that conference and its test people", () => {
    const draft = record("draft");
    for (const [name, viewer] of others) {
      const sees = seesConference(viewer, draft.conference);
      expect(projectPublicPage(viewer, draft) !== null, name).toBe(sees);
    }
    expect(seesConference({ kind: "public" }, draft.conference)).toBe(false);
    expect(seesConference(granted("reviewer"), draft.conference)).toBe(false);
    expect(seesConference(granted("track_chair"), draft.conference)).toBe(false);
    expect(seesConference(granted("chair", ELSEWHERE), draft.conference)).toBe(false);
    expect(seesConference(agent(granted("chair"), "M", ELSEWHERE), draft.conference)).toBe(false);
    expect(seesConference(agent(granted("chair"), "M"), draft.conference)).toBe(true);
    expect(seesConference(person([], { testOf: HERE }), draft.conference)).toBe(true);
    for (const [name, viewer] of chairs)
      expect(seesConference(viewer, draft.conference), name).toBe(true);
  });

  it("says nothing of a conference with no published page but that it has none", () => {
    const none = { ...record(), published: null };
    expect(projectPublicPage({ kind: "public" }, none)).toEqual({ page: null, pictures: {} });
  });

  it("never puts a word of the draft, of the page before, or of a picture's description into what everyone is given, whatever they hold", () => {
    const words = fc.stringMatching(/^[A-Z]{12,20}$/);
    fc.assert(
      fc.property(
        fc.constantFrom(...others, ...chairs),
        fc.constantFrom("cfp_open", "reviewing", "published", "archived", "draft"),
        words,
        words,
        words,
        ([, viewer], phase, shown, draft, before) => {
          fc.pre(new Set([shown, draft, before]).size === 3);
          fc.pre(![draft, before].some((w) => shown.includes(w)));
          const given = JSON.stringify(
            projectPublicPage(viewer, record(phase, [shown, draft, before])),
          );
          for (const kept of [
            draft,
            before,
            "DESCRIBED",
            DRAFTED,
            BEFORE,
            UNPLACED,
            "someone",
            "2027-01-0",
          ]) {
            if (given.includes(kept)) return false;
          }
          return true;
        },
      ),
    );
  });

  it("gives the draft, with what surrounds it, to a chair in person and to nobody else", () => {
    for (const [name, viewer] of others)
      expect(projectPageDraft(viewer, record()), name).toBeNull();
    for (const [name, viewer] of chairs) {
      const view = projectPageDraft(viewer, record());
      expect(view?.draft, name).toEqual(record().draft);
      expect(view?.version).toBe(7);
      expect(view?.hasPrevious).toBe(true);
      // The page before is brought back, never read: the view says only that there is one.
      expect(JSON.stringify(view)).not.toContain('"BEFORE"');
      expect(view?.images.map((i) => [i.id, i.draft, i.published, i.previous])).toEqual([
        [PUBLISHED, false, true, false],
        [DRAFTED, true, false, false],
        [BEFORE, false, false, true],
        [UNPLACED, false, false, false],
      ]);
    }
  });
});

describe("who is given a picture of a conference's page", () => {
  it("gives everyone a picture the published page uses, as a public picture", () => {
    for (const [name, viewer] of [...others, ...chairs]) {
      expect(pageImageAccess(viewer, record(), PUBLISHED), name).toBe("public");
    }
  });

  it("gives a picture that no published page uses to a chair in person alone: the draft's, the previous page's, and one not placed yet", () => {
    for (const id of [DRAFTED, BEFORE, UNPLACED]) {
      for (const [name, viewer] of others)
        expect(pageImageAccess(viewer, record(), id), name).toBe("none");
      for (const [name, viewer] of chairs)
        expect(pageImageAccess(viewer, record(), id), name).toBe("private");
    }
  });

  it("gives nobody a picture that is not this conference's, and nobody outside a draft conference its published pictures", () => {
    for (const [name, viewer] of [...others, ...chairs]) {
      expect(pageImageAccess(viewer, record(), ELSEWHERE_PICTURE), name).toBe("none");
    }
    const draft = record("draft");
    expect(pageImageAccess({ kind: "public" }, draft, PUBLISHED)).toBe("none");
    expect(pageImageAccess(granted("reviewer"), draft, PUBLISHED)).toBe("none");
  });

  it("calls a picture public only where someone with no session is given it: on a conference that is still a draft, whoever may see it is given its page's pictures as their own answer, never as one to be kept for others", () => {
    const draft = record("draft");
    // Its chairs, in person; their agents for it; its test people, and a chair acting as one.
    for (const [name, viewer] of [...others, ...chairs]) {
      const sees = seesConference(viewer, draft.conference);
      expect(pageImageAccess(viewer, draft, PUBLISHED), name).toBe(sees ? "private" : "none");
    }
    expect(pageImageAccess(person([], { testOf: HERE }), draft, PUBLISHED)).toBe("private");
    expect(
      pageImageAccess(
        person([], { testOf: HERE, acting: { by: "the-chair", conferenceId: HERE } }),
        draft,
        PUBLISHED,
      ),
    ).toBe("private");
    expect(pageImageAccess(agent(granted("chair"), "M"), draft, PUBLISHED)).toBe("private");
    // A test person and an agent are given what the page shows, and nothing a chair alone is.
    for (const id of [DRAFTED, BEFORE, UNPLACED]) {
      expect(pageImageAccess(person([], { testOf: HERE }), draft, id)).toBe("none");
      expect(pageImageAccess(agent(granted("chair"), "M"), draft, id)).toBe("none");
    }
  });

  it("never answers anyone as public what it would refuse someone with no session, whoever asks, whatever the phase and whichever picture", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...others, ...chairs),
        fc.constantFrom("draft", "cfp_open", "reviewing", "published", "archived"),
        fc.constantFrom(PUBLISHED, DRAFTED, BEFORE, UNPLACED, ELSEWHERE_PICTURE),
        ([, viewer], phase, id) => {
          const rec = record(phase);
          const given = pageImageAccess(viewer, rec, id);
          const toNobody = pageImageAccess({ kind: "public" }, rec, id);
          // Public is one answer for everyone; and what everyone is given, nobody is refused.
          return (given === "public") === (toNobody === "public");
        },
      ),
    );
  });

  it("stops giving out a picture the moment the published page no longer uses it", () => {
    const rec = record();
    const without = { ...rec, published: page("PUBLISHED", DRAFTED) };
    expect(pageImageAccess({ kind: "public" }, without, PUBLISHED)).toBe("none");
    expect(pageImageAccess({ kind: "public" }, without, DRAFTED)).toBe("public");
    const unpublished = { ...rec, published: null };
    expect(pageImageAccess({ kind: "public" }, unpublished, PUBLISHED)).toBe("none");
  });

  it("counts the picture a page names for link previews as one the page uses", () => {
    const rec = record();
    const previewed = { ...rec, published: { ...page("PUBLISHED", PUBLISHED), preview: UNPLACED } };
    expect(pageImageAccess({ kind: "public" }, previewed, UNPLACED)).toBe("public");
  });
});

describe("who reads and changes a conference's look", () => {
  const look = (phase = "cfp_open"): LookRecord => ({
    conference: { id: HERE, phase },
    base: "plain",
    version: 3,
    look: { accent: { light: "#1d5e57", dark: "#c9e59a" }, fonts: "serif", logo: UNPLACED },
    logo: image(UNPLACED, "The conference's mark"),
  });

  it("is changed by its chairs, its admins and the site admins, in person, and by nobody else", () => {
    for (const [name, viewer] of chairs) expect(canEditLook(viewer, HERE), name).toBe(true);
    for (const [name, viewer] of others) expect(canEditLook(viewer, HERE), name).toBe(false);
  });

  it("is read by everyone who may see the conference: its choices, and of the logo what a page needs to show it", () => {
    for (const [name, viewer] of [...others, ...chairs]) {
      expect(projectLook(viewer, look()), name).toEqual({
        base: "plain",
        version: 3,
        look: { accent: { light: "#1d5e57", dark: "#c9e59a" }, fonts: "serif", logo: UNPLACED },
        logo: { id: UNPLACED, width: 40, height: 30, description: "The conference's mark" },
      });
    }
    expect(projectLook({ kind: "public" }, look("draft"))).toBeNull();
    expect(projectLook(granted("reviewer"), look("draft"))).toBeNull();
    expect(projectLook(granted("chair"), look("draft"))).not.toBeNull();
  });

  it("makes the logo a picture that everyone is given, whether or not the page uses it", () => {
    const rec = record();
    for (const [name, viewer] of others) {
      expect(pageImageAccess(viewer, rec, UNPLACED), name).toBe("none");
      expect(pageImageAccess(viewer, { ...rec, logo: UNPLACED }, UNPLACED), name).toBe("public");
    }
    expect(
      pageImageAccess({ kind: "public" }, { ...record("draft"), logo: UNPLACED }, UNPLACED),
    ).toBe("none");
  });
});
