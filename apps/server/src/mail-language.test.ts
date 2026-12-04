import type { ConferenceConfig } from "@elochair/schema";
import { mailLanguageFor } from "@elochair/schema";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { outbox, people } from "./db/schema";
import { fixtureCall, seedTestCall } from "./fixtures";
import type { MemoryTransport } from "./mail";
import { RateLimiter } from "./ratelimit";
import { fillSiteLanguages, getConference, grantRole, saveConference } from "./repo";
import { runNotifications } from "./services/notifications";
import { call, makeTestApp, personId, signIn, type TestApp } from "./testkit";

/*
 * The language of a person's mail (the user tests of 2026-12-04, problem 1). It was taken only
 * from "Languages you work in" on the profile, which accepting an invitation never fills: a
 * reviewer invited in Spanish, who accepted and reviewed in Spanish, was written to in English.
 *
 * Now each person's row remembers the language of the page on which they last signed in,
 * accepted or confirmed an invitation, or saved their profile, and their mail is written in it
 * wherever the profile's languages name none of English, Spanish and Portuguese. The order has
 * one definition, mailLanguageFor in packages/schema. The conference here is in English and in
 * America/Bogota (eight in the morning there is 13:00 UTC).
 */

const NOW = new Date("2027-02-01T12:00:00Z");
const HOUR = 60 * 60 * 1000;
const AGREEMENTS = fixtureCall.agreements?.map((a) => ({ key: a.key, version: a.version })) ?? [];
const POOL = fixtureCall.reviewPools[0]?.key ?? "";
const words = (n: number) => Array.from({ length: n }, () => "verse").join(" ");

let t: TestApp;
let run = 0;
const fresh = (what: string) => `lang-${what}-${++run}`;
const address = (who: string) => `${fresh(who)}@example.org`;

const remembered = async (email: string) =>
  (await t.db.select().from(people).where(eq(people.email, email)))[0]?.siteLanguage ?? null;
const profile = (cookie: string, languages: string[], siteLanguage?: string) =>
  call(t.public, "PUT", "/api/me/profile", {
    cookie,
    siteLanguage,
    body: {
      displayName: "Someone Named",
      affiliation: null,
      country: null,
      languages,
      pronouns: null,
      orcid: null,
      bios: {},
    },
  });
/** The emails of some kinds in the outbox for an address, oldest first. */
async function mail(email: string, ...kinds: string[]) {
  const rows = await t.db
    .select()
    .from(outbox)
    .where(and(eq(outbox.toEmail, email), inArray(outbox.kind, kinds)))
    .orderBy(outbox.createdAt);
  return rows.map((m) => ({ kind: m.kind, subject: m.subject, text: m.bodyText }));
}

type World = { slug: string; conferenceId: string; chair: string };
/** A conference with a chair who works in English, its call open. */
async function world(): Promise<World> {
  const slug = fresh("call");
  const { conferenceId } = await seedTestCall(t.db, { slug, now: NOW });
  const email = address("chair");
  const chair = await signIn(t, email);
  expect((await profile(chair, ["en"])).status).toBe(200);
  await grantRole(t.db, { conferenceId, personId: await personId(t, email), role: "chair" });
  return { slug, conferenceId, chair };
}
async function setConfig(w: World, change: (config: ConferenceConfig) => void) {
  const k = await getConference(t.db, w.slug);
  if (!k) throw new Error("no conference");
  const next = structuredClone(k.config);
  change(next);
  await saveConference(t.db, next);
}
/** A talk, started and sent in by whoever holds the cookie. */
async function talk(w: World, cookie: string): Promise<string> {
  const created = await call(t.public, "POST", `/api/conferences/${w.slug}/submissions`, {
    cookie,
    body: { typeKey: "talk", language: "en", participationMode: "in_person" },
  });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  const filled = await call(t.public, "PATCH", `/api/submissions/${created.json.id}`, {
    cookie,
    body: { version: created.json.version, title: fresh("talk"), abstract: words(259) },
  });
  expect(filled.status, JSON.stringify(filled.json)).toBe(200);
  return created.json.id;
}
async function submit(id: string, cookie: string) {
  const now = await call(t.public, "GET", `/api/submissions/${id}`, { cookie });
  const sent = await call(t.public, "POST", `/api/submissions/${id}/submit`, {
    cookie,
    body: { version: now.json.version, acceptedAgreements: AGREEMENTS },
  });
  expect(sent.status, JSON.stringify(sent.json)).toBe(200);
}
/** The token of the latest link sent to an address (the outbox keeps no token once it is sent). */
async function linkToken(email: string): Promise<string> {
  await call(t.public, "GET", `/api/_test/outbox/latest?to=${encodeURIComponent(email)}`);
  const token = (t.deps.mail as MemoryTransport).sent
    .filter((m) => m.to === email)
    .map((m) => /#token=([A-Za-z0-9_-]+)/.exec(m.text)?.[1])
    .filter(Boolean)
    .at(-1);
  if (!token) throw new Error(`no link for ${email}`);
  return token;
}

beforeAll(async () => {
  t = await makeTestApp();
  t.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
  t.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
  t.deps.limits.linkPerEmail = new RateLimiter(100_000, 60_000);
  t.deps.limits.invitationLinksPerIp = new RateLimiter(100_000, 60_000);
});
afterAll(() => t?.close());

describe("the order: what the profile lists, then the site's language, then the conference's", () => {
  it("is one definition", () => {
    // What the person said themselves comes first: Portuguese listed first, the site in English.
    expect(mailLanguageFor({ languages: ["pt-BR", "en"], siteLanguage: "en" }, "es")).toBe("pt");
    // A profile that names none of the three: the language the site is used in.
    expect(mailLanguageFor({ languages: ["nah", "fr"], siteLanguage: "es" }, "en")).toBe("es");
    expect(mailLanguageFor({ languages: [], siteLanguage: "pt" }, "en")).toBe("pt");
    // Nothing remembered: the conference's main language, as before; and English after that.
    expect(mailLanguageFor({ languages: [], siteLanguage: null }, "es")).toBe("es");
    expect(mailLanguageFor({ languages: [] }, "fr")).toBe("en");
    expect(mailLanguageFor(null, "pt-BR")).toBe("pt");
    // What is no language of the site is as good as nothing.
    expect(mailLanguageFor({ languages: [], siteLanguage: "fr" }, "es")).toBe("es");
  });
});

describe("a reviewer who is invited and accepts in Spanish", () => {
  it('gets "assigned" and "due soon" in Spanish, without ever filling a profile', async () => {
    const w = await world();
    const email = address("revisora");
    const invited = await call(t.public, "POST", `/api/conferences/${w.slug}/people/invitations`, {
      cookie: w.chair,
      body: { email, role: "reviewer", pools: [POOL], lang: "es" },
    });
    expect(invited.status, JSON.stringify(invited.json)).toBe(201);
    // The invitation's own language stands in until the person uses the site.
    expect(await remembered(email)).toBe("es");

    // They accept on the Spanish page, by the link: no account is opened, no profile is filled.
    const accepted = await call(t.public, "POST", "/api/role-invitations/answer", {
      siteLanguage: "es",
      body: {
        token: await linkToken(email),
        answer: "accept",
        displayName: "Revisora Invitada",
        languages: ["es"],
      },
    });
    expect(accepted.status, JSON.stringify(accepted.json)).toBe(200);
    expect(await remembered(email)).toBe("es");
    const [row] = await t.db.select().from(people).where(eq(people.email, email));
    // "Languages you can review in" is another question: the profile's languages stay empty.
    expect(row?.languages).toEqual([]);

    const author = await signIn(t, address("author"));
    expect((await profile(author, [])).status).toBe(200);
    const id = await talk(w, author);
    await submit(id, author);
    await setConfig(w, (c) => {
      c.deadlines.submissionsClose = new Date(NOW.getTime() - HOUR).toISOString();
      c.deadlines.reviewsDue = "2027-02-11T23:59:00-05:00";
    });
    const moved = await call(t.public, "PUT", `/api/conferences/${w.slug}/phase`, {
      cookie: w.chair,
      body: { phase: "reviewing", from: "cfp_open" },
    });
    expect(moved.status).toBe(200);
    const assigned = await call(
      t.public,
      "POST",
      `/api/conferences/${w.slug}/assignments/submissions/${id}/reviewers`,
      { cookie: w.chair, body: { reviewerId: row?.id, confirmedFull: true } },
    );
    expect(assigned.status, JSON.stringify(assigned.json)).toBe(204);

    try {
      // The day's summary, an hour later: eight in the morning there.
      t.setNow(new Date("2027-02-01T13:00:01Z"));
      await runNotifications(t.deps);
      const [news] = await mail(email, "new_assignments");
      expect(news?.subject).toBe("Convocatoria de prueba: te han asignado propuestas para revisar");
      expect(news?.text).toContain("te han asignado propuestas para revisar");
      expect(news?.text).toContain("/es/reviews");

      // Three days before the reviews are due.
      t.setNow(new Date("2027-02-08T13:00:01Z"));
      await runNotifications(t.deps);
      const [reminder] = await mail(email, "review_reminder");
      expect(reminder?.subject).toBe(
        "Convocatoria de prueba: se acerca la entrega de las revisiones",
      );
      expect(reminder?.text).toContain("/es/reviews");
    } finally {
      t.setNow(NOW);
    }
  });

  it("is written to in the page's language, where they chose another than the invitation's", async () => {
    const w = await world();
    const email = address("revisor");
    const invited = await call(t.public, "POST", `/api/conferences/${w.slug}/people/invitations`, {
      cookie: w.chair,
      body: { email, role: "reviewer", pools: [POOL], lang: "en" },
    });
    expect(invited.status).toBe(201);
    expect(await remembered(email)).toBe("en");
    const accepted = await call(t.public, "POST", "/api/role-invitations/answer", {
      siteLanguage: "pt",
      body: {
        token: await linkToken(email),
        answer: "accept",
        displayName: "Revisor Convidado",
        languages: ["pt"],
      },
    });
    expect(accepted.status).toBe(200);
    expect(await remembered(email)).toBe("pt");
  });

  it("keeps the language they use when someone invites them in another", async () => {
    const w = await world();
    const email = address("known");
    await signIn(t, email, "pt");
    expect(await remembered(email)).toBe("pt");
    const invited = await call(t.public, "POST", `/api/conferences/${w.slug}/people/invitations`, {
      cookie: w.chair,
      body: { email, role: "reviewer", pools: [POOL], lang: "es" },
    });
    expect(invited.status).toBe(201);
    // An invitation seeds; it never replaces what the person's own use of the site said.
    expect(await remembered(email)).toBe("pt");
  });
});

describe("an author", () => {
  it("who uses the site in Portuguese and lists no language gets the receipt in Portuguese", async () => {
    const w = await world();
    const email = address("autora");
    const cookie = await signIn(t, email, "pt");
    expect(await remembered(email)).toBe("pt");
    // A name, and no language: a request that says no language of its page changes nothing.
    expect((await profile(cookie, [])).status).toBe(200);
    expect(await remembered(email)).toBe("pt");
    const id = await talk(w, cookie);
    await submit(id, cookie);
    const [receipt] = await mail(email, "submission_received");
    expect(receipt?.subject).toBe("Chamada de teste: proposta recebida");
    expect(receipt?.text).toContain(`/pt/s/${id}`);
  });

  it("who lists Portuguese first and uses the site in English is still written to in Portuguese", async () => {
    const w = await world();
    const email = address("lists-pt");
    const cookie = await signIn(t, email, "en");
    expect((await profile(cookie, ["pt", "en"], "en")).status).toBe(200);
    expect(await remembered(email)).toBe("en");
    const id = await talk(w, cookie);
    await submit(id, cookie);
    expect((await mail(email, "submission_received"))[0]?.subject).toBe(
      "Chamada de teste: proposta recebida",
    );
  });

  it("is written to in the language of the page they last saved their profile on", async () => {
    const w = await world();
    const email = address("switches");
    const cookie = await signIn(t, email, "en");
    // A language that is none of the three, saved on the Spanish page.
    expect((await profile(cookie, ["nah"], "es")).status).toBe(200);
    expect(await remembered(email)).toBe("es");
    const id = await talk(w, cookie);
    await submit(id, cookie);
    expect((await mail(email, "submission_received"))[0]?.subject).toBe(
      "Convocatoria de prueba: propuesta recibida",
    );
    // A header that names no language of the site changes nothing.
    expect((await profile(cookie, ["nah"], "fr")).status).toBe(200);
    expect(await remembered(email)).toBe("es");
  });

  it("who confirms an invitation on the Spanish page gets the receipt in Spanish", async () => {
    const w = await world();
    const owner = await signIn(t, address("owner"));
    expect((await profile(owner, ["en"])).status).toBe(200);
    const id = await talk(w, owner);
    const now = await call(t.public, "GET", `/api/submissions/${id}`, { cookie: owner });
    const email = address("coautora");
    const invited = await call(t.public, "POST", `/api/submissions/${id}/contributors`, {
      cookie: owner,
      body: { version: now.json.version, email, role: "coauthor", lang: "pt", name: "Co Autora" },
    });
    expect(invited.status, JSON.stringify(invited.json)).toBe(201);
    // Invited in Portuguese, and never seen on the site: Portuguese until they say otherwise.
    expect(await remembered(email)).toBe("pt");
    const confirmed = await call(t.public, "POST", "/api/invitations/answer", {
      siteLanguage: "es",
      body: {
        token: await linkToken(email),
        answer: "confirm",
        displayName: "Co Autora",
        acceptedAgreements: AGREEMENTS,
      },
    });
    expect(confirmed.status, JSON.stringify(confirmed.json)).toBe(200);
    expect(await remembered(email)).toBe("es");
    await submit(id, owner);
    expect((await mail(email, "submission_received"))[0]?.subject).toBe(
      "Convocatoria de prueba: propuesta recibida",
    );
    // Declining remembers nothing: only accepting or confirming is using the site.
    const other = address("declina");
    const again = await call(t.public, "GET", `/api/submissions/${id}`, { cookie: owner });
    const second = await call(t.public, "POST", `/api/submissions/${id}/contributors`, {
      cookie: owner,
      body: { version: again.json.version, email: other, role: "coauthor", lang: "en", name: "D" },
    });
    expect(second.status, JSON.stringify(second.json)).toBe(201);
    const declined = await call(t.public, "POST", "/api/invitations/answer", {
      siteLanguage: "pt",
      body: { token: await linkToken(other), answer: "decline" },
    });
    expect(declined.status, JSON.stringify(declined.json)).toBe(200);
    expect(await remembered(other)).toBe("en");
  });
});

describe("people from before the language was remembered", () => {
  it("get the language of their last sign-in, or of the latest invitation, at the server's start", async () => {
    const w = await world();
    const signedIn = address("before-signed-in");
    await signIn(t, signedIn, "en");
    t.setNow(new Date(NOW.getTime() + HOUR));
    await signIn(t, signedIn, "es");
    t.setNow(NOW);
    const invitedOnly = address("before-invited");
    const invited = await call(t.public, "POST", `/api/conferences/${w.slug}/people/invitations`, {
      cookie: w.chair,
      body: { email: invitedOnly, role: "reviewer", pools: [POOL], lang: "pt" },
    });
    expect(invited.status).toBe(201);
    const keeps = address("before-keeps");
    await signIn(t, keeps, "pt");
    // As an earlier version left the first two: nothing remembered.
    await t.db
      .update(people)
      .set({ siteLanguage: null })
      .where(inArray(people.email, [signedIn, invitedOnly]));
    await signIn(t, keeps, "en");
    await t.db.update(people).set({ siteLanguage: "pt" }).where(eq(people.email, keeps));

    await fillSiteLanguages(t.db);
    expect(await remembered(signedIn)).toBe("es");
    expect(await remembered(invitedOnly)).toBe("pt");
    // What is remembered is never replaced.
    expect(await remembered(keeps)).toBe("pt");
    // And it can run again.
    await fillSiteLanguages(t.db);
    expect(await remembered(signedIn)).toBe("es");
  });
});
