import { and, desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditLog, people } from "./db/schema";
import { seedTestCall } from "./fixtures";
import { createApiToken, grantRole } from "./repo";
import { call, makeTestApp, personId, signIn, type TestApp } from "./testkit";

/*
 * The start form writes a new author's name, and nothing else of their profile (review of
 * pull request 68, RC-github---amsucf-elochair-68-007). It sent the whole profile back as the
 * page had been shown it when it loaded, and so put back whatever was saved since in another
 * tab: an affiliation saved there came out empty again.
 */
let t: TestApp;
const NOW = new Date("2027-02-01T12:00:00Z");
const me = async (cookie: string) => (await call(t.public, "GET", "/api/me", { cookie })).json;
const whole = (cookie: string, more: Record<string, unknown>) =>
  call(t.public, "PUT", "/api/me/profile", {
    cookie,
    body: {
      displayName: "Named Elsewhere",
      affiliation: null,
      country: null,
      languages: [],
      pronouns: null,
      orcid: null,
      bios: {},
      ...more,
    },
  });
const nameOnly = (cookie: string | undefined, body: unknown, siteLanguage?: string) =>
  call(t.public, "PUT", "/api/me/profile/name", { cookie, body, siteLanguage });

beforeAll(async () => {
  t = await makeTestApp();
});
afterAll(() => t?.close());

describe("the name alone", () => {
  it("leaves everything else as it is saved, also what another tab saved meanwhile", async () => {
    const email = "name-only@example.org";
    const cookie = await signIn(t, email);
    // The start page is shown the account: no name, no affiliation.
    const shown = (await me(cookie)).person;
    expect(shown).toMatchObject({ displayName: null, affiliation: null, bios: {} });
    // Meanwhile, in another tab, the profile is saved with more in it.
    const elsewhere = await whole(cookie, {
      affiliation: "Saved In Another Tab",
      country: "CO",
      languages: ["es"],
      pronouns: "she",
      orcid: "0000-0002-1825-0097",
      bios: { es: "Una biografía guardada en otra pestaña." },
    });
    expect(elsewhere.status).toBe(200);
    // The start form saves the name that was typed on it.
    const saved = await nameOnly(cookie, { displayName: "  Typed On The Start Form " }, "pt");
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    const after = (await me(cookie)).person;
    expect(after).toMatchObject({
      displayName: "Typed On The Start Form",
      affiliation: "Saved In Another Tab",
      country: "CO",
      languages: ["es"],
      pronouns: "she",
      orcid: "0000-0002-1825-0097",
      bios: { es: "Una biografía guardada en otra pestaña." },
    });
    expect(saved.json).toEqual(after);
    // Audited as a change of the profile, with what changed; and their own request, so the
    // language of the page it came from is remembered.
    const id = await personId(t, email);
    const [row] = await t.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "person.profile_updated"), eq(auditLog.targetId, id)))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(row?.details).toEqual({ changed: ["displayName"] });
    const [person] = await t.db.select().from(people).where(eq(people.id, id));
    expect(person?.siteLanguage).toBe("pt");
  });

  it("is held to what a profile holds a name to, and takes nothing else", async () => {
    const cookie = await signIn(t, "name-rules@example.org");
    for (const body of [
      {},
      { displayName: "" },
      { displayName: "   " },
      { displayName: "x".repeat(201) },
      { displayName: "two\nlines" },
      { displayName: "Fine", affiliation: "Slipped In" },
      { displayName: "Fine", siteAdmin: true },
    ]) {
      expect((await nameOnly(cookie, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await me(cookie)).person).toMatchObject({ displayName: null, affiliation: null });
  });

  it("is the signed-in person's own to write: nobody else's, and no agent's", async () => {
    expect((await nameOnly(undefined, { displayName: "Nobody" })).status).toBe(401);
    const { conferenceId } = await seedTestCall(t.db, { slug: "name-call", now: NOW });
    await signIn(t, "name-chair@example.org");
    const chair = await personId(t, "name-chair@example.org");
    await grantRole(t.db, { conferenceId, personId: chair, role: "chair" });
    const { token } = await createApiToken(t.db, {
      personId: chair,
      conferenceId,
      tier: "C",
      name: "agent",
    });
    const asAgent = await call(t.public, "PUT", "/api/me/profile/name", {
      token,
      body: { displayName: "Written By An Agent" },
    });
    expect(asAgent.status).toBe(403);
    const [row] = await t.db.select().from(people).where(eq(people.id, chair));
    expect(row?.displayName).toBeNull();
  });
});
