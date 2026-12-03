import { type Contribution, type Submission, SubmissionStatus } from "@elochair/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ACTION_TIMING, canActOnSubmission, canEditEntry, type SubmissionAction } from "./actions";
import type { AgentViewer, PersonViewer, Viewer } from "./viewer";

const person = (personId: string, grants: PersonViewer["grants"] = []): PersonViewer => ({
  kind: "person",
  personId,
  siteAdmin: false,
  grants,
});
const c = (personId: string, role: Contribution["role"], status: Contribution["status"]) => ({
  personId,
  role,
  status,
});
// The owner moderates; the lead is a confirmed co-author: edit rights follow ownership, not role.
const contributions = [
  c("owner", "moderator", "confirmed"),
  c("lead", "lead", "confirmed"),
  c("inv", "coauthor", "invited"),
  c("gone", "presenter", "declined"),
];
const ACTIONS: SubmissionAction[] = [
  "edit",
  "manage_contributors",
  "edit_entry",
  "submit",
  "unsubmit",
  "withdraw",
  "delete_draft",
  "answer_invitation",
  "leave",
];
const allowed = (
  viewer: Parameters<typeof canActOnSubmission>[0],
  status: Submission["status"] = "draft",
) =>
  ACTIONS.filter((a) =>
    canActOnSubmission(
      viewer,
      { submission: { status, ownerPersonId: "owner" }, contributions },
      a,
    ),
  );

describe("canActOnSubmission", () => {
  it("the owner manages a draft, whatever their program role", () => {
    expect(allowed(person("owner"))).toEqual([
      "edit",
      "manage_contributors",
      "edit_entry",
      "submit",
      "delete_draft",
    ]);
  });

  it("the owner of submitted work can edit, return it to draft, or withdraw it", () => {
    expect(allowed(person("owner"), "submitted")).toEqual([
      "edit",
      "manage_contributors",
      "edit_entry",
      "unsubmit",
      "withdraw",
    ]);
  });

  it("the lead (not owner) can correct their own entry and leave; an invitee can only answer; a declined person nothing", () => {
    expect(allowed(person("lead"))).toEqual(["edit_entry", "leave"]);
    expect(allowed(person("lead"), "submitted")).toEqual(["edit_entry", "leave"]);
    expect(allowed(person("inv"))).toEqual(["answer_invitation"]);
    expect(allowed(person("gone"))).toEqual([]);
  });

  it("declining and leaving stay possible after submission and even after decisions", () => {
    expect(allowed(person("inv"), "accepted")).toEqual(["answer_invitation"]);
    expect(allowed(person("lead"), "rejected")).toEqual(["leave"]);
  });

  it("withdrawn work is closed to its owner, but invitees can still decline and co-authors leave", () => {
    expect(allowed(person("owner"), "withdrawn")).toEqual([]);
    expect(allowed(person("lead"), "withdrawn")).toEqual(["leave"]);
    expect(allowed(person("inv"), "withdrawn")).toEqual(["answer_invitation"]);
    expect(allowed(person("gone"), "withdrawn")).toEqual([]);
  });

  it("chairs, strangers and agents (even the owner's) cannot change someone's submission", () => {
    const chair = person("chair", [{ conferenceId: "k", role: "chair", scope: [] }]);
    const agent: AgentViewer = {
      kind: "agent",
      tokenId: "t",
      tier: "C",
      conferenceId: "k",
      owner: person("owner"),
    };
    expect(allowed(chair)).toEqual([]);
    expect(allowed(person("stranger"))).toEqual([]);
    expect(allowed(agent)).toEqual([]);
    expect(allowed({ kind: "public" })).toEqual([]);
  });
});

/**
 * Who may save what a proposal holds about one of its people (spec 05, §1.4): the owner for
 * anyone who is on it, someone who was invited and has confirmed for themself, and nobody
 * else. Over anyone at all and any proposal, so that the rule is said once, here, and held to.
 */
describe("canEditEntry", () => {
  const STATUSES = SubmissionStatus.options;
  type Row = { personId: string; status: Contribution["status"] };
  type Someone = "owner" | "stranger" | number;
  const someone: fc.Arbitrary<Someone> = fc.oneof(
    fc.constant<Someone>("owner"),
    fc.constant<Someone>("stranger"),
    fc.nat(3),
  );
  const world = fc.record({
    // A draft and a submitted proposal are the two that can be changed: half of the cases.
    status: fc.oneof(
      fc.constantFrom<Submission["status"]>("draft", "submitted"),
      fc.constantFrom(...STATUSES),
    ),
    /** The owner is always there, and confirmed; four more people, in any standing. */
    others: fc.array(fc.constantFrom<Contribution["status"]>("confirmed", "invited", "declined"), {
      minLength: 0,
      maxLength: 4,
    }),
    /** Who asks: the owner, one of the others by number, or somebody who is not on it. */
    asks: someone,
    /**
     * Whose entry: the asker's own (as often as anyone else's, since that is where the rule
     * turns), the owner's, one of the others', or nobody's on the proposal.
     */
    whose: fc.oneof(fc.constant<"own">("own"), someone),
    as: fc.constantFrom<"person" | "M" | "C" | "public">(
      "person",
      "person",
      "person",
      "M",
      "C",
      "public",
    ),
    chairs: fc.boolean(),
    siteAdmin: fc.boolean(),
  });
  const idOf = (who: Someone) =>
    who === "owner" ? "owner" : who === "stranger" ? "stranger" : `other${who}`;

  it("the owner saves the entry of anyone on the proposal, someone confirmed their own, and nobody else any: while it is a draft or submitted, in person", () => {
    fc.assert(
      fc.property(world, (w) => {
        const rows: Row[] = [
          { personId: "owner", status: "confirmed" },
          ...w.others.map((status, i) => ({ personId: `other${i}`, status })),
        ];
        const ctx = {
          submission: { status: w.status, ownerPersonId: "owner" },
          contributions: rows,
        };
        const asker = person(
          idOf(w.asks),
          w.chairs ? [{ conferenceId: "k", role: "chair", scope: [] }] : [],
        );
        asker.siteAdmin = w.siteAdmin;
        const viewer: Viewer =
          w.as === "public"
            ? { kind: "public" }
            : w.as === "person"
              ? asker
              : { kind: "agent", tokenId: "t", tier: w.as, conferenceId: "k", owner: asker };
        const target = idOf(w.whose === "own" ? w.asks : w.whose);
        const theirs = rows.find((r) => r.personId === target);
        const mine = rows.find((r) => r.personId === asker.personId);
        const open = w.status === "draft" || w.status === "submitted";
        const expected =
          w.as === "person" &&
          open &&
          // There is such a person on the proposal: invited or confirmed, never declined.
          theirs !== undefined &&
          theirs.status !== "declined" &&
          // The owner, for anyone; or the person themself, once they have confirmed.
          (asker.personId === "owner" ||
            (asker.personId === target && mine?.status === "confirmed"));
        expect(canEditEntry(viewer, ctx, target)).toBe(expected);
        // Whoever may save any entry at all may act under "edit_entry", and nobody else: the
        // route asks that first, then whose entry it is.
        if (expected) expect(canActOnSubmission(viewer, ctx, "edit_entry")).toBe(true);
        // A chair's role, and a site admin's flag, change nothing: an entry is not theirs.
        const plain = { ...asker, grants: [], siteAdmin: false };
        if (w.as === "person") expect(canEditEntry(plain, ctx, target)).toBe(expected);
      }),
      { numRuns: 5000 },
    );
  });

  it("is held to the call's window, like every other change to a proposal", () => {
    expect(ACTION_TIMING.edit_entry).toBe("open_call");
  });

  it("in so many words: the owner and each of the others", () => {
    const ctx = (status: Submission["status"]) => ({
      submission: { status, ownerPersonId: "owner" },
      contributions,
    });
    const may = (who: string, target: string, status: Submission["status"] = "draft") =>
      canEditEntry(person(who), ctx(status), target);
    // The owner: their own, a confirmed co-author's, an invited person's; not one who declined.
    expect(["owner", "lead", "inv", "gone"].map((x) => may("owner", x))).toEqual([
      true,
      true,
      true,
      false,
    ]);
    // A confirmed co-author: their own, and nobody else's, the owner's least of all.
    expect(["owner", "lead", "inv", "gone"].map((x) => may("lead", x))).toEqual([
      false,
      true,
      false,
      false,
    ]);
    // Someone who is only invited has agreed to nothing, and saves nothing: not their own.
    expect(["owner", "lead", "inv", "gone"].map((x) => may("inv", x))).toEqual([
      false,
      false,
      false,
      false,
    ]);
    // Someone who declined, a stranger, a chair of the conference: nobody's.
    for (const who of ["gone", "stranger"]) {
      expect(["owner", "lead", "inv", "gone"].some((x) => may(who, x))).toBe(false);
    }
    const chair = person("chair", [{ conferenceId: "k", role: "chair", scope: [] }]);
    expect(
      ["owner", "lead", "inv", "gone"].some((x) => canEditEntry(chair, ctx("submitted"), x)),
    ).toBe(false);
    // Once a decision was sent, or the proposal withdrawn: nobody's, the owner's own neither.
    for (const status of [
      "accepted",
      "waitlisted",
      "rejected",
      "withdrawn",
      "published",
    ] as const) {
      expect(may("owner", "owner", status)).toBe(false);
      expect(may("lead", "lead", status)).toBe(false);
    }
    expect(may("owner", "lead", "submitted")).toBe(true);
    expect(may("lead", "lead", "submitted")).toBe(true);
  });
});
