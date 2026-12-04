import { describe, expect, it } from "vitest";
import { dressedAs } from "./dressing";

describe("dressedAs", () => {
  it("names ELO 2027's identity", () => {
    expect(dressedAs("elo2027")).toBe("elo2027");
  });

  it("also dresses the elo2027-open e2e/dev fixture (fixtures.ts's seedOpenCall clones elo2027 under this slug)", () => {
    expect(dressedAs("elo2027-open")).toBe("elo2027");
  });

  it("dresses a practice copy that is named after its source as its source (spec 07), and no other name that only resembles one", () => {
    expect(dressedAs("elo2027-practice")).toBe("elo2027");
    expect(dressedAs("elo2027-open-practice")).toBe("elo2027");
    expect(dressedAs("elo2026-practice")).toBeUndefined();
    expect(dressedAs("practice")).toBeUndefined();
    expect(dressedAs("-practice")).toBeUndefined();
    expect(dressedAs("elo2027-practice-2")).toBeUndefined();
    expect(dressedAs("elo2027practice")).toBeUndefined();
  });

  it("is undefined for conferences with no distinct identity, including unknown slugs", () => {
    expect(dressedAs("elo2026")).toBeUndefined();
    expect(dressedAs("nope")).toBeUndefined();
  });

  it("is undefined for slugs that collide with Object.prototype property names", () => {
    expect(dressedAs("constructor")).toBeUndefined();
    expect(dressedAs("toString")).toBeUndefined();
    expect(dressedAs("hasOwnProperty")).toBeUndefined();
  });
});
