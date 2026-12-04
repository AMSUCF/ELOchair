import { ALIAS, isReservedSegment } from "@elochair/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./db/client";
import { conferences } from "./db/schema";
import { fixtureCall } from "./fixtures";
import {
  AliasTaken,
  conferenceAddresses,
  createConferenceIfMissing,
  getConference,
  grantRole,
  saveConference,
} from "./repo";
import { configToken } from "./services/settings";
import { call, makeTestApp, personId, signIn, type TestApp } from "./testkit";

/*
 * A conference's short address (item 13 of the follow-up to the user tests of 2026-12-04):
 * "/mm31" is answered by the server with a redirect to the conference's page in the visitor's
 * language. On made-up conferences.
 */
let t: TestApp;
const made = (slug: string, aliases: string[], more: Record<string, unknown> = {}) => ({
  ...fixtureCall,
  slug,
  aliases,
  ...more,
});
const ask = (path: string, acceptLanguage?: string) =>
  t.public.request(path, {
    headers: acceptLanguage === undefined ? {} : { "accept-language": acceptLanguage },
    redirect: "manual",
  });

beforeAll(async () => {
  t = await makeTestApp();
  await saveConference(t.db, made("made-up-meeting-2031", ["mm31", "meeting31"]), "cfp_open");
  await saveConference(
    t.db,
    made("reunion-inventada", ["ri31"], { defaultLanguage: "es" }),
    "reviewing",
  );
  await saveConference(t.db, made("not-yet", ["soon"]), "draft");
});
afterAll(() => t?.close());

describe("a short address", () => {
  it("leads to the conference's page in the visitor's language: English, Spanish, Portuguese", async () => {
    for (const [asked, lang] of [
      ["en-US,en;q=0.9", "en"],
      ["es-CO,es;q=0.9,en;q=0.8", "es"],
      ["pt-BR,pt;q=0.9,en;q=0.5", "pt"],
    ] as const) {
      const res = await ask("/mm31", asked);
      expect(res.status, asked).toBe(302);
      expect(res.headers.get("location")).toBe(`/${lang}/c/made-up-meeting-2031`);
      // The answer is this visitor's: nothing on the way keeps it for another.
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("vary")).toContain("Accept-Language");
    }
    // Each of a conference's short addresses, with or without a slash after it.
    expect((await ask("/meeting31/", "es")).headers.get("location")).toBe(
      "/es/c/made-up-meeting-2031",
    );
    expect((await ask("/mm31/", "pt")).headers.get("location")).toBe("/pt/c/made-up-meeting-2031");
  });

  it("falls back to the conference's main language, and then to English", async () => {
    // A browser that asks for none of the site's languages, and one that says nothing.
    expect((await ask("/ri31", "fr-FR,de;q=0.8")).headers.get("location")).toBe(
      "/es/c/reunion-inventada",
    );
    expect((await ask("/ri31")).headers.get("location")).toBe("/es/c/reunion-inventada");
    expect((await ask("/mm31", "fr")).headers.get("location")).toBe("/en/c/made-up-meeting-2031");
    expect((await ask("/mm31")).headers.get("location")).toBe("/en/c/made-up-meeting-2031");
  });

  it("keeps what was asked after the question mark", async () => {
    expect((await ask("/mm31?from=poster&x=1", "es")).headers.get("location")).toBe(
      "/es/c/made-up-meeting-2031?from=poster&x=1",
    );
  });

  it("is not found where no conference has it, where it is a draft's, and under any other address", async () => {
    // Without the built app (as here) what falls through is a plain 404; with it, the app
    // itself, which says that there is no such page.
    for (const path of ["/nobody-has-this", "/nothing", "/soon", "/MM31", "/mm31/extra", "/c"]) {
      const res = await ask(path, "en");
      expect(res.status, path).toBe(404);
      expect(res.headers.get("location"), path).toBeNull();
    }
    // The conference's own slug is no short address: its page has its long one.
    expect((await ask("/made-up-meeting-2031")).status).toBe(404);
    // Only the public listener answers: the internal one serves no pages.
    expect((await t.internal.request("/mm31", { redirect: "manual" })).status).toBe(404);
  });
});

describe("what the server's own routes claim at the top of the site", () => {
  it("is reserved: no conference can take a first word the server answers itself", () => {
    const firsts = new Set(
      t.public.routes
        .map((route) => route.path.split("/")[1] ?? "")
        .filter((part) => ALIAS.test(part)),
    );
    // (Without the built app, as here, the server has no "/assets": that word is in the list
    // all the same, and the schema's own test says so.)
    expect([...firsts].sort()).toEqual(expect.arrayContaining(["api", "healthz"]));
    for (const word of firsts) expect(isReservedSegment(word), word).toBe(true);
    // And the two routes of the short addresses themselves are there.
    expect(t.public.routes.map((route) => route.path)).toEqual(
      expect.arrayContaining(["/:alias", "/:alias/"]),
    );
  });
});

describe("storing a configuration", () => {
  it("refuses a short address another conference has, or that is a conference's slug", async () => {
    await expect(saveConference(t.db, made("third", ["mm31"]), "draft")).rejects.toThrow(
      AliasTaken,
    );
    await expect(saveConference(t.db, made("third", ["third_one"]))).resolves.toBeTruthy();
    await expect(saveConference(t.db, made("fourth", ["third"]), "draft")).rejects.toThrow(
      /"third" \(alias_is_slug\)/,
    );
    await expect(createConferenceIfMissing(t.db, made("fifth", ["ri31"]), "draft")).rejects.toThrow(
      AliasTaken,
    );
    expect(await getConference(t.db, "fourth")).toBeNull();
    expect(await getConference(t.db, "fifth")).toBeNull();
    // A conference keeps its own, and may add to them.
    const again = await saveConference(
      t.db,
      made("made-up-meeting-2031", ["mm31", "meeting31", "m31"]),
    );
    expect(again.config.aliases).toEqual(["mm31", "meeting31", "m31"]);
    expect((await ask("/m31", "en")).headers.get("location")).toBe("/en/c/made-up-meeting-2031");
  });

  it("refuses the same in a chair's save, at the value, and saves nothing", async () => {
    const chair = await signIn(t, "alias-chair@example.org");
    const k = await getConference(t.db, "reunion-inventada");
    if (!k) throw new Error("no conference");
    await grantRole(t.db, {
      conferenceId: k.id,
      personId: await personId(t, "alias-chair@example.org"),
      role: "chair",
    });
    const save = (aliases: string[]) =>
      call(t.public, "PUT", "/api/conferences/reunion-inventada/config", {
        cookie: chair,
        ifMatch: configToken(k.config),
        body: { ...k.config, aliases },
      });
    const taken = await save(["ri31", "mm31"]);
    expect(taken.status).toBe(409);
    expect(taken.json).toMatchObject({
      error: "alias_taken",
      issues: [{ path: "aliases.1", code: "alias_taken" }],
    });
    const slug = await save(["ri31", "third"]);
    expect(slug.status).toBe(409);
    expect(slug.json.issues).toEqual([
      expect.objectContaining({ path: "aliases.1", code: "alias_is_slug" }),
    ]);
    // A reserved word is refused by the configuration itself, before anything is compared.
    expect((await save(["api"])).status).toBe(400);
    expect((await getConference(t.db, "reunion-inventada"))?.config.aliases).toEqual(["ri31"]);
    // One that is free is saved, and leads to the conference at once.
    const free = await save(["ri31", "reunion31"]);
    expect(free.status, JSON.stringify(free.json)).toBe(200);
    expect((await ask("/reunion31", "pt")).headers.get("location")).toBe("/pt/c/reunion-inventada");
  });
});

describe("an address two conferences hold all the same", () => {
  it("leads nowhere: the server does not choose between them", async () => {
    // Data such as only a version from before the check could leave: written past it here.
    await saveConference(t.db, made("twin-one", ["twin"]), "cfp_open");
    await saveConference(t.db, made("twin-two", []), "cfp_open");
    const two = await getConference(t.db, "twin-two");
    if (!two) throw new Error("no conference");
    expect((await ask("/twin", "en")).headers.get("location")).toBe("/en/c/twin-one");
    await t.db
      .update(conferences)
      .set({ config: { ...two.config, aliases: ["twin"] } })
      .where(eq(conferences.slug, "twin-two"));
    expect(
      (await conferenceAddresses(t.db)).filter((k) => k.aliases?.includes("twin")),
    ).toHaveLength(2);
    const res = await ask("/twin", "en");
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
  });

  it("is refused for a new conference whose slug is another's short address", async () => {
    await expect(saveConference(t.db, made("mm31", []), "draft")).rejects.toThrow(
      /"mm31" \(slug_is_alias\)/,
    );
    await expect(createConferenceIfMissing(t.db, made("ri31", []), "draft")).rejects.toThrow(
      AliasTaken,
    );
    expect(await getConference(t.db, "mm31")).toBeNull();
  });
});

/*
 * Two conferences claiming one address at the same moment (review of pull request 68,
 * RC-github---amsucf-elochair-68-003). The in-memory database runs one transaction at a time;
 * against a real Postgres two saves really do overlap:
 *
 *   docker run --rm -d -e POSTGRES_PASSWORD=aliases -p 127.0.0.1:55492:5432 postgres:16
 *   TEST_DATABASE_URL=postgres://postgres:aliases@127.0.0.1:55492/postgres \
 *     bunx vitest run apps/server/src/aliases.test.ts
 */
describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "on Postgres, two conferences claiming one address at once",
  () => {
    let pg: TestApp;
    const stamp = Date.now().toString(36);
    beforeAll(async () => {
      pg = await makeTestApp({}, { databaseUrl: process.env.TEST_DATABASE_URL });
    });
    afterAll(() => pg?.close());
    /** A save in a transaction of its own that stays open a moment, as a real one does. */
    const claim = (slug: string, aliases: string[]) =>
      pg.db.transaction(async (txRaw) => {
        const saved = await saveConference(txRaw as unknown as Db, made(slug, aliases), "draft");
        await new Promise((done) => setTimeout(done, 150));
        return saved.slug;
      });

    it("exactly one is stored, and the other is refused as taken", async () => {
      for (let round = 0; round < 4; round++) {
        const alias = `race${stamp}${round}`;
        const results = await Promise.allSettled([
          claim(`race-a-${stamp}-${round}`, [alias]),
          claim(`race-b-${stamp}-${round}`, [alias]),
        ]);
        expect(results.map((r) => r.status).sort(), alias).toEqual(["fulfilled", "rejected"]);
        const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
        expect(refused.reason).toBeInstanceOf(AliasTaken);
        expect(String(refused.reason.message)).toContain(`"${alias}" (alias_taken)`);
        expect(
          (await conferenceAddresses(pg.db)).filter((k) => k.aliases?.includes(alias)),
        ).toHaveLength(1);
      }
    });

    it("the same for a new conference whose slug another takes as its short address", async () => {
      const name = `raceslug${stamp}`;
      const results = await Promise.allSettled([claim(name, []), claim(`race-c-${stamp}`, [name])]);
      expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      const held = (await conferenceAddresses(pg.db)).filter(
        (k) => k.slug === name || k.aliases?.includes(name),
      );
      expect(held).toHaveLength(1);
    });
  },
);
