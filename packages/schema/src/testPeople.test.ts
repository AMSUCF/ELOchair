import { describe, expect, it } from "vitest";
import {
  isTestAddress,
  parseTestKey,
  testAddress,
  testAuthorKey,
  testReviewerKey,
} from "./testPeople";

describe("test people's keys (spec 04)", () => {
  it("a test author's and a test reviewer's key read back as what they were made from", () => {
    expect(parseTestKey(testAuthorKey(2))).toEqual({ kind: "author", n: 2 });
    expect(parseTestKey(testReviewerKey(1, "scientific"))).toEqual({
      kind: "reviewer",
      n: 1,
      pool: "scientific",
    });
    // A committee's key may hold digits and underscores, as every key of a configuration may.
    expect(parseTestKey(testReviewerKey(12, "pool_2"))).toEqual({
      kind: "reviewer",
      n: 12,
      pool: "pool_2",
    });
  });

  it("anything else is nobody's key: nothing is a reviewer by a key that only looks like one", () => {
    for (const key of [
      null,
      undefined,
      "",
      "author",
      "author0",
      "author1.scientific",
      "reviewer1",
      "reviewer1.",
      "reviewer0.scientific",
      "reviewer1.Scientific",
      "reviewer1.scientific.extra",
      "reviewer1.scientific ",
      "chair1",
    ]) {
      expect(parseTestKey(key), String(key)).toBeNull();
    }
  });

  it("a test reviewer's address is a test address of its conference", () => {
    const address = testAddress("elo2027", testReviewerKey(1, "scientific"));
    expect(address).toBe("elo2027.reviewer1.scientific@testpeople.invalid");
    expect(isTestAddress(address)).toBe(true);
  });
});
