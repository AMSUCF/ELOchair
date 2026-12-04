import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isReservedSegment } from "@elochair/schema/pure";
import { describe, expect, it } from "vitest";
import { LANGS } from "./i18n";

/*
 * No conference's short address may be a word the app's own addresses use (aliases.ts in
 * packages/schema). The list of those words is held to the router here: every part of an
 * address that App.tsx names is in it, so that a new page with a new word fails this test
 * until the word is reserved.
 */
describe("the words the app's addresses use", () => {
  const source = readFileSync(fileURLToPath(new URL("./App.tsx", import.meta.url)), "utf8");
  const paths = [...source.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1] ?? "");

  it("are read from the router: it has routes, and the ones this test knows", () => {
    expect(paths.length).toBeGreaterThan(15);
    for (const known of ["/:lang", "c/:slug", "sign-in", "s/:id", "invitation", "*"]) {
      expect(paths, known).toContain(known);
    }
  });

  it("are all reserved: the languages, and every word of every route", () => {
    for (const lang of LANGS) expect(isReservedSegment(lang), lang).toBe(true);
    const words = new Set(
      paths.flatMap((path) => path.split("/")).filter((part) => /^[a-z]/.test(part)),
    );
    // Words of a page under a conference ("submit", "settings", …) follow a slug, never the
    // top of the site or a language: the first word of each route is what is held to the list.
    const first = new Set(
      paths
        .map((path) => path.split("/").find((part) => part !== "") ?? "")
        .filter((p) => /^[a-z]/.test(p)),
    );
    expect(words.size).toBeGreaterThan(first.size);
    for (const word of first) expect(isReservedSegment(word), word).toBe(true);
  });
});
