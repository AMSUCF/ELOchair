import type { ConferenceConfig, Person, Submission } from "@elochair/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { SubmissionContext } from "./access";
import {
  ADDRESS_ANSWERS,
  type AddressFacts,
  mayCheckAddress,
  projectAddressCheck,
} from "./addressCheck";
import { findLeaks } from "./testing";
import type { AgentViewer, PersonViewer, Viewer } from "./viewer";

/*
 * The address check of "Add a person" (spec 05, §1.3): who may ask whether an account uses an
 * address, and that the answer is one word and nothing of the person.
 */

const K = "conference-k";
const person = (personId: string, more: Partial<PersonViewer> = {}): PersonViewer => ({
  kind: "person",
  personId,
  siteAdmin: false,
  grants: [],
  ...more,
});
const owner = person("owner");
const confirmed = person("co-author");
const invited = person("invitee");
const stranger = person("stranger");
const reviewer = person("rev", { grants: [{ conferenceId: K, role: "reviewer", scope: ["p"] }] });
const chair = person("chair", { grants: [{ conferenceId: K, role: "chair", scope: [] }] });
const admin = person("admin", { grants: [{ conferenceId: K, role: "admin", scope: [] }] });
const site = person("site", { siteAdmin: true });
const track = person("track", { grants: [{ conferenceId: K, role: "track_chair", scope: [] }] });
const testAuthor = person("test-author", { testOf: K });
const agent = (tier: "M" | "C", of: PersonViewer): AgentViewer => ({
  kind: "agent",
  tokenId: "token",
  tier,
  conferenceId: K,
  owner: of,
});
/** Every kind of asker but the owner. A chair's agent, and the owner's own, among them. */
const OTHERS: [string, Viewer][] = [
  ["a confirmed co-author", confirmed],
  ["an invited person", invited],
  ["a stranger", stranger],
  ["a reviewer of the proposal", reviewer],
  ["a chair", chair],
  ["an admin", admin],
  ["a site admin", site],
  ["a track chair", track],
  ["a test person of the conference", testAuthor],
  ["the public", { kind: "public" }],
  ["a chair's agent, tier M", agent("M", chair)],
  ["a chair's agent, tier C", agent("C", chair)],
  // An owner who also chairs: their agents are still not them.
  ["the owner's own agent, tier M", agent("M", { ...owner, grants: chair.grants })],
  ["the owner's own agent, tier C", agent("C", { ...owner, grants: chair.grants })],
];

const STATUSES: Submission["status"][] = [
  "draft",
  "submitted",
  "withdrawn",
  "accepted",
  "waitlisted",
  "rejected",
  "confirmed",
  "published",
];

const proposal = (
  status: Submission["status"],
  more: { test?: boolean; ownerPersonId?: string } = {},
): SubmissionContext => {
  const ownerPersonId = more.ownerPersonId ?? "owner";
  return {
    config: {
      reviewPools: [{ key: "p", blindMode: "double" }],
      submissionTypes: [{ key: "talk", reviewPool: "p", fields: [] }],
    } as unknown as ConferenceConfig,
    phase: "reviewing",
    submission: {
      id: "s",
      conferenceId: K,
      ownerPersonId,
      status,
      submittedAt: status === "draft" ? null : "2027-01-01T00:00:00Z",
      typeKey: "talk",
      trackKey: null,
      ...(more.test ? { test: true } : {}),
    } as unknown as Submission,
    contributions: [
      {
        submissionId: "s",
        personId: ownerPersonId,
        role: "lead",
        position: 0,
        status: "confirmed",
      },
      {
        submissionId: "s",
        personId: "co-author",
        role: "coauthor",
        position: 1,
        status: "confirmed",
      },
      { submissionId: "s", personId: "invitee", role: "coauthor", position: 2, status: "invited" },
    ] as SubmissionContext["contributions"],
    assignments: [{ submissionId: "s", reviewerId: "rev", poolKey: "p" }] as never,
    conflicts: [],
  };
};

/** Everything a person's row holds, each value a marker of its own. */
const MARKERS = {
  id: "4a3c2b1d-0000-4000-8000-00000000beef",
  email: "MARKER-ADDRESS@example.org",
  displayName: "MARKER-NAME",
  affiliation: "MARKER-AFFILIATION",
  country: "ZZ",
  orcid: "0000-0002-1825-0097",
  pronouns: "MARKER-PRONOUNS",
  bio: "MARKER-BIO",
  language: "qq",
};
const somebody = (named: boolean): Person => ({
  id: MARKERS.id,
  email: MARKERS.email,
  displayName: named ? MARKERS.displayName : null,
  orcid: MARKERS.orcid,
  affiliation: MARKERS.affiliation,
  country: MARKERS.country,
  languages: [MARKERS.language],
  bios: { [MARKERS.language]: MARKERS.bio },
  pronouns: MARKERS.pronouns,
});
const facts = (more: Partial<AddressFacts> = {}): AddressFacts => ({
  person: null,
  signedIn: false,
  testPersonHere: false,
  ...more,
});
const ADDRESS = "someone@example.org";

describe("who may ask whether an account uses an address", () => {
  it("is the proposal's owner, while people can be added to it", () => {
    expect(mayCheckAddress(owner, proposal("draft"))).toBe(true);
    expect(mayCheckAddress(owner, proposal("submitted"))).toBe(true);
    for (const status of STATUSES.filter((s) => s !== "draft" && s !== "submitted")) {
      expect(mayCheckAddress(owner, proposal(status)), status).toBe(false);
    }
  });

  it("is nobody else, whatever the proposal's status", () => {
    for (const [who, viewer] of OTHERS) {
      for (const status of STATUSES) {
        expect(mayCheckAddress(viewer, proposal(status)), `${who}, ${status}`).toBe(false);
        expect(
          projectAddressCheck(
            viewer,
            proposal(status),
            ADDRESS,
            facts({ person: somebody(true), signedIn: true }),
          ),
          `${who}, ${status}`,
        ).toBeNull();
      }
    }
  });

  it("someone with no proposal to add to is told nothing: an owner whose proposal is closed", () => {
    for (const status of ["withdrawn", "accepted", "rejected"] as const) {
      expect(
        projectAddressCheck(owner, proposal(status), ADDRESS, facts({ person: somebody(true) })),
      ).toBeNull();
    }
  });

  it("a test proposal's owner is its test author, and no real person", () => {
    const test = proposal("draft", { test: true, ownerPersonId: "test-author" });
    expect(mayCheckAddress(testAuthor, test)).toBe(true);
    // A real person is none of a test proposal's people, whatever a row says.
    expect(mayCheckAddress(person("test-author"), test)).toBe(false);
    expect(mayCheckAddress(chair, test)).toBe(false);
    // And a test person owns no real proposal.
    expect(mayCheckAddress(testAuthor, proposal("draft", { ownerPersonId: "test-author" }))).toBe(
      false,
    );
  });
});

describe("what the owner is told", () => {
  const ask = (found: Partial<AddressFacts>, email = ADDRESS) =>
    projectAddressCheck(owner, proposal("draft"), email, facts(found));

  it("an account: someone has signed in with the address, or its person has a name", () => {
    expect(ask({ person: somebody(false), signedIn: true })?.answer).toBe("account");
    expect(ask({ person: somebody(true), signedIn: false })?.answer).toBe("account");
    expect(ask({ person: somebody(true), signedIn: true })?.answer).toBe("account");
  });

  it("no account: nobody holds the address, or only a row an invitation made", () => {
    expect(ask({ person: null })?.answer).toBe("no_account");
    // Inviting an address makes its row, with nothing on it: nobody's account yet.
    expect(ask({ person: somebody(false), signedIn: false })?.answer).toBe("no_account");
    expect(ask({ person: { ...somebody(false), displayName: "   " } })?.answer).toBe("no_account");
    // A sign-in without a person cannot be: it says nothing by itself.
    expect(ask({ person: null, signedIn: true })?.answer).toBe("no_account");
  });

  it("a test person's address cannot be invited, as the invitation itself would say", () => {
    for (const email of ["k.author1@testpeople.invalid", " K.Author1@TestPeople.Invalid "]) {
      // The same for the whole domain, whether or not the address is anyone's.
      expect(ask({ person: null }, email)?.answer).toBe("cannot_be_invited");
      expect(ask({ person: somebody(true), signedIn: true }, email)?.answer).toBe(
        "cannot_be_invited",
      );
      expect(ask({ testPersonHere: true }, email)?.answer).toBe("cannot_be_invited");
    }
  });

  it("is one word out of the list, and names the view", () => {
    const told = ask({ person: somebody(true), signedIn: true });
    expect(told).toEqual({ view: "address_check", answer: "account" });
    expect(ADDRESS_ANSWERS).toContain(told?.answer);
  });
});

describe("a test proposal's check", () => {
  const test = proposal("draft", { test: true, ownerPersonId: "test-author" });
  const ask = (found: Partial<AddressFacts>, email = ADDRESS) =>
    projectAddressCheck(testAuthor, test, email, facts(found));

  it("says whether the address is a test person of its conference", () => {
    expect(ask({ testPersonHere: true }, "k.author2@testpeople.invalid")?.answer).toBe(
      "test_person",
    );
    expect(ask({ testPersonHere: false }, "other.author1@testpeople.invalid")?.answer).toBe(
      "test_people_only",
    );
  });

  it("says nothing of real accounts, whatever it is handed", () => {
    // The same answer for an address with an account and for one without.
    const without = ask({ person: null });
    expect(without?.answer).toBe("test_people_only");
    expect(ask({ person: somebody(true), signedIn: true })).toEqual(without);
    expect(ask({ person: somebody(false), signedIn: true })).toEqual(without);
  });
});

/*
 * Blindness: over every kind of asker, every status and whatever was found for the address, the
 * answer holds nothing of the person (no name, affiliation, address, id, bio, country, ORCID or
 * pronouns), and nobody but the owner of a proposal that still takes people gets an answer.
 */
describe("the address check gives out nothing of the person", () => {
  const viewers: [string, Viewer][] = [["the owner", owner], ...OTHERS];
  const forbidden = Object.values(MARKERS);

  it("for every asker, status and finding", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...viewers),
        fc.constantFrom(...STATUSES),
        fc.boolean(),
        fc.option(fc.boolean(), { nil: null }),
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom(ADDRESS, MARKERS.email, "k.author1@testpeople.invalid"),
        ([who, viewer], status, test, named, signedIn, testPersonHere, email) => {
          const ctx = proposal(status, { test });
          const found = facts({
            person: named === null ? null : somebody(named),
            signedIn,
            testPersonHere,
          });
          const told = projectAddressCheck(viewer, ctx, email, found);
          // What comes back never holds anything of the person, not even the address asked.
          expect(findLeaks(told, [...forbidden, email]), who).toEqual([]);
          if (told === null) return;
          // An answer is two keys and one word.
          expect(Object.keys(told).sort()).toEqual(["answer", "view"]);
          expect(ADDRESS_ANSWERS).toContain(told.answer);
          // Only the owner of a real proposal that takes people is here: a test proposal is
          // its test people's, and this owner is a real person.
          expect(who).toBe("the owner");
          expect(test).toBe(false);
          expect(["draft", "submitted"]).toContain(status);
          expect(mayCheckAddress(viewer, ctx)).toBe(true);
        },
      ),
      { numRuns: 2000 },
    );
  });

  it("for a test proposal's own test author, the same holds", () => {
    fc.assert(
      fc.property(
        fc.constantFrom<Submission["status"]>("draft", "submitted"),
        fc.option(fc.boolean(), { nil: null }),
        fc.boolean(),
        fc.boolean(),
        (status, named, signedIn, testPersonHere) => {
          const ctx = proposal(status, { test: true, ownerPersonId: "test-author" });
          const found = facts({
            person: named === null ? null : somebody(named),
            signedIn,
            testPersonHere,
          });
          const told = projectAddressCheck(testAuthor, ctx, MARKERS.email, found);
          expect(findLeaks(told, forbidden)).toEqual([]);
          // Whether a real account uses the address changes nothing of the answer.
          expect(told?.answer).toBe(testPersonHere ? "test_person" : "test_people_only");
        },
      ),
    );
  });
});
