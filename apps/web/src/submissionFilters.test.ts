import { describe, expect, it } from "vitest";
import {
  addressOf,
  filtersFromAddress,
  type ListFilters,
  listQuery,
  STARTING_FILTERS,
} from "./submissionFilters";

/*
 * The chairs' list keeps its filters in its address (the user tests of 2026-12-04, problem 9):
 * a filtered list can be reloaded, bookmarked and sent to a co-chair.
 */
const from = (search: string) => filtersFromAddress(new URLSearchParams(search));

describe("the filters of the chairs' list, in the page's address", () => {
  it("opens on the proposals under consideration, at a bare address", () => {
    expect(from("")).toEqual(STARTING_FILTERS);
    expect(addressOf(STARTING_FILTERS).toString()).toBe("");
    expect(listQuery(STARTING_FILTERS)).toBe("status=submitted");
  });

  it("writes what the chair chose and typed, and reads it back the same", () => {
    const cases: ListFilters[] = [
      { status: "", type: "", q: "" },
      { status: "accepted", type: "panel", q: "" },
      { status: "submitted", type: "", q: "ecrãs cansados" },
      { status: "", type: "exhibition_work", q: "bots & readers?" },
      { status: "withdrawn", type: "talk", q: "a=b" },
    ];
    for (const filters of cases) {
      const address = addressOf(filters);
      expect(
        filtersFromAddress(new URLSearchParams(address.toString())),
        address.toString(),
      ).toEqual(filters);
    }
    expect(addressOf({ status: "", type: "", q: "" }).toString()).toBe("status=all");
    expect(addressOf({ status: "accepted", type: "panel", q: " bots " }).toString()).toBe(
      "status=accepted&type=panel&q=bots",
    );
  });

  it("asks the server for every status where the address says all", () => {
    expect(listQuery(from("status=all&type=panel"))).toBe("type=panel");
    expect(listQuery(from("status=waitlisted&q=ecras"))).toBe("status=waitlisted&q=ecras");
  });

  it("takes an address from anywhere: what is no status, no key or too long is left out or cut", () => {
    expect(from("status=nonsense&type=Not%20A%20Key&q=%20%20")).toEqual(STARTING_FILTERS);
    expect(from("status=draft").status).toBe("submitted");
    expect(from("type=../../etc").type).toBe("");
    expect(from("type=__proto__").type).toBe("");
    expect(from(`q=${"x".repeat(500)}`).q).toHaveLength(200);
    // Only the three things are read: nothing else in an address reaches the server.
    expect(listQuery(from("status=accepted&cursor=abc&test=true&limit=9999"))).toBe(
      "status=accepted",
    );
  });
});
