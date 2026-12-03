import { randomUUID } from "node:crypto";
import { chairsTyped } from "@elochair/policy";
import { findLeaks } from "@elochair/policy/testing";
import { ROLE_INVITATIONS } from "@elochair/schema";
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  auditLog,
  conferenceRoles,
  conferences,
  outbox,
  people,
  roleInvitationLists,
  roleInvitationSends,
  roleInvitations,
} from "./db/schema";
import { fixtureCall, seedTestCall } from "./fixtures";
import { deliverPending, type MemoryTransport } from "./mail";
import { RateLimiter } from "./ratelimit";
import { createApiToken, getConference, grantRole } from "./repo";
import { hashToken } from "./secrets";
import { loadReviewersRecord } from "./services/assignments";
import { call, makeTestApp, ORIGIN, personId, signIn, type TestApp } from "./testkit";

/*
 * Reviewers brought in as a list (spec 05, §1.7): a chair sends a list of people and each is
 * invited as a single address is. What is tried here: who may; that every invitation is the
 * invitation of spec 03, §1.2; what each row is answered; the day's limits; that a list is
 * sent whole or not at all, and never twice; and that what the chairs typed about someone
 * reaches nobody but the chairs. Every name and address is made up.
 */

const NOW = new Date("2027-02-01T12:00:00Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const SLUG = "list-call";
const OTHER = "list-other";
const DRAFT = "list-draft";
const [POOL_A, POOL_B] = fixtureCall.reviewPools.map((p) => p.key) as [string, string];

let t: TestApp;
let conferenceId: string;
let otherId: string;
let draftId: string;
const cookies = {} as Record<
  "chair" | "cochair" | "reviewer" | "track" | "stranger" | "elsewhere",
  string
>;
const cookieOf = (who: string): string | undefined =>
  (cookies as Record<string, string | undefined>)[who];

type Who = { cookie?: string; token?: string };
type Row = Record<string, unknown>;
type Result = { outcome: string; reason?: string; paths?: string[] };
const at = (rest = "", slug = SLUG) => `/api/conferences/${slug}/people${rest}`;
const row = (email: string, more: Row = {}): Row => ({ email, lang: "en", ...more });
/**
 * Send a list; `pool` and `rows` as the page sends them unless a test says otherwise. Each
 * call is a confirmation of its own, with a new id, unless it is given one: that is the same
 * request arriving again.
 */
const sendList = (
  who: Who,
  rows: unknown,
  more: { pool?: unknown; slug?: string; id?: string } = {},
) =>
  call(t.public, "POST", at("/invitations/list", more.slug), {
    ...who,
    body: { id: more.id ?? randomUUID(), pool: more.pool ?? POOL_A, rows },
  });
const outcomes = (res: { json: { results: Result[] } }) => res.json.results.map((r) => r.outcome);

const listed = async (cookie: string, slug = SLUG) => {
  const res = await call(t.public, "GET", at("", slug), { cookie });
  expect(res.status).toBe(200);
  return res.json as {
    reviewers: {
      personId: string;
      displayName: string | null;
      email: string;
      affiliation: string | null;
      country: string | null;
      worksIn: string[];
      typed: string[];
      languages: string[];
    }[];
    invitations: {
      id: string;
      role: string;
      pools: string[];
      email: string;
      name: string | null;
      affiliation: string | null;
      country: string | null;
      languages: string[];
      lang: string;
      state: string;
      sentAt: string;
      expiresAt: string;
    }[];
    invitationsLeft: number;
  };
};
const invitationOf = async (cookie: string, email: string, slug = SLUG) =>
  (await listed(cookie, slug)).invitations.filter((i) => i.email === email);

const mailbox = () => t.deps.mail as MemoryTransport;
/** Every message delivered to an address so far (delivering what waits first). */
async function mailTo(email: string) {
  await call(t.public, "GET", `/api/_test/outbox/latest?to=${encodeURIComponent(email)}`);
  return mailbox().sent.filter((m) => m.to === email);
}
/**
 * Deliver everything that waits. A pass delivers fifty messages, and a long list queues more:
 * what is left would otherwise stand in the queue before the next test's sign-in email.
 */
async function drain() {
  while ((await deliverPending(t.db, t.deps.mail, { now: t.deps.now, limit: 500 })) > 0);
}
const tokenIn = (text: string) => /#token=(role_[A-Za-z0-9_-]+)/.exec(text)?.[1];
const accept = (token: string, more: Row = {}) =>
  call(t.public, "POST", "/api/role-invitations/answer", {
    body: { token, answer: "accept", displayName: "Given Name", languages: ["en"], ...more },
  });
const rowsFor = async (emails: string[]) =>
  emails.length
    ? t.db.select().from(roleInvitations).where(inArray(roleInvitations.invitedEmail, emails))
    : [];
const auditSince = async (id: number) =>
  t.db.select().from(auditLog).where(sql`${auditLog.id} > ${id}`).orderBy(auditLog.id);
const lastAudit = async () =>
  (await t.db.select({ id: sql<number>`coalesce(max(${auditLog.id}), 0)` }).from(auditLog))[0]
    ?.id ?? 0;
/** What a refused request must leave as it was. */
const stored = async () => ({
  invitations: (await t.db.select().from(roleInvitations)).length,
  sends: (await t.db.select().from(roleInvitationSends)).length,
  mail: (await t.db.select().from(outbox).where(eq(outbox.kind, "role_invitation"))).length,
  lists: (await t.db.select().from(roleInvitationLists)).length,
  people: (await t.db.select().from(people)).length,
  audit: await lastAudit(),
});
/** A chair of both conferences with nothing sent today, signed in. */
async function freshChair(name: string) {
  const email = `list-${name}@example.org`;
  const cookie = await signIn(t, email);
  const id = await personId(t, email);
  await grantRole(t.db, { conferenceId, personId: id, role: "chair" });
  await grantRole(t.db, { conferenceId: otherId, personId: id, role: "chair" });
  return { cookie, id, email };
}
/** As if `n` invitations had gone out from this chair in the last few minutes. */
async function spent(inviterId: string, n: number) {
  const someone = await personId(t, "list-stranger@example.org");
  await t.db.insert(roleInvitationSends).values(
    Array.from({ length: n }, (_, i) => ({
      inviterPersonId: inviterId,
      recipientPersonId: someone,
      conferenceId: i % 2 ? conferenceId : otherId,
      kind: "invite",
      sentAt: new Date(NOW.getTime() - (i + 1) * 1000),
    })),
  );
}

beforeAll(async () => {
  t = await makeTestApp();
  ({ conferenceId } = await seedTestCall(t.db, { slug: SLUG, now: NOW }));
  ({ conferenceId: otherId } = await seedTestCall(t.db, { slug: OTHER, now: NOW }));
  ({ conferenceId: draftId } = await seedTestCall(t.db, { slug: DRAFT, now: NOW }));
  await t.db.update(conferences).set({ phase: "draft" }).where(eq(conferences.id, draftId));
  t.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
  t.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
  t.deps.limits.linkPerEmail = new RateLimiter(100_000, 60_000);
  t.deps.limits.invitationLinksPerIp = new RateLimiter(100_000, 60_000);
  const grant = async (who: keyof typeof cookies, conference: string, role: string) => {
    cookies[who] ??= await signIn(t, `list-${who}@example.org`);
    await grantRole(t.db, {
      conferenceId: conference,
      personId: await personId(t, `list-${who}@example.org`),
      role: role as "chair",
      scope: role === "reviewer" ? [POOL_A] : [],
    });
  };
  await grant("chair", conferenceId, "chair");
  await grant("chair", otherId, "chair");
  await grant("chair", draftId, "chair");
  await grant("cochair", conferenceId, "admin");
  await grant("reviewer", conferenceId, "reviewer");
  await grant("track", conferenceId, "track_chair");
  await grant("elsewhere", otherId, "chair");
  cookies.stranger = await signIn(t, "list-stranger@example.org");
}, 120_000);
afterAll(async () => {
  await drain();
  await t.close();
});

describe("who may invite a list", () => {
  const rows = [row("list-refused-1@example.org"), row("list-refused-2@example.org")];

  it("is a chair of the conference in person: nobody else, and no agent", async () => {
    const before = await stored();
    for (const who of ["reviewer", "track", "stranger", "elsewhere", "public"]) {
      const res = await sendList({ cookie: cookieOf(who) }, rows);
      expect(res.status, who).toBe(403);
      expect(res.json, who).toEqual({ error: "forbidden" });
    }
    const chairId = await personId(t, "list-chair@example.org");
    for (const tier of ["M", "C"] as const) {
      const { token } = await createApiToken(t.db, {
        personId: chairId,
        conferenceId,
        tier,
        name: `list-${tier}`,
      });
      for (const app of [t.public, t.internal]) {
        const res = await call(app, "POST", at("/invitations/list"), {
          token,
          body: { id: randomUUID(), pool: POOL_A, rows },
        });
        expect(res.status, tier).toBe(403);
      }
    }
    // A draft conference does not exist for those who cannot see it.
    for (const who of ["reviewer", "stranger", "public"]) {
      const res = await sendList({ cookie: cookieOf(who) }, rows, { slug: DRAFT });
      expect(res.status, who).toBe(404);
    }
    // Nothing happened: no invitation, no person, no email. (An agent's request is audited
    // as every agent's request is, and names nothing that was sent in.)
    const after = await stored();
    expect({ ...after, audit: 0 }).toEqual({ ...before, audit: 0 });
    const since = await auditSince(before.audit);
    expect(since.map((r) => r.action).filter((a) => a.startsWith("role"))).toEqual([]);
    expect(findLeaks(since, ["list-refused-1@example.org"])).toEqual([]);
  });

  it("is a chair, an admin and a site admin alike", async () => {
    expect(
      (await sendList({ cookie: cookies.chair }, [row("list-by-chair@example.org")])).status,
    ).toBe(200);
    expect(
      (await sendList({ cookie: cookies.cochair }, [row("list-by-admin@example.org")])).status,
    ).toBe(200);
    const site = await signIn(t, "list-site-admin@example.org");
    expect((await sendList({ cookie: site }, [row("list-by-site@example.org")])).status).toBe(403);
    await t.db
      .update(people)
      .set({ siteAdmin: true })
      .where(eq(people.email, "list-site-admin@example.org"));
    expect((await sendList({ cookie: site }, [row("list-by-site@example.org")])).status).toBe(200);
  });
});

describe("each invitation of a list", () => {
  it("is the invitation of a single address: its link, its email, its ledger row, its audit row", async () => {
    const { cookie, id: chairId } = await freshChair("sender");
    const before = await lastAudit();
    const sent = await sendList({ cookie }, [
      row("List-Ana@Example.org", {
        name: "Ana Typedname",
        affiliation: "Typed University of the North",
        country: "CO",
        languages: ["es", "en"],
        lang: "es",
      }),
      row("list-joao@example.org", { lang: "pt" }),
    ]);
    expect(sent.status).toBe(200);
    expect(sent.json).toEqual({
      view: "invited_list",
      results: [{ outcome: "sent" }, { outcome: "sent" }],
      sent: 2,
      invitationsLeft: ROLE_INVITATIONS.perInviterPerDay - 2,
    });

    // The email: in the row's language, with the committee and the link, and no person.
    const mail = await mailTo("list-ana@example.org");
    expect(mail).toHaveLength(1);
    const token = tokenIn(mail[0]?.text ?? "") ?? "";
    expect(mail[0]?.subject).toBe("Convocatoria de prueba: invitación para revisar propuestas");
    expect(mail[0]?.text).toContain(`${ORIGIN}/es/role-invitation#token=${token}`);
    expect(mail[0]?.text).toContain(`(${fixtureCall.reviewPools[0]?.name.es})`);
    expect(`${mail[0]?.subject}\n${mail[0]?.text}`).not.toMatch(/Typed|Ana|North|Colombia/);
    const other = await mailTo("list-joao@example.org");
    expect(other).toHaveLength(1);
    expect(other[0]?.text).toContain(`${ORIGIN}/pt/role-invitation#token=`);

    // The page lists each as it was typed: one committee, 30 days, waiting.
    expect(await invitationOf(cookie, "list-ana@example.org")).toEqual([
      {
        id: expect.any(String),
        role: "reviewer",
        pools: [POOL_A],
        email: "list-ana@example.org",
        name: "Ana Typedname",
        affiliation: "Typed University of the North",
        country: "CO",
        languages: ["es", "en"],
        lang: "es",
        state: "waiting",
        sentAt: NOW.toISOString(),
        expiresAt: new Date(NOW.getTime() + ROLE_INVITATIONS.days * DAY).toISOString(),
        answeredAt: null,
      },
    ]);
    expect(await invitationOf(cookie, "list-joao@example.org")).toMatchObject([
      { name: null, affiliation: null, country: null, languages: [], lang: "pt" },
    ]);

    // The link is stored as a hash only; no role is given; nothing typed is in a profile.
    const [stored] = await rowsFor(["list-ana@example.org"]);
    expect(stored?.tokenHash).toBe(hashToken(token));
    expect(stored?.invitedByPersonId).toBe(chairId);
    const [p] = await t.db.select().from(people).where(eq(people.email, "list-ana@example.org"));
    expect(p).toMatchObject({ displayName: null, affiliation: null, country: null, languages: [] });
    expect(
      await t.db
        .select()
        .from(conferenceRoles)
        .where(eq(conferenceRoles.personId, p?.id ?? "")),
    ).toEqual([]);

    // The ledger counts each email, and the audit log has one row for each, with ids only.
    const sends = await t.db
      .select()
      .from(roleInvitationSends)
      .where(eq(roleInvitationSends.inviterPersonId, chairId));
    expect(sends.map((s) => [s.kind, s.conferenceId])).toEqual([
      ["invite", conferenceId],
      ["invite", conferenceId],
    ]);
    const audited = (await auditSince(before)).filter((r) => r.actorPersonId === chairId);
    expect(audited.map((r) => [r.action, r.targetType, r.conferenceId, r.details])).toEqual([
      [
        "role_invitation.sent",
        "role_invitation",
        conferenceId,
        { personId: p?.id, role: "reviewer", pools: [POOL_A], via: "list" },
      ],
      [
        "role_invitation.sent",
        "role_invitation",
        conferenceId,
        {
          personId: await personId(t, "list-joao@example.org"),
          role: "reviewer",
          pools: [POOL_A],
          via: "list",
        },
      ],
    ]);
    expect(audited[0]?.targetId).toBe(stored?.id);

    // The link works as any invitation's does: the address gets the role for that committee.
    expect((await accept(token)).status).toBe(200);
    const roles = await t.db
      .select()
      .from(conferenceRoles)
      .where(eq(conferenceRoles.personId, p?.id ?? ""));
    expect(roles.map((r) => [r.role, r.scope])).toEqual([["reviewer", [POOL_A]]]);
  });

  it("can be sent again and cancelled from the list of invitations, like any other", async () => {
    const { cookie } = await freshChair("resender");
    const email = "list-again@example.org";
    await sendList({ cookie }, [row(email, { name: "Again Typed" })]);
    const [inv] = await invitationOf(cookie, email);
    const resend = () =>
      call(t.public, "POST", at(`/invitations/${inv?.id}/resend`), { cookie, body: {} });
    expect((await resend()).status).toBe(429); // within the hour
    t.setNow(new Date(NOW.getTime() + 61 * 60_000));
    try {
      expect(
        (
          await call(t.public, "POST", at(`/invitations/${inv?.id}/resend`), {
            cookie: await signIn(t, "list-resender@example.org"),
            body: {},
          })
        ).status,
      ).toBe(204);
    } finally {
      t.setNow(NOW);
    }
    expect(await mailTo(email)).toHaveLength(2);
    const cancelled = await call(t.public, "POST", at(`/invitations/${inv?.id}/cancel`), {
      cookie,
      body: {},
    });
    expect(cancelled.status).toBe(204);
    expect(await invitationOf(cookie, email)).toEqual([]);
  });
});

describe("what each row is answered", () => {
  it("in the order of the list: sent, already a reviewer, already invited, refused and why", async () => {
    const { cookie } = await freshChair("answers");
    expect(outcomes(await sendList({ cookie }, [row("list-waiting@example.org")]))).toEqual([
      "sent",
    ]);
    const before = await stored();
    const res = await sendList({ cookie }, [
      row("list-new-1@example.org"),
      row("list-reviewer@example.org"), // reviews here already
      row("LIST-WAITING@example.org"), // has an invitation waiting, however it is written
      row("list-call.author1@testpeople.invalid"), // a test person's address
      row("list-new-1@example.org", { name: "A Second Row" }), // an address twice
      row("List-New-1@Example.org"),
      row("not an address"),
      row("list-bad-name@example.org", { name: "Two\nlines" }),
      row("list-bad-country@example.org", { country: "Colombia", languages: ["Spanish"] }),
      row("list-extra@example.org", { personId: "x" }),
      { email: "list-no-lang@example.org" },
      "list-not-a-row@example.org",
      null,
      row("list-chair@example.org"), // a chair is no reviewer: they can be invited to review
      row("list-new-2@example.org", { country: "CO", languages: [] }),
    ]);
    expect(res.status).toBe(200);
    expect(res.json.results).toEqual([
      { outcome: "sent" },
      { outcome: "already_has_role" },
      { outcome: "already_invited" },
      { outcome: "refused", reason: "cannot_be_invited" },
      { outcome: "refused", reason: "twice" },
      { outcome: "refused", reason: "twice" },
      { outcome: "refused", reason: "invalid", paths: ["email"] },
      { outcome: "refused", reason: "invalid", paths: ["name"] },
      { outcome: "refused", reason: "invalid", paths: ["country", "languages"] },
      { outcome: "refused", reason: "invalid", paths: [""] },
      { outcome: "refused", reason: "invalid", paths: ["lang"] },
      { outcome: "refused", reason: "invalid", paths: [""] },
      { outcome: "refused", reason: "invalid", paths: [""] },
      { outcome: "sent" },
      { outcome: "sent" },
    ]);
    expect(res.json.sent).toBe(3);
    // Three invitations, three emails, and nothing for anyone else: no row, no person.
    const after = await stored();
    expect(after.invitations - before.invitations).toBe(3);
    expect(after.mail - before.mail).toBe(3);
    expect(after.sends - before.sends).toBe(3);
    for (const email of [
      "list-bad-name@example.org",
      "list-bad-country@example.org",
      "list-extra@example.org",
      "list-no-lang@example.org",
      "list-not-a-row@example.org",
      "list-call.author1@testpeople.invalid",
    ]) {
      expect(await t.db.select().from(people).where(eq(people.email, email)), email).toEqual([]);
    }
    // The first of two rows with one address is the one that was sent.
    expect((await invitationOf(cookie, "list-new-1@example.org"))[0]?.name).toBeNull();
    expect(
      (await mailTo("list-reviewer@example.org")).filter((m) => /role-invitation/.test(m.text)),
    ).toEqual([]);
  });

  it("an address that declined, or whose invitation expired or was cancelled, is invited again", async () => {
    const { cookie } = await freshChair("again");
    const emails = ["list-declined@example.org", "list-expired@example.org"];
    await sendList(
      { cookie },
      emails.map((e) => row(e)),
    );
    const declined = tokenIn((await mailTo(emails[0] as string))[0]?.text ?? "") ?? "";
    const answer = await call(t.public, "POST", "/api/role-invitations/answer", {
      body: { token: declined, answer: "decline" },
    });
    expect(answer.status).toBe(200);
    t.setNow(new Date(NOW.getTime() + 31 * DAY));
    try {
      const later = await signIn(t, "list-again@example.org");
      expect(
        outcomes(
          await sendList(
            { cookie: later },
            emails.map((e) => row(e)),
          ),
        ),
      ).toEqual(["sent", "sent"]);
    } finally {
      t.setNow(NOW);
    }
  });

  it("is refused whole when it is not a list the server takes, and nothing is sent", async () => {
    const before = await stored();
    const one = [row("list-whole@example.org")];
    const id = randomUUID();
    const refusals: [string, unknown, number, unknown?][] = [
      ["no rows", { id, pool: POOL_A, rows: [] }, 400],
      ["rows that are no list", { id, pool: POOL_A, rows: "list-whole@example.org" }, 400],
      ["no pool", { id, rows: one }, 400],
      ["two pools", { id, pool: [POOL_A, POOL_B], rows: one }, 400],
      ["a role", { id, pool: POOL_A, rows: one, role: "chair" }, 400],
      ["a language for all", { id, pool: POOL_A, rows: one, lang: "en" }, 400],
      // The id of the confirmation: every request has one, made by the page.
      ["no id", { pool: POOL_A, rows: one }, 400],
      ["an id that is none", { id: "the-first-list", pool: POOL_A, rows: one }, 400],
      [
        "a pool the conference has not",
        { id, pool: "no_such_pool", rows: one },
        422,
        { error: "invalid", issues: [{ path: "pool", code: "unknown_pool" }] },
      ],
      [
        "more rows than a chair may send in a day",
        {
          id,
          pool: POOL_A,
          rows: Array.from({ length: ROLE_INVITATIONS.listRequestRows + 1 }, (_, i) =>
            row(`list-many-${i}@example.org`),
          ),
        },
        400,
      ],
    ];
    for (const [what, body, status, json] of refusals) {
      const res = await call(t.public, "POST", at("/invitations/list"), {
        cookie: cookies.chair,
        body,
      });
      expect(res.status, what).toBe(status);
      if (json) expect(res.json, what).toEqual(json);
    }
    // More than the server reads at all.
    const huge = await call(t.public, "POST", at("/invitations/list"), {
      cookie: cookies.chair,
      body: {
        id,
        pool: POOL_A,
        rows: [row("list-whole@example.org", { name: "x".repeat(300_000) })],
      },
    });
    expect(huge.status).toBe(413);
    expect(await stored()).toEqual(before);
    // None of them was carried out, so none is kept: the id is still free, and sends.
    expect(outcomes(await sendList({ cookie: cookies.chair }, one, { id }))).toEqual(["sent"]);
    expect(ROLE_INVITATIONS.listRequestRows).toBe(ROLE_INVITATIONS.perInviterPerDay);
  });
});

describe("the day's limits", () => {
  it("a chair's 200 a day hold for a list: what is over is not sent and not kept", async () => {
    const { cookie, id } = await freshChair("limited");
    await spent(id, ROLE_INVITATIONS.perInviterPerDay - 2);
    expect((await listed(cookie)).invitationsLeft).toBe(2);
    const emails = Array.from({ length: 5 }, (_, i) => `list-limit-${i}@example.org`);
    const before = await stored();
    const res = await sendList(
      { cookie },
      emails.map((e) => row(e, { name: "Typed Limit" })),
    );
    expect(res.status).toBe(200);
    // The first rows of the list are the ones that go out.
    expect(outcomes(res)).toEqual(["sent", "sent", "over_limit", "over_limit", "over_limit"]);
    expect(res.json).toMatchObject({ sent: 2, invitationsLeft: 0 });
    expect((await listed(cookie)).invitationsLeft).toBe(0);
    // Not sent and not queued: no invitation, no email, no person for the three.
    const after = await stored();
    expect(after.invitations - before.invitations).toBe(2);
    expect(after.mail - before.mail).toBe(2);
    expect(await rowsFor(emails.slice(2))).toEqual([]);
    expect(
      await t.db
        .select()
        .from(people)
        .where(inArray(people.email, emails.slice(2))),
    ).toEqual([]);
    // Audited once for the list, with how many rows were held back, and nobody's address.
    const limited = (await auditSince(before.audit)).filter(
      (r) => r.action === "role_invitation.rate_limited",
    );
    expect(limited.map((r) => [r.actorPersonId, r.conferenceId, r.details])).toEqual([
      [id, conferenceId, { limit: "per_inviter", kind: "list", rows: 3 }],
    ]);

    // With nothing left, a list sends nothing; whoever reviews or waits is still said to.
    const none = await sendList({ cookie }, [
      row(emails[4] as string),
      row(emails[0] as string),
      row("list-reviewer@example.org"),
    ]);
    expect(outcomes(none)).toEqual(["over_limit", "already_invited", "already_has_role"]);
    // The limit is the chair's at all conferences together, and another chair's is their own.
    expect(
      outcomes(await sendList({ cookie }, [row(emails[4] as string)], { slug: OTHER })),
    ).toEqual(["over_limit"]);
    expect(outcomes(await sendList({ cookie: cookies.chair }, [row(emails[4] as string)]))).toEqual(
      ["sent"],
    );

    // A day later the rows that were given back are sent.
    t.setNow(new Date(NOW.getTime() + 25 * HOUR));
    try {
      const tomorrow = await signIn(t, "list-limited@example.org");
      expect((await listed(tomorrow)).invitationsLeft).toBe(ROLE_INVITATIONS.perInviterPerDay);
      expect(
        outcomes(
          await sendList(
            { cookie: tomorrow },
            emails.slice(2).map((e) => row(e)),
          ),
        ),
      ).toEqual(["sent", "sent", "already_invited"]);
    } finally {
      t.setNow(NOW);
    }
  });

  it("an address's 3 a day hold for a list, and do not use up the chair's", async () => {
    const { cookie, id } = await freshChair("recipient");
    const victim = "list-victim@example.org";
    // Three invitations today, from other chairs and conferences, each cancelled.
    for (const [who, slug] of [
      ["chair", SLUG],
      ["elsewhere", OTHER],
      ["cochair", SLUG],
    ] as const) {
      const sent = await sendList({ cookie: cookieOf(who) }, [row(victim)], { slug });
      expect(outcomes(sent), who).toEqual(["sent"]);
      const [inv] = await invitationOf(cookieOf(who) ?? "", victim, slug);
      await call(t.public, "POST", at(`/invitations/${inv?.id}/cancel`, slug), {
        cookie: cookieOf(who),
        body: {},
      });
    }
    const before = await lastAudit();
    const res = await sendList({ cookie }, [
      row("list-victim-before@example.org"),
      row(victim),
      row("list-victim-after@example.org"),
    ]);
    expect(outcomes(res)).toEqual(["sent", "over_limit", "sent"]);
    expect(res.json.invitationsLeft).toBe(ROLE_INVITATIONS.perInviterPerDay - 2);
    expect(await mailTo(victim)).toHaveLength(3);
    const victimId = await personId(t, victim);
    expect(
      (await auditSince(before))
        .filter((r) => r.action === "role_invitation.rate_limited")
        .map((r) => [r.actorPersonId, r.details]),
    ).toEqual([[id, { limit: "per_recipient", kind: "list", personId: victimId }]]);
  });

  it("with both limits reached, a list and a single invitation name the same one: the sender's", async () => {
    const { cookie, id } = await freshChair("both-limits");
    const victim = "list-both-limits@example.org";
    // The address has had its three of the day, from others; the chair has sent 200.
    for (const [who, slug] of [
      ["chair", SLUG],
      ["elsewhere", OTHER],
      ["cochair", SLUG],
    ] as const) {
      expect(outcomes(await sendList({ cookie: cookieOf(who) }, [row(victim)], { slug }))).toEqual([
        "sent",
      ]);
      const [inv] = await invitationOf(cookieOf(who) ?? "", victim, slug);
      await call(t.public, "POST", at(`/invitations/${inv?.id}/cancel`, slug), {
        cookie: cookieOf(who),
        body: {},
      });
    }
    await spent(id, ROLE_INVITATIONS.perInviterPerDay);
    const victimId = await personId(t, victim);
    const limited = async (since: number) =>
      (await auditSince(since))
        .filter((r) => r.action === "role_invitation.rate_limited" && r.actorPersonId === id)
        .map((r) => r.details);

    // The form for one address.
    let before = await lastAudit();
    const single = await call(t.public, "POST", at("/invitations"), {
      cookie,
      body: { email: victim, role: "reviewer", pools: [POOL_A], lang: "en" },
    });
    expect(single.status).toBe(429);
    expect(await limited(before)).toEqual([
      { limit: "per_inviter", kind: "invite", personId: victimId },
    ]);

    // A list with that address and two others: the same limit, and every row counted.
    before = await lastAudit();
    const list = await sendList({ cookie }, [
      row("list-both-limits-new-1@example.org"),
      row(victim),
      row("list-both-limits-new-2@example.org"),
    ]);
    expect(outcomes(list)).toEqual(["over_limit", "over_limit", "over_limit"]);
    expect(await limited(before)).toEqual([{ limit: "per_inviter", kind: "list", rows: 3 }]);
  });

  it("a list of 200 rows goes out in one request, and the 201st row of the day does not", async () => {
    const { cookie } = await freshChair("full");
    const emails = Array.from(
      { length: ROLE_INVITATIONS.listRequestRows },
      (_, i) => `list-full-${i}@example.org`,
    );
    const res = await sendList(
      { cookie },
      emails.map((e, i) => row(e, { name: `Full Person ${i}`, lang: ["en", "es", "pt"][i % 3] })),
    );
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ sent: 200, invitationsLeft: 0 });
    expect((await rowsFor(emails)).length).toBe(200);
    expect(outcomes(await sendList({ cookie }, [row("list-full-201@example.org")]))).toEqual([
      "over_limit",
    ]);
    // All 200 are in the queue, to go out fifty at a pass; every one of them is delivered.
    await drain();
    expect(mailbox().sent.filter((m) => /^list-full-\d+@example\.org$/.test(m.to))).toHaveLength(
      200,
    );
  }, 60_000);
});

describe("a list is sent whole or not at all, and never twice", () => {
  it("the same people confirmed again while their invitations wait: each row is found invited", async () => {
    const { cookie } = await freshChair("twice");
    const rows = Array.from({ length: 6 }, (_, i) =>
      row(`list-twice-${i}@example.org`, { name: `Twice ${i}` }),
    );
    expect(outcomes(await sendList({ cookie }, rows))).toEqual(Array(6).fill("sent"));
    const before = await stored();
    // A new confirmation each time (a new id), by this chair and by another.
    for (const who of [cookie, cookies.chair]) {
      const again = await sendList({ cookie: who }, rows);
      expect(outcomes(again)).toEqual(Array(6).fill("already_invited"));
      expect(again.json.sent).toBe(0);
    }
    // Nothing was sent or written but the record of the two confirmations themselves.
    expect(await stored()).toEqual({ ...before, lists: before.lists + 2 });
    for (const r of rows) expect(await mailTo(r.email as string)).toHaveLength(1);
  });

  it("a request that arrives again is answered as the first time and sends nothing, although the person declined meanwhile", async () => {
    const { cookie, id: chairId } = await freshChair("retry");
    const email = "list-retry-declined@example.org";
    const listId = randomUUID();
    const first = await sendList({ cookie }, [row(email, { name: "Retry Typed" })], { id: listId });
    expect(first.json).toMatchObject({ results: [{ outcome: "sent" }], sent: 1 });
    // The answer is lost on its way, and the invited person is quick to decline.
    const token = tokenIn((await mailTo(email))[0]?.text ?? "") ?? "";
    const declined = await call(t.public, "POST", "/api/role-invitations/answer", {
      body: { token, answer: "decline" },
    });
    expect(declined.status).toBe(200);
    const before = await stored();
    // The very same request arrives again, byte for byte.
    for (let n = 0; n < 3; n++) {
      const again = await sendList({ cookie }, [row(email, { name: "Retry Typed" })], {
        id: listId,
      });
      expect(again.status).toBe(200);
      expect(again.json).toEqual(first.json);
    }
    // One invitation, one email, one row of the ledger: nothing was sent a second time.
    expect(await stored()).toEqual(before);
    expect(await rowsFor([email])).toHaveLength(1);
    expect(await mailTo(email)).toHaveLength(1);
    expect(
      await t.db
        .select()
        .from(roleInvitationSends)
        .where(eq(roleInvitationSends.inviterPersonId, chairId)),
    ).toHaveLength(1);
    // What is kept of the list: ids, a hash and the answers' words. No address, nothing typed.
    const [kept] = await t.db
      .select()
      .from(roleInvitationLists)
      .where(eq(roleInvitationLists.id, listId));
    expect(kept).toMatchObject({
      conferenceId,
      inviterPersonId: chairId,
      results: [{ outcome: "sent" }],
      createdAt: NOW,
    });
    expect(kept?.requestHash).toMatch(/^[0-9a-f]{64}$/);
    expect(findLeaks(kept, [email, "Retry Typed", "list-retry"])).toEqual([]);

    // Inviting them again on purpose is another confirmation, with an id of its own: it sends.
    const onPurpose = await sendList({ cookie }, [row(email, { name: "Retry Typed" })]);
    expect(outcomes(onPurpose)).toEqual(["sent"]);
    expect(await mailTo(email)).toHaveLength(2);
    expect(await rowsFor([email])).toHaveLength(2);
    // And so does the form for one address, for someone else who declined.
    const other = "list-retry-single@example.org";
    await sendList({ cookie }, [row(other)]);
    await call(t.public, "POST", "/api/role-invitations/answer", {
      body: { token: tokenIn((await mailTo(other))[0]?.text ?? "") ?? "", answer: "decline" },
    });
    const single = await call(t.public, "POST", at("/invitations"), {
      cookie,
      body: { email: other, role: "reviewer", pools: [POOL_A], lang: "en" },
    });
    expect(single.status).toBe(201);
  });

  it("a request that arrives again after a chair cancelled, or the person accepted, sends nothing either", async () => {
    const { cookie } = await freshChair("retry-cancel");
    const emails = ["list-retry-cancelled@example.org", "list-retry-accepted@example.org"];
    const rows = emails.map((e) => row(e));
    const listId = randomUUID();
    const first = await sendList({ cookie }, rows, { id: listId });
    expect(outcomes(first)).toEqual(["sent", "sent"]);
    // Another chair cancels the first; the second person accepts.
    const [inv] = await invitationOf(cookies.chair, emails[0] as string);
    const cancelled = await call(t.public, "POST", at(`/invitations/${inv?.id}/cancel`), {
      cookie: cookies.chair,
      body: {},
    });
    expect(cancelled.status).toBe(204);
    const token = tokenIn((await mailTo(emails[1] as string))[0]?.text ?? "") ?? "";
    expect((await accept(token)).status).toBe(200);
    const before = await stored();
    const again = await sendList({ cookie }, rows, { id: listId });
    // As the first time: not "already a reviewer", and not sent again.
    expect(again.json).toMatchObject({
      results: [{ outcome: "sent" }, { outcome: "sent" }],
      sent: 2,
    });
    expect(await stored()).toEqual(before);
    for (const email of emails) {
      expect((await mailTo(email)).filter((m) => /role-invitation/.test(m.text))).toHaveLength(1);
    }
    // A new confirmation of the same two rows is judged as things are now.
    expect(outcomes(await sendList({ cookie }, rows))).toEqual(["sent", "already_has_role"]);
  });

  it("an id that was used answers only the request it was used for: anything else under it is refused whole", async () => {
    const { cookie } = await freshChair("same-id");
    const listId = randomUUID();
    const rows = [row("list-same-id-1@example.org"), row("list-same-id-2@example.org")];
    const first = await sendList({ cookie }, rows, { id: listId });
    expect(outcomes(first)).toEqual(["sent", "sent"]);
    const before = await stored();
    const different: [string, Who, unknown, { pool?: string; slug?: string }][] = [
      ["one more row", { cookie }, [...rows, row("list-same-id-3@example.org")], {}],
      ["one row less", { cookie }, rows.slice(0, 1), {}],
      [
        "a row changed",
        { cookie },
        [rows[0], row("list-same-id-2@example.org", { name: "New" })],
        {},
      ],
      ["the rows in another order", { cookie }, [...rows].reverse(), {}],
      ["another committee", { cookie }, rows, { pool: POOL_B }],
      ["another conference", { cookie }, rows, { slug: OTHER }],
      ["another chair", { cookie: cookies.chair }, rows, {}],
    ];
    for (const [what, who, body, more] of different) {
      const res = await sendList(who, body, { ...more, id: listId });
      expect(res.status, what).toBe(409);
      expect(res.json, what).toEqual({ error: "different_list" });
    }
    expect(await stored()).toEqual(before);
    expect(await rowsFor(["list-same-id-3@example.org"])).toEqual([]);
    // The same request is the same whatever order its values are written in, and however the
    // id is written.
    const turned = rows.map((r) => Object.fromEntries(Object.entries(r).reverse()));
    const same = await sendList({ cookie }, turned, { id: listId.toUpperCase() });
    expect(same.json).toEqual(first.json);
    expect(await stored()).toEqual(before);
  });

  it("answers every row as the first time, whatever it was, and says how many invitations are left now", async () => {
    const { cookie, id: chairId } = await freshChair("retry-mixed");
    const listId = randomUUID();
    const rows = [
      row("list-mixed-1@example.org"),
      row("list-reviewer@example.org"),
      row("list-mixed-1@example.org"),
      row("not an address"),
      row("list-call.author1@testpeople.invalid"),
    ];
    const first = await sendList({ cookie }, rows, { id: listId });
    expect(first.json.results).toEqual([
      { outcome: "sent" },
      { outcome: "already_has_role" },
      { outcome: "refused", reason: "twice" },
      { outcome: "refused", reason: "invalid", paths: ["email"] },
      { outcome: "refused", reason: "cannot_be_invited" },
    ]);
    expect(first.json.invitationsLeft).toBe(199);
    // The chair goes on inviting; the answer about the first list stays what it was.
    await spent(chairId, 9);
    const again = await sendList({ cookie }, rows, { id: listId });
    expect(again.json).toEqual({ ...first.json, invitationsLeft: 190 });
  });

  it("a list that fails halfway has sent nothing, and sent again it goes out once", async () => {
    const { cookie, id } = await freshChair("halfway");
    const emails = Array.from({ length: 5 }, (_, i) => `list-half-${i}@example.org`);
    // The database refuses the fourth invitation, as it might when a disk fills.
    await t.db.execute(sql`
      create function list_test_fail() returns trigger language plpgsql as $$
      begin
        if new.invited_email = 'list-half-3@example.org' then
          raise exception 'made to fail for a test';
        end if;
        return new;
      end $$`);
    await t.db.execute(
      sql`create trigger list_test_fail before insert on role_invitations
          for each row execute function list_test_fail()`,
    );
    const before = await stored();
    const listId = randomUUID();
    try {
      const failed = await sendList(
        { cookie },
        emails.map((e) => row(e)),
        { id: listId },
      );
      expect(failed.status).toBe(500);
    } finally {
      await t.db.execute(sql`drop trigger list_test_fail on role_invitations`);
      await t.db.execute(sql`drop function list_test_fail()`);
    }
    // Nothing of the three rows before it: no invitation, no email, no ledger row, no audit.
    expect(await stored()).toEqual(before);
    expect(await rowsFor(emails)).toEqual([]);
    for (const email of emails) expect(await mailTo(email), email).toEqual([]);
    expect((await listed(cookie)).invitationsLeft).toBe(ROLE_INVITATIONS.perInviterPerDay);
    // The same request again, under the same id: nothing was kept of the one that failed, so
    // every row goes out, once.
    expect(
      outcomes(
        await sendList(
          { cookie },
          emails.map((e) => row(e)),
          { id: listId },
        ),
      ),
    ).toEqual(Array(5).fill("sent"));
    for (const email of emails) expect(await mailTo(email), email).toHaveLength(1);
    const sends = await t.db
      .select()
      .from(roleInvitationSends)
      .where(eq(roleInvitationSends.inviterPersonId, id));
    expect(sends).toHaveLength(5);
  });

  it("takes its locks in the one order, every address's among them, before it writes", async () => {
    const { cookie } = await freshChair("locks");
    const sent = await t.statements(async () => {
      const res = await sendList({ cookie }, [
        row("list-locks-b@example.org"),
        row("list-locks-a@example.org"),
        row("list-locks-c@example.org"),
        row("list-locks-a@example.org"),
      ]);
      expect(outcomes(res)).toEqual(["sent", "sent", "sent", "refused"]);
    });
    const first = (re: RegExp) => sent.findIndex((q) => re.test(q));
    const roles = first(/pg_advisory_xact_lock_shared\(.*\) as roles_lock$/);
    const conference = first(/from "conferences" .* for share$/);
    const counting = sent
      .map((q, i) =>
        /pg_advisory_xact_lock\(hashtextextended\(\$1::text, 0\)\)$/.test(q) ? i : -1,
      )
      .filter((i) => i >= 0);
    const write = first(
      /^(insert into|update|delete from) "(people|role_invitations|role_invitation_sends|role_invitation_lists|audit_log)"|^insert into "outbox"/,
    );
    // The roles lock, the conference's row, then the sender's lock and one for each address.
    expect(roles).toBeGreaterThanOrEqual(0);
    expect(conference).toBeGreaterThan(roles);
    expect(counting).toHaveLength(1 + 3);
    expect(Math.min(...counting)).toBeGreaterThan(conference);
    expect(write).toBeGreaterThan(Math.max(...counting));
    // No row of an invitation or of a proposal is taken: a list changes none that exists.
    expect(sent.filter((q) => / for (no key )?update$/.test(q))).toEqual([]);
  });
});

describe("what the chairs typed about someone", () => {
  const TYPED = {
    name: "ZZTYPED-NAME Quill",
    affiliation: "ZZTYPED-AFFILIATION Institute",
    country: "ZQ",
    languages: ["zqx", "es"],
  };
  const MARKS = ["ZZTYPED-NAME", "ZZTYPED-AFFILIATION", '"ZQ"', "zqx"];
  const email = "list-typed@example.org";
  let token = "";
  let invitee = "";

  beforeAll(async () => {
    const sent = await sendList({ cookie: cookies.chair }, [row(email, { ...TYPED, lang: "es" })]);
    expect(outcomes(sent)).toEqual(["sent"]);
    token = tokenIn((await mailTo(email))[0]?.text ?? "") ?? "";
    invitee = await personId(t, email);
  });

  it("is listed for the chairs as they typed it, while the invitation waits", async () => {
    for (const who of [cookies.chair, cookies.cochair]) {
      expect(await invitationOf(who, email)).toMatchObject([{ email, ...TYPED, state: "waiting" }]);
    }
  });

  it("is in no email, in no stored copy of one, and in no row of the audit log", async () => {
    const mail = await mailTo(email);
    expect(findLeaks(mail, MARKS)).toEqual([]);
    expect(findLeaks(await t.db.select().from(outbox), MARKS)).toEqual([]);
    expect(findLeaks(await t.db.select().from(auditLog), [...MARKS, email])).toEqual([]);
  });

  it("is not shown to the invited person, by the link or signed in, and is not in their profile", async () => {
    const info = await call(t.public, "POST", "/api/role-invitations/info", { body: { token } });
    expect(info.status).toBe(200);
    expect(info.json).toMatchObject({ email, role: "reviewer", nameNeeded: true });
    expect(findLeaks(info.json, MARKS)).toEqual([]);
    // Signed in with the invited address, before answering.
    const own = await signIn(t, email);
    for (const path of ["/api/me", "/api/me/menu", `/api/conferences/${SLUG}`, at()]) {
      const res = await call(t.public, "GET", path, { cookie: own });
      expect(findLeaks(res.json, MARKS), path).toEqual([]);
    }
    const [p] = await t.db.select().from(people).where(eq(people.id, invitee));
    expect(p).toMatchObject({ displayName: null, affiliation: null, country: null, languages: [] });
  });

  it("is shown to nobody else: no reviewer, track chair, stranger, other conference's chair, agent or visitor", async () => {
    const chairId = await personId(t, "list-chair@example.org");
    const agents = await Promise.all(
      (["M", "C"] as const).map((tier) =>
        createApiToken(t.db, { personId: chairId, conferenceId, tier, name: `typed-${tier}` }),
      ),
    );
    const viewers: [string, Who, typeof t.public][] = [
      ["a reviewer", { cookie: cookies.reviewer }, t.public],
      ["a track chair", { cookie: cookies.track }, t.public],
      ["a stranger", { cookie: cookies.stranger }, t.public],
      ["another conference's chair", { cookie: cookies.elsewhere }, t.public],
      ["a visitor", {}, t.public],
      ["a chair's tier M agent", { token: agents[0]?.token }, t.public],
      ["a chair's tier C agent", { token: agents[1]?.token }, t.internal],
    ];
    const paths = [
      at(),
      `/api/conferences/${SLUG}`,
      `/api/conferences/${SLUG}/submissions`,
      `/api/conferences/${SLUG}/assignments`,
      "/api/me",
      "/api/me/menu",
      "/api/me/reviews",
    ];
    for (const [who, as, app] of viewers) {
      for (const path of paths) {
        const res = await call(app, "GET", path, as);
        expect(findLeaks(res.json, MARKS), `${who} ${path}`).toEqual([]);
      }
      // The People page itself is the chairs' alone.
      expect((await call(app, "GET", at(), as)).status, who).toBe(403);
    }
  });

  it("once they accept, their own profile counts, and what was typed fills in the rest, marked", async () => {
    // They accept under their own name. Their profile says nothing else yet.
    expect((await accept(token, { displayName: "Own Name Given", languages: ["es"] })).status).toBe(
      200,
    );
    const reviewer = async () =>
      (await listed(cookies.chair)).reviewers.find((r) => r.email === email);
    expect(await reviewer()).toMatchObject({
      displayName: "Own Name Given",
      affiliation: TYPED.affiliation,
      country: TYPED.country,
      worksIn: TYPED.languages,
      typed: ["affiliation", "country", "worksIn"],
      // What they said themselves about the languages they review in stays their own word.
      languages: ["es"],
    });
    expect((await listed(cookies.chair)).invitations.filter((i) => i.email === email)).toEqual([]);

    // Nothing was written to their profile by accepting, and they are shown none of it.
    const own = await signIn(t, email);
    const me = await call(t.public, "GET", "/api/me", { cookie: own });
    expect(me.json.person).toMatchObject({
      displayName: "Own Name Given",
      affiliation: null,
      country: null,
      languages: [],
    });
    for (const path of ["/api/me", "/api/me/menu", "/api/me/reviews", at()]) {
      expect(
        findLeaks((await call(t.public, "GET", path, { cookie: own })).json, MARKS),
        path,
      ).toEqual([]);
    }

    // The list a chair assigns from is handed the same: what was typed, until the profile says.
    const conference = await getConference(t.db, SLUG);
    if (!conference) throw new Error("no conference");
    const record = await loadReviewersRecord(t.db, conference);
    expect(chairsTyped(record.invitations ?? [], conferenceId, invitee)).toEqual(TYPED);

    // Once their profile says something, that is what the chairs are shown, unmarked.
    const saved = await call(t.public, "PUT", "/api/me/profile", {
      cookie: own,
      body: {
        displayName: "Own Name Given",
        affiliation: "Own Affiliation",
        country: null,
        languages: ["pt"],
        pronouns: null,
        orcid: null,
        bios: {},
      },
    });
    expect(saved.status).toBe(200);
    expect(await reviewer()).toMatchObject({
      affiliation: "Own Affiliation",
      country: TYPED.country,
      worksIn: ["pt"],
      typed: ["country"],
    });
    // What the chairs typed is still theirs, on the invitation, and still nobody else's.
    const [kept] = await rowsFor([email]);
    expect(kept).toMatchObject({
      invitedName: TYPED.name,
      invitedAffiliation: TYPED.affiliation,
      invitedCountry: TYPED.country,
      invitedLanguages: TYPED.languages,
    });
    expect(findLeaks(await t.db.select().from(auditLog), MARKS)).toEqual([]);
  });

  it("removed and invited again, they are shown as typed again, and by profile once they accept", async () => {
    const removed = await call(t.public, "DELETE", at(`/${invitee}/roles/reviewer`), {
      cookie: cookies.chair,
      body: { assignments: 0, reviews: 0 },
    });
    expect(removed.status).toBe(204);
    const again = await sendList({ cookie: cookies.cochair }, [
      row(email, { affiliation: "ZZTYPED-AFFILIATION Second", lang: "en" }),
    ]);
    expect(outcomes(again)).toEqual(["sent"]);
    // Waiting: as typed this time, and nothing of the profile or of the first invitation.
    expect(await invitationOf(cookies.chair, email)).toMatchObject([
      { name: null, affiliation: "ZZTYPED-AFFILIATION Second", country: null, languages: [] },
    ]);
  });
});

describe("the People page says how many invitations a chair can still send", () => {
  it("counts the chair's own emails of the last 24 hours, at all conferences, resends included", async () => {
    const { cookie, id } = await freshChair("counted");
    expect((await listed(cookie)).invitationsLeft).toBe(200);
    await sendList({ cookie }, [row("list-counted-1@example.org")]);
    await call(t.public, "POST", at("/invitations", OTHER), {
      cookie,
      body: { email: "list-counted-2@example.org", role: "chair", lang: "en" },
    });
    expect((await listed(cookie)).invitationsLeft).toBe(198);
    expect((await listed(cookie, OTHER)).invitationsLeft).toBe(198);
    // Another chair's number is their own.
    expect((await listed(cookies.elsewhere, OTHER)).invitationsLeft).toBeGreaterThan(190);
    await spent(id, 500);
    expect((await listed(cookie)).invitationsLeft).toBe(0);
  });
});

/*
 * The in-memory database runs one transaction at a time. Against a real Postgres
 * (TEST_DATABASE_URL, as for people.test.ts), requests really do run at once. Run this file on
 * its own:
 *
 *   docker run --rm -d --name elochair-list -e POSTGRES_PASSWORD=list \
 *     -p 127.0.0.1:55447:5432 postgres:16
 *   TEST_DATABASE_URL=postgres://postgres:list@127.0.0.1:55447/postgres \
 *     npx vitest run apps/server/src/reviewer-list.test.ts
 */
describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "on Postgres, lists sent at the same moment",
  () => {
    let pg: TestApp;
    const run = Date.now();
    const slug = `list-pg-${run}`;
    let pgConference: string;
    const chairs: { cookie: string; id: string }[] = [];
    const mail = (who: string) => `list-pg-${run}-${who}@example.org`;
    const pgList = (cookie: string, rows: Row[], id: string = randomUUID()) =>
      call(pg.public, "POST", at("/invitations/list", slug), {
        cookie,
        body: { id, pool: POOL_A, rows },
      });
    const invitationsTo = async (emails: string[]) =>
      pg.db.select().from(roleInvitations).where(inArray(roleInvitations.invitedEmail, emails));
    const mailsTo = async (emails: string[]) =>
      pg.db
        .select()
        .from(outbox)
        .where(and(inArray(outbox.toEmail, emails), like(outbox.kind, "role_invitation")));

    beforeAll(async () => {
      pg = await makeTestApp({}, { databaseUrl: process.env.TEST_DATABASE_URL });
      pg.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
      pg.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
      ({ conferenceId: pgConference } = await seedTestCall(pg.db, { slug, now: NOW }));
      for (let i = 0; i < 4; i++) {
        const cookie = await signIn(pg, mail(`chair-${i}`));
        const id = await personId(pg, mail(`chair-${i}`));
        await grantRole(pg.db, { conferenceId: pgConference, personId: id, role: "chair" });
        chairs.push({ cookie, id });
      }
    }, 120_000);
    afterAll(() => pg?.close());

    it("one request arriving five times at once: sent once, and every copy is answered the same", async () => {
      const emails = Array.from({ length: 12 }, (_, i) => mail(`again-${i}`));
      const rows = emails.map((e) => row(e));
      const id = randomUUID();
      const results = await Promise.all(
        Array.from({ length: 5 }, () => pgList(chairs[0]?.cookie ?? "", rows, id)),
      );
      expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
      // The request that came first sent; the others waited for it and answer what it did.
      for (const r of results) {
        expect(outcomes(r)).toEqual(Array(12).fill("sent"));
        expect(r.json.sent).toBe(12);
      }
      expect(await invitationsTo(emails)).toHaveLength(12);
      expect(await mailsTo(emails)).toHaveLength(12);
      expect(
        await pg.db.select().from(roleInvitationLists).where(eq(roleInvitationLists.id, id)),
      ).toHaveLength(1);
      // And once more, after one of them declined and another was cancelled: still the answer
      // of the first time, and nobody is written to again.
      const [declined, cancelled] = await invitationsTo(emails.slice(0, 2));
      await pg.db
        .update(roleInvitations)
        .set({ answer: "declined", answeredAt: NOW })
        .where(eq(roleInvitations.id, declined?.id ?? ""));
      await pg.db
        .update(roleInvitations)
        .set({ cancelledAt: NOW })
        .where(eq(roleInvitations.id, cancelled?.id ?? ""));
      const later = await Promise.all(
        Array.from({ length: 3 }, () => pgList(chairs[0]?.cookie ?? "", rows, id)),
      );
      for (const r of later) expect(outcomes(r)).toEqual(Array(12).fill("sent"));
      expect(await invitationsTo(emails)).toHaveLength(12);
      expect(await mailsTo(emails)).toHaveLength(12);
    });

    it("one chair confirming the same list five times at once: each person is invited once", async () => {
      const emails = Array.from({ length: 12 }, (_, i) => mail(`press-${i}`));
      const rows = emails.map((e) => row(e));
      // Five confirmations, each with an id of its own (five tabs, say).
      const results = await Promise.all(
        Array.from({ length: 5 }, () => pgList(chairs[0]?.cookie ?? "", rows)),
      );
      expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
      // One request sent them all; the others found every one of them invited.
      const sent = results.map((r) => r.json.sent as number).sort((a, b) => a - b);
      expect(sent).toEqual([0, 0, 0, 0, 12]);
      for (const r of results) {
        expect(new Set(outcomes(r)).size).toBe(1);
      }
      expect(await invitationsTo(emails)).toHaveLength(12);
      expect(await mailsTo(emails)).toHaveLength(12);
    });

    it("two chairs sending under one id at once: one list is sent, and the other is refused whole", async () => {
      const id = randomUUID();
      const a = Array.from({ length: 6 }, (_, i) => mail(`same-id-a-${i}`));
      const b = Array.from({ length: 6 }, (_, i) => mail(`same-id-b-${i}`));
      const results = await Promise.all([
        pgList(
          chairs[1]?.cookie ?? "",
          a.map((e) => row(e)),
          id,
        ),
        pgList(
          chairs[2]?.cookie ?? "",
          b.map((e) => row(e)),
          id,
        ),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(results.find((r) => r.status === 409)?.json).toEqual({ error: "different_list" });
      // Only the one that was answered sent anything.
      expect(await invitationsTo([...a, ...b])).toHaveLength(6);
      expect(await mailsTo([...a, ...b])).toHaveLength(6);
    });

    it("four chairs with the same people in different orders: no request waits for another for ever", async () => {
      for (let round = 0; round < 5; round++) {
        const emails = Array.from({ length: 16 }, (_, i) => mail(`cross-${round}-${i}`));
        const orders = [
          emails,
          [...emails].reverse(),
          [...emails.slice(8), ...emails.slice(0, 8)],
          emails.filter((_, i) => i % 2).concat(emails.filter((_, i) => !(i % 2))),
        ];
        const results = await Promise.all(
          orders.map((order, i) =>
            pgList(
              chairs[i]?.cookie ?? "",
              order.map((e) => row(e)),
            ),
          ),
        );
        // Nobody was refused by the database for a deadlock (that would be a 500).
        expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
        expect(results.reduce((n, r) => n + (r.json.sent as number), 0)).toBe(16);
        expect(await invitationsTo(emails)).toHaveLength(16);
        expect(await mailsTo(emails)).toHaveLength(16);
      }
    });

    it("a list and single invitations to the same people at once: each is invited once", async () => {
      const emails = Array.from({ length: 8 }, (_, i) => mail(`mixed-${i}`));
      const results = await Promise.all([
        pgList(
          chairs[0]?.cookie ?? "",
          emails.map((e) => row(e)),
        ),
        ...emails.map((email, i) =>
          call(pg.public, "POST", at("/invitations", slug), {
            cookie: chairs[1 + (i % 3)]?.cookie,
            body: { email, role: "reviewer", pools: [POOL_A], lang: "en" },
          }),
        ),
      ]);
      const [list, ...singles] = results;
      expect(list?.status).toBe(200);
      const single = singles.filter((r) => r.status === 201).length;
      expect(singles.every((r) => r.status === 201 || r.status === 409)).toBe(true);
      expect((list?.json.sent as number) + single).toBe(8);
      expect(await invitationsTo(emails)).toHaveLength(8);
      expect(await mailsTo(emails)).toHaveLength(8);
    });

    it("two lists at once at the day's limit: together they send what is left, and no more", async () => {
      const chair = chairs[3];
      if (!chair) throw new Error("no chair");
      const stranger = await personId(pg, mail("chair-0"));
      const [had] = await pg.db
        .select({ n: sql<number>`count(*)::int` })
        .from(roleInvitationSends)
        .where(eq(roleInvitationSends.inviterPersonId, chair.id));
      const left = 7;
      await pg.db.insert(roleInvitationSends).values(
        Array.from(
          { length: ROLE_INVITATIONS.perInviterPerDay - left - (had?.n ?? 0) },
          (_, i) => ({
            inviterPersonId: chair.id,
            recipientPersonId: stranger,
            conferenceId: pgConference,
            kind: "invite",
            sentAt: new Date(NOW.getTime() - (i + 1) * 1000),
          }),
        ),
      );
      const a = Array.from({ length: 10 }, (_, i) => mail(`limit-a-${i}`));
      const b = Array.from({ length: 10 }, (_, i) => mail(`limit-b-${i}`));
      const results = await Promise.all([
        pgList(
          chair.cookie,
          a.map((e) => row(e)),
        ),
        pgList(
          chair.cookie,
          b.map((e) => row(e)),
        ),
      ]);
      expect(results.map((r) => r.status)).toEqual([200, 200]);
      expect(results.reduce((n, r) => n + (r.json.sent as number), 0)).toBe(left);
      expect(await invitationsTo([...a, ...b])).toHaveLength(left);
      expect(await mailsTo([...a, ...b])).toHaveLength(left);
    });
  },
);
