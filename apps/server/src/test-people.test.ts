import { findLeaks } from "@elochair/policy/testing";
import { isTestAddress, TEST_PEOPLE_DOMAIN } from "@elochair/schema";
import { and, desc, eq, like, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type CliContext, runCli } from "./cli";
import {
  auditLog,
  conferences,
  invitationSends,
  loginTokens,
  outbox,
  people,
  sessions,
  submissions,
} from "./db/schema";
import { fixtureCall, seedTestCall } from "./fixtures";
import { deliverPending, type MemoryTransport } from "./mail";
import { RateLimiter } from "./ratelimit";
import { createApiToken, grantRole } from "./repo";
import { call, makeTestApp, personId, signIn, type TestApp } from "./testkit";

/*
 * Test people (spec 04, step 1): a conference's built-in test authors, "View as", test
 * proposals kept apart from the conference's real business, mail kept and never sent, and the
 * reset. Each rule of the spec has a test here that fails without it.
 */

const NOW = new Date("2027-02-01T12:00:00Z");
const K = "tp-call";
const OTHER = "tp-other";
const AGREEMENTS = fixtureCall.agreements?.map((a) => ({ key: a.key, version: a.version })) ?? [];
const words = (n: number, w = "verse") => Array.from({ length: n }, () => w).join(" ");
/** What only the test proposal and its people hold: none of it may reach anyone else. */
const TITLE = "MARK-test-proposal-title-KRAM";
const ABSTRACT_MARK = "MARK-test-abstract-KRAM";

let t: TestApp;
const ids = {} as Record<string, string>;
type Who = "chair" | "admin" | "site" | "track" | "reviewer" | "author" | "elsewhere" | "stranger";
const cookies = {} as Record<Who, string>;
let agentM: string;
let agentC: string;
/** The conference's two test authors, as the page lists them. */
let authors: { id: string; key: string; name: string; email: string }[];

const at = (rest = "", slug = K) => `/api/conferences/${slug}/test-people${rest}`;
const page = async (cookie: string, slug = K) =>
  (await call(t.public, "GET", at("", slug), { cookie })).json;
const act = (cookie: string, id: string, slug = K) =>
  call(t.public, "POST", at(`/${id}/act`, slug), { cookie, body: {} });
const back = (cookie: string) => call(t.public, "POST", "/api/me/acting/end", { cookie, body: {} });
const me = async (cookie: string) => (await call(t.public, "GET", "/api/me", { cookie })).json;
const mailbox = () => t.deps.mail as MemoryTransport;
const setPhase = (slug: string, phase: string) =>
  t.db.update(conferences).set({ phase }).where(eq(conferences.slug, slug));
const audits = async (action: string) =>
  t.db.select().from(auditLog).where(eq(auditLog.action, action)).orderBy(desc(auditLog.id));

async function start(cookie: string, slug = K) {
  return call(t.public, "POST", `/api/conferences/${slug}/submissions`, {
    cookie,
    body: { typeKey: "talk", language: "en", participationMode: "in_person" },
  });
}
/** Start, fill and submit a proposal as whoever the cookie is. */
async function submitted(cookie: string, title: string) {
  const made = await start(cookie);
  expect(made.status, JSON.stringify(made.json)).toBe(201);
  const filled = await call(t.public, "PATCH", `/api/submissions/${made.json.id}`, {
    cookie,
    body: { version: made.json.version, title, abstract: `${ABSTRACT_MARK} ${words(260)}` },
  });
  expect(filled.status, JSON.stringify(filled.json)).toBe(200);
  const sent = await call(t.public, "POST", `/api/submissions/${made.json.id}/submit`, {
    cookie,
    body: { version: filled.json.version, acceptedAgreements: AGREEMENTS },
  });
  expect(sent.status, JSON.stringify(sent.json)).toBe(200);
  return made.json.id as string;
}

beforeAll(async () => {
  t = await makeTestApp();
  t.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
  t.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
  for (const slug of [K, OTHER]) {
    ids[slug] = (await seedTestCall(t.db, { slug, now: NOW })).conferenceId;
  }
  for (const who of [
    "chair",
    "admin",
    "site",
    "track",
    "reviewer",
    "author",
    "elsewhere",
    "stranger",
  ] as Who[]) {
    cookies[who] = await signIn(t, `tp-${who}@example.org`);
    await call(t.public, "PUT", "/api/me/profile", {
      cookie: cookies[who],
      body: {
        displayName: `Real ${who}`,
        affiliation: null,
        country: null,
        languages: ["en"],
        pronouns: null,
        orcid: null,
        bios: {},
      },
    });
  }
  const grant = async (who: Who, slug: string, role: string, scope: string[] = []) =>
    grantRole(t.db, {
      conferenceId: ids[slug] as string,
      personId: await personId(t, `tp-${who}@example.org`),
      role: role as "chair",
      scope,
    });
  await grant("chair", K, "chair");
  await grant("admin", K, "admin");
  await grant("track", K, "track_chair");
  await grant("reviewer", K, "reviewer", [fixtureCall.reviewPools[0]?.key ?? ""]);
  await grant("elsewhere", OTHER, "chair");
  await t.db.update(people).set({ siteAdmin: true }).where(eq(people.email, "tp-site@example.org"));
  const chairId = await personId(t, "tp-chair@example.org");
  const token = (tier: "M" | "C") =>
    createApiToken(t.db, { personId: chairId, conferenceId: ids[K] as string, tier, name: tier });
  agentM = (await token("M")).token;
  agentC = (await token("C")).token;
  authors = (await page(cookies.chair)).people.filter((p: { kind: string }) => p.kind === "author");
}, 120_000);
afterAll(() => t.close());

describe("test people", () => {
  it("are made when a chair first opens the page: two authors, with addresses nothing is delivered to", async () => {
    expect(authors.map((p) => [p.key, p.name, p.email])).toEqual([
      ["author1", "Test author 1", `${K}.author1@${TEST_PEOPLE_DOMAIN}`],
      ["author2", "Test author 2", `${K}.author2@${TEST_PEOPLE_DOMAIN}`],
    ]);
    expect(authors.every((p) => isTestAddress(p.email))).toBe(true);
    // Making them is on record: one row, under the chair who opened the page, with how many.
    const made = () =>
      t.db
        .select()
        .from(auditLog)
        .where(
          and(
            eq(auditLog.action, "test_people.created"),
            eq(auditLog.conferenceId, ids[K] as string),
          ),
        );
    expect(await made()).toHaveLength(1);
    expect((await made())[0]).toMatchObject({
      actorKind: "human",
      actorPersonId: await personId(t, "tp-chair@example.org"),
      targetType: "conference",
      targetId: ids[K],
      // The two authors, and two reviewers for each committee (test-reviewers.test.ts).
      details: {
        count: 6,
        keys: [
          "author1",
          "author2",
          "reviewer1.scientific",
          "reviewer2.scientific",
          "reviewer1.artistic",
          "reviewer2.artistic",
        ],
      },
    });
    // Opening the page again, by another chair, makes nobody twice, and writes no row.
    expect(
      (await page(cookies.admin)).people
        .filter((p: { kind: string }) => p.kind === "author")
        .map((p: { id: string }) => p.id),
    ).toEqual(authors.map((p) => p.id));
    expect(await made()).toHaveLength(1);
    // Another conference has none until one of its chairs opens its page.
    const elsewhere = await t.db
      .select()
      .from(people)
      .where(eq(people.testOfConferenceId, ids[OTHER] as string));
    expect(elsewhere).toEqual([]);
  });

  it("are a chair's, an admin's and a site admin's to see and act as, in person, and nobody else's", async () => {
    const [first] = authors;
    for (const who of ["track", "reviewer", "author", "elsewhere", "stranger"] as Who[]) {
      for (const [method, path] of [
        ["GET", at()],
        ["GET", at("/mail")],
        ["POST", at(`/${first?.id}/act`)],
        ["POST", at("/reset")],
      ] as const) {
        const refused = await call(t.public, method, path, {
          cookie: cookies[who],
          body: method === "POST" ? {} : undefined,
        });
        expect(refused.status, `${who} ${method} ${path}`).toBe(403);
      }
      expect((await me(cookies[who])).acting, who).toBeNull();
    }
    expect((await call(t.public, "GET", at(), {})).status).toBe(403);
    expect((await call(t.public, "POST", at(`/${first?.id}/act`), { body: {} })).status).toBe(403);
    // An agent of the chair, of either tier: never, though its owner may.
    for (const [app, token, tier] of [
      [t.public, agentM, "M"],
      [t.internal, agentC, "C"],
    ] as const) {
      expect((await call(app, "GET", at(), { token })).status, tier).toBe(403);
      expect(
        (await call(app, "POST", at(`/${first?.id}/act`), { token, body: {} })).status,
        tier,
      ).toBe(403);
      expect((await call(app, "POST", at("/reset"), { token, body: {} })).status, tier).toBe(403);
    }
    for (const who of ["chair", "admin", "site"] as Who[]) {
      const began = await act(cookies[who], first?.id ?? "");
      expect(began.status, who).toBe(200);
      expect((await me(cookies[who])).acting, who).toEqual({ conference: K });
      expect((await back(cookies[who])).status, who).toBe(204);
      expect((await me(cookies[who])).acting, who).toBeNull();
    }
    // Nobody acts as a real person, or as a test person through another conference's page.
    const realId = await personId(t, "tp-author@example.org");
    expect((await act(cookies.chair, realId)).status).toBe(404);
    expect((await act(cookies.elsewhere, first?.id ?? "", OTHER)).status).toBe(404);
    expect((await act(cookies.site, first?.id ?? "", OTHER)).status).toBe(404);
    expect((await me(cookies.chair)).acting).toBeNull();
  });

  it("acting is being the test person: nothing of the chair's, and the way back", async () => {
    const [first] = authors;
    const before = await me(cookies.chair);
    expect(before.roles).toMatchObject([{ conference: K, role: "chair", scope: [] }]);
    expect(before.roles).toHaveLength(1);
    await act(cookies.chair, first?.id ?? "");
    const acting = await me(cookies.chair);
    expect(acting).toMatchObject({
      kind: "person",
      siteAdmin: false,
      roles: [],
      testOf: K,
      acting: { conference: K },
    });
    expect(acting.person).toMatchObject({
      id: first?.id,
      email: first?.email,
      displayName: "Test author 1",
    });
    const menu = (await call(t.public, "GET", "/api/me/menu", { cookie: cookies.chair })).json;
    expect(menu).toMatchObject({
      account: { name: "Test author 1", email: first?.email },
      manages: { count: 0, open: null },
      acting: { slug: K },
    });
    // The chair's pages are not the test person's: each refuses, the test people's own too.
    for (const path of [
      `/api/conferences/${K}/overview`,
      `/api/conferences/${K}/people`,
      `/api/conferences/${K}/settings`,
      `/api/conferences/${K}/assignments`,
      `/api/conferences/${K}/decisions`,
      `/api/conferences/${K}/submissions.csv`,
      at(),
    ]) {
      expect((await call(t.public, "GET", path, { cookie: cookies.chair })).status, path).toBe(403);
    }
    expect(
      (await call(t.public, "GET", "/api/me/conferences", { cookie: cookies.chair })).json
        .conferences,
    ).toEqual([]);
    // Nor can a test person begin to act as another, or reset.
    expect((await act(cookies.chair, authors[1]?.id ?? "")).status).toBe(403);
    expect(
      (await call(t.public, "POST", at("/reset"), { cookie: cookies.chair, body: {} })).status,
    ).toBe(403);
    // A site admin is no site admin while acting.
    await act(cookies.site, first?.id ?? "");
    expect((await me(cookies.site)).siteAdmin).toBe(false);
    expect(
      (await call(t.public, "GET", `/api/conferences/${OTHER}/overview`, { cookie: cookies.site }))
        .status,
    ).toBe(403);
    await back(cookies.site);
    expect((await me(cookies.site)).siteAdmin).toBe(true);

    expect((await back(cookies.chair)).status).toBe(204);
    expect(await me(cookies.chair)).toMatchObject({
      roles: before.roles,
      testOf: null,
      acting: null,
    });
    // Nobody who is not acting has anything to return from.
    expect((await back(cookies.chair)).status).toBe(409);
    expect((await back(cookies.stranger)).status).toBe(409);
  });

  it("someone who is no longer a chair stops acting at once, and it is on record", async () => {
    const temp = await signIn(t, "tp-temp@example.org");
    const tempId = await personId(t, "tp-temp@example.org");
    await grantRole(t.db, { conferenceId: ids[K] as string, personId: tempId, role: "chair" });
    expect((await act(temp, authors[0]?.id ?? "")).status).toBe(200);
    expect((await me(temp)).acting).toEqual({ conference: K });
    const removed = await call(
      t.public,
      "DELETE",
      `/api/conferences/${K}/people/${tempId}/roles/chair`,
      {
        cookie: cookies.admin,
        body: {},
      },
    );
    expect(removed.status).toBe(204);
    // The very next request is their own, as someone with no role: not the test person's.
    const after = await me(temp);
    expect(after.person.email).toBe("tp-temp@example.org");
    expect(after).toMatchObject({ roles: [], testOf: null, acting: null });
    expect((await start(temp)).json.test).toBeUndefined();
    const [row] = await t.db.select().from(sessions).where(eq(sessions.personId, tempId));
    expect(row?.actingAsPersonId).toBeNull();
    const [ended] = await audits("test_person.acting_ended");
    expect(ended).toMatchObject({
      actorPersonId: tempId,
      targetId: authors[0]?.id,
      details: { reason: "no_longer_allowed" },
    });
  });

  it("signing out while acting signs out entirely", async () => {
    const temp = await signIn(t, "tp-leaver@example.org");
    const tempId = await personId(t, "tp-leaver@example.org");
    await grantRole(t.db, { conferenceId: ids[K] as string, personId: tempId, role: "admin" });
    await act(temp, authors[1]?.id ?? "");
    expect(
      (await call(t.public, "POST", "/api/auth/logout", { cookie: temp, body: {} })).status,
    ).toBe(204);
    expect((await call(t.public, "GET", "/api/me", { cookie: temp })).status).toBe(401);
    const [ended] = await audits("test_person.acting_ended");
    expect(ended).toMatchObject({
      actorPersonId: tempId,
      details: { reason: "signed_out", actingAs: authors[1]?.id },
    });
  });

  it("cannot sign in: no link, no code, no session, and no role from the command line", async () => {
    const address = authors[0]?.email ?? "";
    const tokensBefore = (await t.db.select().from(loginTokens)).length;
    const mailBefore = (await t.db.select().from(outbox)).length;
    const asked = await call(t.public, "POST", "/api/auth/request-link", {
      body: { email: address, lang: "en" },
    });
    // Answered as always: nothing says that the address is anything special.
    expect(asked.status).toBe(202);
    expect(asked.json).toEqual({ ok: true });
    expect((await t.db.select().from(loginTokens)).length).toBe(tokensBefore);
    expect((await t.db.select().from(outbox)).length).toBe(mailBefore);
    const code = await call(t.public, "POST", "/api/auth/verify-code", {
      body: { email: address, code: "12345678" },
    });
    expect(code.status).toBe(400);
    expect(
      (
        await t.db
          .select()
          .from(sessions)
          .where(eq(sessions.personId, authors[0]?.id ?? ""))
      ).length,
    ).toBe(0);
    // An address in the test domain that is nobody's makes nobody, either.
    const nobody = `made-up.author9@${TEST_PEOPLE_DOMAIN}`;
    await call(t.public, "POST", "/api/auth/request-link", { body: { email: nobody, lang: "en" } });
    expect((await t.db.select().from(people).where(eq(people.email, nobody))).length).toBe(0);

    const lines: string[] = [];
    const ctx: CliContext = {
      db: t.db,
      env: { NODE_ENV: "development" },
      migrate: async () => {},
      user: "tester",
      out: {
        log: (...a) => lines.push(a.join(" ")),
        error: (...a) => lines.push(a.join(" ")),
        table: () => {},
      },
    };
    expect(await runCli(["site-admin", address], ctx)).toBe(1);
    expect(await runCli(["grant", address, K, "chair"], ctx)).toBe(1);
    expect(await runCli(["create-token", address, K, "--tier", "M", "--name", "x"], ctx)).toBe(1);
    expect(lines.join("\n")).toContain("is a test person's address");
    const [row] = await t.db.select().from(people).where(eq(people.email, address));
    expect(row?.siteAdmin).toBe(false);
  });
});

describe("a test person exists only in its conference, and a test proposal is kept apart", () => {
  let testId: string;
  let realId: string;
  /** Everything a person or an agent can ask that lists, counts or exports proposals or people. */
  const readers = (id: string) => [
    `/api/submissions/${id}`,
    `/api/submissions/${id}/conference`,
    `/api/conferences/${K}/submissions`,
    `/api/conferences/${K}/submissions?test=true`,
    `/api/conferences/${K}/submissions?status=submitted&test=true`,
    `/api/conferences/${K}/overview`,
    `/api/conferences/${K}/submissions.csv`,
    `/api/conferences/${K}/submissions.csv?test=true`,
    `/api/conferences/${K}/contributors.csv?test=true`,
    `/api/conferences/${K}/cap-report?statuses=submitted`,
    `/api/conferences/${K}/people`,
    `/api/conferences/${K}/assignments`,
    `/api/conferences/${K}/decisions`,
    `/api/conferences/${K}`,
    "/api/conferences",
    "/api/me/submissions",
    "/api/me/menu",
    "/api/me/conferences",
  ];
  const everything = async (
    who: { cookie?: string; token?: string },
    id: string,
    app = t.public,
  ) => {
    const got: unknown[] = [];
    for (const path of readers(id)) got.push((await call(app, "GET", path, who)).json);
    return got;
  };

  beforeAll(async () => {
    // The call is closed for everyone: the conference is in review.
    await setPhase(K, "reviewing");
    realId = (
      await t.db
        .insert(submissions)
        .values({
          conferenceId: ids[K] as string,
          ownerPersonId: await personId(t, "tp-author@example.org"),
          typeKey: "talk",
          language: "en",
          title: "A real talk",
          abstract: words(260),
          status: "submitted",
          submittedAt: NOW,
        })
        .returning({ id: submissions.id })
    )[0]?.id as string;
  });

  it("the call does not bind a test author, and binds everyone else as before", async () => {
    // A real author cannot start while the conference is in review.
    expect((await start(cookies.author)).status).toBe(409);
    await act(cookies.chair, authors[0]?.id ?? "");
    testId = await submitted(cookies.chair, TITLE);
    const [row] = await t.db.select().from(submissions).where(eq(submissions.id, testId));
    expect(row).toMatchObject({ test: true, status: "submitted", ownerPersonId: authors[0]?.id });
    // Its page says that it is a test proposal, to whoever is given it.
    const own = (
      await call(t.public, "GET", `/api/submissions/${testId}`, { cookie: cookies.chair })
    ).json;
    expect(own).toMatchObject({ view: "submitter", test: true, title: TITLE });
    // Back to draft, edited, sent again, withdrawn: none of it waits for the call.
    const v = async () =>
      (await call(t.public, "GET", `/api/submissions/${testId}`, { cookie: cookies.chair })).json
        .version;
    for (const [step, body] of [
      ["unsubmit", {}],
      ["submit", { acceptedAgreements: AGREEMENTS }],
    ] as const) {
      const done = await call(t.public, "POST", `/api/submissions/${testId}/${step}`, {
        cookie: cookies.chair,
        body: { version: await v(), ...body },
      });
      expect(done.status, `${step}: ${JSON.stringify(done.json)}`).toBe(200);
    }
    // In "confirming" nobody can withdraw a real proposal; a test one still can be, and a
    // second one is started for the tests below.
    await setPhase(K, "confirming");
    const second = await submitted(cookies.chair, `${TITLE} two`);
    const withdrawn = await call(t.public, "POST", `/api/submissions/${second}/withdraw`, {
      cookie: cookies.chair,
      body: {
        version: (
          await call(t.public, "GET", `/api/submissions/${second}`, { cookie: cookies.chair })
        ).json.version,
      },
    });
    expect(withdrawn.status, JSON.stringify(withdrawn.json)).toBe(200);
    await setPhase(K, "reviewing");
    // The test author's own list has both; nothing real is in it.
    const mine = (await call(t.public, "GET", "/api/me/submissions", { cookie: cookies.chair }))
      .json.items;
    expect(mine.map((i: { submission: { id: string } }) => i.submission.id).sort()).toEqual(
      [testId, second].sort(),
    );
    // It exists only in its conference: nothing can be started at another, and a real
    // proposal is nothing to it.
    expect((await start(cookies.chair, OTHER)).status).toBe(404);
    expect(
      (await call(t.public, "GET", `/api/submissions/${realId}`, { cookie: cookies.chair })).status,
    ).toBe(404);
    await back(cookies.chair);
    // What the chair then starts as themselves is a real proposal, bound by the call.
    expect((await start(cookies.chair)).status).toBe(409);
  });

  it("a test proposal takes test people of its conference only, and a real one takes none", async () => {
    await act(cookies.chair, authors[0]?.id ?? "");
    await call(t.public, "POST", `/api/submissions/${testId}/unsubmit`, {
      cookie: cookies.chair,
      body: {
        version: (
          await call(t.public, "GET", `/api/submissions/${testId}`, { cookie: cookies.chair })
        ).json.version,
      },
    });
    const invite = async (email: string, id = testId, cookie = cookies.chair) =>
      call(t.public, "POST", `/api/submissions/${id}/contributors`, {
        cookie,
        body: {
          version: (await call(t.public, "GET", `/api/submissions/${id}`, { cookie })).json.version,
          email,
          role: "coauthor",
          lang: "en",
        },
      });
    for (const email of [
      "tp-stranger@example.org",
      "someone-new@example.org",
      `${OTHER}.author1@${TEST_PEOPLE_DOMAIN}`,
    ]) {
      const refused = await invite(email);
      expect(refused.status, email).toBe(422);
      expect(refused.json.issues, email).toEqual([{ path: "email", code: "test_people_only" }]);
    }
    expect(
      (await t.db.select().from(people).where(eq(people.email, "someone-new@example.org"))).length,
    ).toBe(0);
    const invited = await invite(authors[1]?.email ?? "");
    expect(invited.status, JSON.stringify(invited.json)).toBe(201);
    // Sent again. The rule that holds for every invitation holds here: not within the hour.
    // The day's limits (five to one address, for a real proposal) do not: they guard real
    // mailboxes, and this reaches none. Seven more in a day, an hour and a minute apart.
    const resend = async () =>
      call(t.public, "POST", `/api/submissions/${testId}/contributors/${authors[1]?.id}/resend`, {
        cookie: cookies.chair,
        body: {
          version: (
            await call(t.public, "GET", `/api/submissions/${testId}`, { cookie: cookies.chair })
          ).json.version,
        },
      });
    const tooSoon = await resend();
    expect(tooSoon.status).toBe(429);
    const started = t.deps.now();
    for (let i = 1; i <= 7; i++) {
      t.setNow(new Date(started.getTime() + i * 61 * 60 * 1000));
      const again = await resend();
      expect(again.status, `resend ${i}: ${JSON.stringify(again.json)}`).toBe(204);
    }
    expect((await resend()).status).toBe(429);
    t.setNow(started);
    // The ledger of invitations has them, as it has every invitation sent.
    const ledger = await t.db
      .select()
      .from(invitationSends)
      .where(eq(invitationSends.submissionId, testId));
    expect(ledger.map((r) => r.kind).sort()).toEqual(["invite", ...Array(7).fill("resend")]);
    await back(cookies.chair);
    // The invitation is kept for the second test author, with the link it would carry. That
    // link does not work, for whoever holds it: nobody is a test person by a link, and to it
    // the proposal does not exist. (The kept mail is the chairs' to read; a chair removed
    // since, or anyone it was shown to, must not be the test person with it.)
    const [keptInvitation] = await t.db
      .select()
      .from(outbox)
      .where(eq(outbox.toEmail, authors[1]?.email ?? ""))
      .orderBy(desc(outbox.createdAt));
    const token = /#token=(inv_[A-Za-z0-9_-]+)/.exec(keptInvitation?.bodyText ?? "")?.[1] ?? "";
    expect(token).not.toBe("");
    for (const who of [{}, { cookie: cookies.stranger }, { cookie: cookies.chair }]) {
      const info = await call(t.public, "POST", "/api/invitations/info", {
        ...who,
        body: { token },
      });
      expect(info.status).toBe(400);
      expect(info.json).toEqual({ error: "invalid_or_expired" });
      const byLink = await call(t.public, "POST", "/api/invitations/answer", {
        ...who,
        body: { token, answer: "confirm", acceptedAgreements: AGREEMENTS, displayName: "By link" },
      });
      expect(byLink.status).toBe(404);
    }
    // The second test author answers in the app, with a chair viewing as them.
    await act(cookies.admin, authors[1]?.id ?? "");
    const waiting = (await call(t.public, "GET", "/api/me/invitations", { cookie: cookies.admin }))
      .json.items;
    expect(waiting.map((i: { submission: { id: string } }) => i.submission.id)).toEqual([testId]);
    const yes = await call(t.public, "POST", `/api/me/invitations/${testId}/answer`, {
      cookie: cookies.admin,
      body: { answer: "confirm", acceptedAgreements: AGREEMENTS },
    });
    expect(yes.status, JSON.stringify(yes.json)).toBe(200);
    // The answer is on record under the admin who gave it, as the test author.
    const answered = (await audits("invitation.confirmed"))[0];
    expect(answered).toMatchObject({
      actorPersonId: await personId(t, "tp-admin@example.org"),
      targetId: testId,
    });
    expect(answered?.details).toMatchObject({ actingAs: authors[1]?.id });
    await back(cookies.admin);

    // A real proposal cannot take a test person's address, and is not told why.
    await setPhase(K, "cfp_open");
    const draft = await start(cookies.author);
    expect(draft.status).toBe(201);
    // (A real invitation, for the reset below: its row in the ledger is not the reset's.)
    const realInvite = await invite("tp-stranger@example.org", draft.json.id, cookies.author);
    expect(realInvite.status, JSON.stringify(realInvite.json)).toBe(201);
    for (const email of [authors[0]?.email ?? "", `nobody.author7@${TEST_PEOPLE_DOMAIN}`]) {
      const refused = await invite(email, draft.json.id, cookies.author);
      expect(refused.status, email).toBe(422);
      expect(refused.json.issues, email).toEqual([{ path: "email", code: "cannot_be_invited" }]);
    }
    // Nor can the People page give one a role.
    const role = await call(t.public, "POST", `/api/conferences/${K}/people/invitations`, {
      cookie: cookies.chair,
      body: { email: authors[0]?.email, role: "chair", lang: "en" },
    });
    expect(role.status).toBe(422);
    expect(role.json.issues).toEqual([{ path: "email", code: "cannot_be_invited" }]);
    await setPhase(K, "reviewing");
    // Sent in again, with both of its people, for what follows.
    await act(cookies.chair, authors[0]?.id ?? "");
    const again = await call(t.public, "POST", `/api/submissions/${testId}/submit`, {
      cookie: cookies.chair,
      body: {
        version: (
          await call(t.public, "GET", `/api/submissions/${testId}`, { cookie: cookies.chair })
        ).json.version,
        acceptedAgreements: AGREEMENTS,
      },
    });
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    await back(cookies.chair);
  });

  it("is counted nowhere and listed only under its filter, for a chair of the conference", async () => {
    const as = { cookie: cookies.chair };
    const overview = (await call(t.public, "GET", `/api/conferences/${K}/overview`, as)).json;
    // One real proposal was sent in (and a real draft started); the test ones are not in it.
    expect(overview.total).toBe(1);
    const list = (await call(t.public, "GET", `/api/conferences/${K}/submissions`, as)).json;
    expect(list.items.map((i: { id: string }) => i.id)).toEqual([realId]);
    expect(list.total).toBe(1);
    // The filter gives the test proposals, and only those, each said to be one.
    const tests = (await call(t.public, "GET", `/api/conferences/${K}/submissions?test=true`, as))
      .json;
    expect(tests.items.length).toBe(2);
    expect(
      tests.items.every(
        (i: { test?: boolean; view: string }) => i.test === true && i.view === "chair",
      ),
    ).toBe(true);
    expect(tests.items.map((i: { id: string }) => i.id)).toContain(testId);
    const one = (await call(t.public, "GET", `/api/submissions/${testId}`, as)).json;
    expect(one).toMatchObject({ view: "chair", test: true, title: TITLE });
    for (const csv of [
      "submissions.csv",
      "contributors.csv",
      "submissions.csv?test=true",
      "contributors.csv?test=true",
    ]) {
      const res = await call(t.public, "GET", `/api/conferences/${K}/${csv}`, as);
      expect(res.status, csv).toBe(200);
      expect(findLeaks(res.json, [TITLE, "Test author", TEST_PEOPLE_DOMAIN]), csv).toEqual([]);
      // (The real proposal is in the export of proposals, as ever.)
      if (csv.startsWith("submissions")) expect(String(res.json), csv).toContain("A real talk");
    }
    const cap = (
      await call(
        t.public,
        "GET",
        `/api/conferences/${K}/cap-report?statuses=submitted,withdrawn`,
        as,
      )
    ).json;
    expect(findLeaks(cap, [testId, authors[0]?.id ?? "x", authors[1]?.id ?? "x"])).toEqual([]);
    // The test people hold no role: the People page does not have them.
    const roster = (await call(t.public, "GET", `/api/conferences/${K}/people`, as)).json;
    expect(findLeaks(roster, [TEST_PEOPLE_DOMAIN, "Test author"])).toEqual([]);
    // Nothing of the review reaches a test proposal yet: it has no reviewers and no decision.
    for (const path of [
      `/api/submissions/${testId}/reviewers`,
      `/api/submissions/${testId}/review`,
      `/api/submissions/${testId}/decision`,
    ]) {
      expect((await call(t.public, "GET", path, as)).status, path).toBe(404);
    }
    const assignments = (await call(t.public, "GET", `/api/conferences/${K}/assignments`, as)).json;
    const decisions = (await call(t.public, "GET", `/api/conferences/${K}/decisions`, as)).json;
    expect(findLeaks([assignments, decisions], [testId, TITLE])).toEqual([]);
  });

  it("is nothing to the public, an agent of either tier, a real author, a reviewer, a track chair, another conference's chair or a removed chair", async () => {
    const removed = await signIn(t, "tp-removed@example.org");
    const removedId = await personId(t, "tp-removed@example.org");
    await grantRole(t.db, { conferenceId: ids[K] as string, personId: removedId, role: "chair" });
    await call(t.public, "DELETE", `/api/conferences/${K}/people/${removedId}/roles/chair`, {
      cookie: cookies.admin,
      body: {},
    });
    const forbidden = [
      TITLE,
      ABSTRACT_MARK,
      testId,
      "Test author",
      TEST_PEOPLE_DOMAIN,
      authors[0]?.id ?? "x",
      authors[1]?.id ?? "x",
    ];
    const asked: [string, { cookie?: string; token?: string }, typeof t.public][] = [
      ["the public", {}, t.public],
      ["an agent, tier M", { token: agentM }, t.public],
      ["an agent, tier C", { token: agentC }, t.internal],
      ["a real author", { cookie: cookies.author }, t.public],
      ["a reviewer", { cookie: cookies.reviewer }, t.public],
      ["a track chair", { cookie: cookies.track }, t.public],
      ["another conference's chair", { cookie: cookies.elsewhere }, t.public],
      ["a removed chair", { cookie: removed }, t.public],
      ["a stranger", { cookie: cookies.stranger }, t.public],
    ];
    for (const [name, who, app] of asked) {
      expect(findLeaks(await everything(who, testId, app), forbidden), name).toEqual([]);
      expect((await call(app, "GET", `/api/submissions/${testId}`, who)).status, name).toBe(404);
      // Asking for the test proposals changes nothing for them: the list is the one they are
      // given without asking, down to its counts (a track chair is told how many proposals
      // they cannot manage, which must not count the test ones).
      const list = `/api/conferences/${K}/submissions`;
      const plain = await call(app, "GET", list, who);
      const asking = await call(app, "GET", `${list}?test=true`, who);
      expect(asking.status, name).toBe(plain.status);
      expect(asking.json, name).toEqual(plain.json);
    }
    // A chair of the conference does see them, under the label (the test above).
    expect(findLeaks(await everything({ cookie: cookies.chair }, testId), [TITLE])).toEqual([
      TITLE,
    ]);
  });

  it("mail to a test person is kept and never sent, and nothing about test data goes to a real person", async () => {
    await deliverPending(t.db, mailbox(), { now: () => NOW });
    const toTest = await t.db
      .select()
      .from(outbox)
      .where(like(outbox.toEmail, `%@${TEST_PEOPLE_DOMAIN}`));
    // The receipts of what was sent in, the invitation, and what followed it.
    expect(toTest.length).toBeGreaterThanOrEqual(3);
    expect(toTest.every((m) => m.sentAt === null && m.attempts === 0 && m.lastError === null)).toBe(
      true,
    );
    expect(mailbox().sent.filter((m) => isTestAddress(m.to))).toEqual([]);
    // No real mailbox was written to about a test proposal.
    const toReal = (await t.db.select().from(outbox)).filter((m) => !isTestAddress(m.toEmail));
    // (Said row by row, so that a failure names the email.)
    expect(
      toReal
        .filter((m) => findLeaks([m.subject, m.bodyText], [TITLE, "Test author"]).length > 0)
        .map((m) => `${m.kind} to ${m.toEmail}: ${m.subject}`),
    ).toEqual([]);
    // The chairs read what the test people were sent: newest first, a page at a time.
    const kept = (await page(cookies.chair)).mail;
    expect(kept.total).toBe(toTest.length);
    expect(kept.items.length).toBe(Math.min(20, toTest.length));
    expect(kept.items[0]).toMatchObject({ to: expect.stringContaining(TEST_PEOPLE_DOMAIN) });
    const times = kept.items.map((m: { at: string }) => m.at);
    expect([...times].sort().reverse()).toEqual(times);
    expect(kept.items.some((m: { text: string }) => m.text.includes(TITLE))).toBe(true);
    expect(kept.items.map((m: { toName: string }) => m.toName)).toContain("Test author 1");
    const next = await call(t.public, "GET", at("/mail?offset=1"), { cookie: cookies.chair });
    expect(next.json.items[0]?.id).toBe(kept.items[1]?.id);
  });

  it("every write by an acting session names the chair as the actor and the test person it acted as", async () => {
    const chairId = await personId(t, "tp-chair@example.org");
    const made = (
      await t.db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.action, "submission.created"), eq(auditLog.targetId, testId)))
    )[0];
    expect(made).toMatchObject({ actorKind: "human", actorPersonId: chairId });
    expect(made?.details).toMatchObject({ actingAs: authors[0]?.id });
    const began = (await audits("test_person.acting_began"))[0];
    expect(began).toMatchObject({
      actorPersonId: chairId,
      conferenceId: ids[K],
      targetId: authors[0]?.id,
    });
    expect((await audits("test_person.acting_ended"))[0]).toMatchObject({
      actorPersonId: chairId,
      details: { reason: "returned", actingAs: authors[0]?.id },
    });
    // No row of the log holds a word of the proposal or a name.
    const log = await t.db.select().from(auditLog);
    expect(findLeaks(log, [TITLE, ABSTRACT_MARK, "Test author", TEST_PEOPLE_DOMAIN])).toEqual([]);
  });

  it("the reset removes the test proposals and the kept mail, and leaves the test people as they began", async () => {
    await act(cookies.chair, authors[0]?.id ?? "");
    await call(t.public, "PUT", "/api/me/profile", {
      cookie: cookies.chair,
      body: {
        displayName: "Renamed for a test",
        affiliation: "Somewhere",
        country: null,
        languages: ["en"],
        pronouns: null,
        orcid: null,
        bios: { en: "A bio." },
      },
    });
    await back(cookies.chair);
    const before = (await page(cookies.admin)).counts;
    expect(before.proposals).toBe(2);
    expect(before.mail).toBeGreaterThanOrEqual(3);
    const realBefore = (await t.db.select().from(submissions).where(eq(submissions.test, false)))
      .length;
    const realMail = (await t.db.select().from(outbox)).filter(
      (m) => !isTestAddress(m.toEmail),
    ).length;
    // What names a test proposal, in any table: every column called submission_id (the
    // database is asked which, so that a table added later is looked at too) and the audit
    // log's target. The ledger of invitations is among them, and has no foreign key.
    const rowsOf = (result: unknown) =>
      (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as Record<
        string,
        unknown
      >[];
    const testIds = (
      await t.db.select({ id: submissions.id }).from(submissions).where(eq(submissions.test, true))
    ).map((r) => r.id);
    const tables = rowsOf(
      await t.db.execute(
        sql`select table_name from information_schema.columns where table_schema = 'public' and column_name = 'submission_id' order by table_name`,
      ),
    ).map((r) => String(r.table_name));
    expect(tables).toContain("invitation_sends");
    expect(tables.length).toBeGreaterThan(5);
    const naming = async () => {
      const found: Record<string, number> = {};
      for (const table of tables) {
        const [row] = rowsOf(
          await t.db.execute(
            sql`select count(*)::int as n from ${sql.identifier(table)} where submission_id::text in (${sql.join(
              testIds.map((id) => sql`${id}`),
              sql`, `,
            )})`,
          ),
        );
        if (Number(row?.n) > 0) found[table] = Number(row?.n);
      }
      return found;
    };
    const namedBefore = await naming();
    expect(Object.keys(namedBefore)).toEqual(
      expect.arrayContaining(["contributions", "invitation_sends"]),
    );
    const testPeopleIds = authors.map((p) => p.id);
    const ledgerOf = async (who: "test" | "real") =>
      (await t.db.select().from(invitationSends)).filter(
        (r) =>
          (testPeopleIds.includes(r.ownerPersonId) ||
            testPeopleIds.includes(r.recipientPersonId)) ===
          (who === "test"),
      ).length;
    expect(await ledgerOf("test")).toBe(8);
    const realLedger = await ledgerOf("real");
    expect(realLedger).toBeGreaterThanOrEqual(1);
    // A conference admin resets as a chair does.
    const reset = await call(t.public, "POST", at("/reset"), { cookie: cookies.admin, body: {} });
    expect(reset.status).toBe(200);
    // No row anywhere names a test proposal of this conference any more, and the ledger has
    // nothing of its test people. The real ledger is as it was.
    expect(await naming()).toEqual({});
    expect(await ledgerOf("test")).toBe(0);
    expect(await ledgerOf("real")).toBe(realLedger);
    // The one exception is the audit log, which keeps the ids of what happened, as it does
    // for a draft that was deleted.
    const logged = (await t.db.select().from(auditLog)).filter(
      (r) => r.targetId !== null && testIds.includes(r.targetId),
    );
    expect(logged.length).toBeGreaterThan(0);
    expect(reset.json).toEqual({ proposals: before.proposals, mail: before.mail, people: 0 });
    expect((await t.db.select().from(submissions).where(eq(submissions.test, true))).length).toBe(
      0,
    );
    expect(
      (
        await t.db
          .select()
          .from(outbox)
          .where(like(outbox.toEmail, `%@${TEST_PEOPLE_DOMAIN}`))
      ).length,
    ).toBe(0);
    // Nothing real went with it.
    expect((await t.db.select().from(submissions).where(eq(submissions.test, false))).length).toBe(
      realBefore,
    );
    expect((await t.db.select().from(outbox)).filter((m) => !isTestAddress(m.toEmail)).length).toBe(
      realMail,
    );
    const after = await page(cookies.chair);
    expect(after.counts).toEqual({ proposals: 0, mail: 0 });
    expect(after.people.filter((p: { kind: string }) => p.kind === "author")).toEqual(authors);
    const [row] = await t.db
      .select()
      .from(people)
      .where(eq(people.id, authors[0]?.id ?? ""));
    expect(row).toMatchObject({
      displayName: "Test author 1",
      affiliation: null,
      bios: {},
      languages: [],
    });
    expect((await audits("test_data.reset"))[0]).toMatchObject({
      actorPersonId: await personId(t, "tp-admin@example.org"),
      conferenceId: ids[K],
      details: { proposals: before.proposals, mail: before.mail, people: 0 },
    });
    // A second reset finds nothing, and says so.
    expect(
      (await call(t.public, "POST", at("/reset"), { cookie: cookies.site, body: {} })).json,
    ).toEqual({ proposals: 0, mail: 0, people: 0 });
  });

  it("the command line's reset removes the test people too, for a version that does not know them", async () => {
    await act(cookies.chair, authors[0]?.id ?? "");
    await submitted(cookies.chair, `${TITLE} three`);
    const lines: string[] = [];
    const done = await runCli(["reset-test-data", K], {
      db: t.db,
      env: { NODE_ENV: "development" },
      migrate: async () => {},
      user: "tester",
      out: {
        log: (...a) => lines.push(a.join(" ")),
        error: (...a) => lines.push(a.join(" ")),
        table: () => {},
      },
    });
    expect(done).toBe(0);
    expect(lines.join("\n")).toMatch(/removed 1 test proposals, \d+ kept emails and 6 test people/);
    expect(
      (
        await t.db
          .select()
          .from(people)
          .where(like(people.email, `%@${TEST_PEOPLE_DOMAIN}`))
      ).map((p) => p.email),
    ).toEqual([]);
    expect((await t.db.select().from(submissions).where(eq(submissions.test, true))).length).toBe(
      0,
    );
    // The session that was acting ended with the person, and that is on record.
    expect((await audits("test_person.acting_ended"))[0]).toMatchObject({
      actorKind: "system",
      targetId: await personId(t, "tp-chair@example.org"),
      conferenceId: ids[K],
      details: { reason: "test_person_removed" },
    });
    // The session that was acting is the chair's own again, at once.
    expect(await me(cookies.chair)).toMatchObject({
      acting: null,
      roles: [{ conference: K, role: "chair", scope: [] }],
    });
    // And the test people are made again when a chair next opens the page.
    expect((await page(cookies.chair)).people.map((p: { key: string }) => p.key)).toEqual([
      "author1",
      "author2",
      "reviewer1.scientific",
      "reviewer2.scientific",
      "reviewer1.artistic",
      "reviewer2.artistic",
    ]);
  });
});

/*
 * PGlite runs one statement at a time, so nothing above can show what happens when two
 * requests meet. On Postgres (TEST_DATABASE_URL, as for settings-locks.test.ts and
 * people.test.ts) they really do run at once. Run this before a release that touches the reset
 * or the acting session:
 *   docker run --rm -d --name elochair-test-people -e POSTGRES_PASSWORD=people \
 *     -p 127.0.0.1:8296:5432 postgres:16
 *   TEST_DATABASE_URL=postgres://postgres:people@127.0.0.1:8296/postgres \
 *     npx vitest run apps/server/src/test-people.test.ts
 */
describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "on Postgres, test data and requests made at the same moment",
  () => {
    let pg: TestApp;
    const run = Date.now();
    const slug = `tp-pg-${run}`;
    let conferenceId: string;
    const mail = (who: string) => `tp-pg-${run}-${who}@example.org`;
    const chairs: string[] = [];
    let people2: { id: string; email: string }[];
    const pgAt = (rest = "") => `/api/conferences/${slug}/test-people${rest}`;
    const pgAct = (cookie: string, id: string) =>
      call(pg.public, "POST", pgAt(`/${id}/act`), { cookie, body: {} });
    const pgBack = (cookie: string) =>
      call(pg.public, "POST", "/api/me/acting/end", { cookie, body: {} });
    const pgStart = (cookie: string) =>
      call(pg.public, "POST", `/api/conferences/${slug}/submissions`, {
        cookie,
        body: { typeKey: "talk", language: "en", participationMode: "in_person" },
      });
    const testProposals = () =>
      pg.db
        .select()
        .from(submissions)
        .where(and(eq(submissions.conferenceId, conferenceId), eq(submissions.test, true)));

    beforeAll(async () => {
      pg = await makeTestApp({}, { databaseUrl: process.env.TEST_DATABASE_URL });
      pg.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
      pg.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
      ({ conferenceId } = await seedTestCall(pg.db, { slug, now: NOW }));
      for (let i = 0; i < 4; i++) {
        const cookie = await signIn(pg, mail(`chair-${i}`));
        chairs.push(cookie);
        await grantRole(pg.db, {
          conferenceId,
          personId: await personId(pg, mail(`chair-${i}`)),
          role: "chair",
        });
      }
      people2 = (await call(pg.public, "GET", pgAt(), { cookie: chairs[0] })).json.people;
    }, 120_000);
    afterAll(() => pg?.close());

    it("four chairs opening the page at once make each test person once", async () => {
      const other = `tp-pg-b-${run}`;
      const { conferenceId: idB } = await seedTestCall(pg.db, { slug: other, now: NOW });
      for (let i = 0; i < 4; i++) {
        await grantRole(pg.db, {
          conferenceId: idB,
          personId: await personId(pg, mail(`chair-${i}`)),
          role: "chair",
        });
      }
      const pages = await Promise.all(
        chairs.map((cookie) =>
          call(pg.public, "GET", `/api/conferences/${other}/test-people`, { cookie }),
        ),
      );
      expect(pages.map((p) => p.status)).toEqual([200, 200, 200, 200]);
      const rows = await pg.db.select().from(people).where(eq(people.testOfConferenceId, idB));
      expect(rows.map((p) => p.testKey).sort()).toEqual([
        "author1",
        "author2",
        "reviewer1.artistic",
        "reviewer1.scientific",
        "reviewer2.artistic",
        "reviewer2.scientific",
      ]);
      // On record once between them: each row counts what its own request made.
      const made = await pg.db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.action, "test_people.created"), eq(auditLog.conferenceId, idB)));
      expect(made.reduce((n, r) => n + Number((r.details as { count: number }).count), 0)).toBe(6);
    });

    it("two chairs resetting at once remove everything once between them", async () => {
      await pgAct(chairs[0] as string, people2[0]?.id ?? "");
      for (let i = 0; i < 3; i++) expect((await pgStart(chairs[0] as string)).status).toBe(201);
      await pgBack(chairs[0] as string);
      expect(await testProposals()).toHaveLength(3);
      const resets = await Promise.all(
        [1, 2].map((i) => call(pg.public, "POST", pgAt("/reset"), { cookie: chairs[i], body: {} })),
      );
      expect(resets.map((r) => r.status)).toEqual([200, 200]);
      expect(resets.map((r) => r.json.proposals).sort()).toEqual([0, 3]);
      expect(await testProposals()).toHaveLength(0);
      const logged = await pg.db
        .select()
        .from(auditLog)
        .where(
          and(eq(auditLog.action, "test_data.reset"), eq(auditLog.conferenceId, conferenceId)),
        );
      expect(logged).toHaveLength(2);
    });

    it("a reset and a test author's writes run one wholly before the other", async () => {
      const acting = chairs[0] as string;
      for (let round = 0; round < 5; round++) {
        await pgAct(acting, people2[0]?.id ?? "");
        const made = await pgStart(acting);
        expect(made.status).toBe(201);
        const [edit, reset, another] = await Promise.all([
          call(pg.public, "PATCH", `/api/submissions/${made.json.id}`, {
            cookie: acting,
            body: { version: made.json.version, title: `Round ${round}`, abstract: "a" },
          }),
          call(pg.public, "POST", pgAt("/reset"), { cookie: chairs[1], body: {} }),
          pgStart(acting),
        ]);
        // The edit ran before the reset (and its proposal went with it) or after (and found
        // it gone); never half of one.
        expect([200, 404], `round ${round}`).toContain(edit.status);
        expect(reset.status).toBe(200);
        expect(another.status).toBe(201);
        const left = await testProposals();
        // What is left is whole: a proposal started after the reset, with its owner on it.
        expect(left.every((s) => s.ownerPersonId === people2[0]?.id)).toBe(true);
        expect(left.find((s) => s.id === made.json.id)).toBeUndefined();
        expect(left.length).toBeLessThanOrEqual(1);
        await pgBack(acting);
        await call(pg.public, "POST", pgAt("/reset"), { cookie: chairs[1], body: {} });
      }
    });

    it("a chair removed while acting writes as the test person or not at all, and then is themselves", async () => {
      for (let round = 0; round < 5; round++) {
        const cookie = await signIn(pg, mail(`leaving-${round}`));
        const id = await personId(pg, mail(`leaving-${round}`));
        await grantRole(pg.db, { conferenceId, personId: id, role: "chair" });
        await pgAct(cookie, people2[1]?.id ?? "");
        const made = await pgStart(cookie);
        expect(made.status).toBe(201);
        const [removed, edit] = await Promise.all([
          call(pg.public, "DELETE", `/api/conferences/${slug}/people/${id}/roles/chair`, {
            cookie: chairs[2],
            body: {},
          }),
          call(pg.public, "PATCH", `/api/submissions/${made.json.id}`, {
            cookie,
            body: { version: made.json.version, title: "Written while leaving", abstract: "a" },
          }),
        ]);
        expect(removed.status).toBe(204);
        // Still the test person when the request began, or no longer: then the draft is not
        // theirs to see.
        expect([200, 404], `round ${round}`).toContain(edit.status);
        const after = (await call(pg.public, "GET", "/api/me", { cookie })).json;
        expect(after).toMatchObject({ roles: [], testOf: null, acting: null });
        expect(after.person.email).toBe(mail(`leaving-${round}`));
        // And what they start now is nothing: no role, and the test call is in a later phase.
        const [row] = await pg.db.select().from(sessions).where(eq(sessions.personId, id));
        expect(row?.actingAsPersonId).toBeNull();
      }
      await call(pg.public, "POST", pgAt("/reset"), { cookie: chairs[1], body: {} });
    });
  },
);
