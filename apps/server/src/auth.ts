import { createHmac, randomInt } from "node:crypto";
import type { AgentViewer, PersonViewer, Tier } from "@elochair/policy";
import { isConferenceChair } from "@elochair/policy";
import { afterSignIn, isTestAddress } from "@elochair/schema";
import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { audit } from "./audit";
import type { Db } from "./db/client";
import { apiTokens, loginTokens, sessions } from "./db/schema";
import { enqueueMail, magicLinkMessage } from "./mail";
import { findOrCreatePerson, loadPersonViewer, normalizeEmail, rememberSiteLanguage } from "./repo";
import { hashToken, newToken } from "./secrets";

export const LINK_TTL_MS = 20 * 60 * 1000;
export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE = "elo_session";
/** Wrong codes allowed per sign-in email before its code stops working. */
export const MAX_CODE_ATTEMPTS = 5;

/**
 * Codes have only 10^8 values, so a plain hash could be reversed from a database copy in
 * seconds. They are keyed with SECRET_KEY, which lives outside the database.
 */
const codeHash = (secret: string, email: string, code: string) =>
  createHmac("sha256", secret).update(`${email}\n${code}`).digest("hex");

/**
 * `next` is where the person was going, as the page that asked said it. It comes from a public
 * route, so it is carried only if it is an address inside the app (`afterSignIn`), and left
 * out without a word otherwise. Nothing of it is stored with the token: it travels in the link.
 */
export async function requestMagicLink(
  db: Db,
  opts: {
    email: string;
    lang: string;
    appOrigin: string;
    now: Date;
    secret: string;
    next?: unknown;
  },
): Promise<void> {
  const email = normalizeEmail(opts.email);
  // A test person cannot sign in (spec 04): no link and no code is ever made for one's
  // address, and nothing is written. The route answers as it always does.
  if (isTestAddress(email)) return;
  const token = newToken();
  // An 8-digit code in the same email, for installed apps that cannot open links in place.
  const code = String(randomInt(0, 100_000_000)).padStart(8, "0");
  await db.insert(loginTokens).values({
    email,
    tokenHash: hashToken(token),
    codeHash: codeHash(opts.secret, email, code),
    lang: opts.lang,
    expiresAt: new Date(opts.now.getTime() + LINK_TTL_MS),
  });
  // The token travels in the URL fragment: browsers never send it to the server or in Referer
  // headers. The verify page asks for a tap before using it, so link scanners and other sites
  // cannot use it up or sign someone in without their knowledge. Where to go afterwards
  // travels beside it, encoded, so that the server's log never holds that either; the page
  // asks `afterSignIn` again before it goes there.
  const next = afterSignIn(opts.next);
  const link = `${opts.appOrigin}/${opts.lang}/auth/verify#token=${token}${
    next ? `&next=${encodeURIComponent(next)}` : ""
  }`;
  await enqueueMail(db, "magic_link", magicLinkMessage(opts.lang, email, link, code), opts.now);
}

/** The email a still-valid link signs in as (so the verify page can say so before using it). */
export async function linkEmail(db: Db, token: string, now: Date): Promise<string | null> {
  const [row] = await db
    .select({ email: loginTokens.email })
    .from(loginTokens)
    .where(
      and(
        eq(loginTokens.tokenHash, hashToken(token)),
        isNull(loginTokens.usedAt),
        gt(loginTokens.expiresAt, now),
      ),
    );
  return row?.email ?? null;
}

async function openSession(
  db: Db,
  email: string,
  now: Date,
  userAgent: string | undefined,
  lang: string | null | undefined,
) {
  // No session is ever a test person's own (spec 04), whatever token was presented.
  if (isTestAddress(email)) return null;
  const person = await findOrCreatePerson(db, email);
  // The language of the page they signed in on is the language their mail is written in from
  // now on, where their profile names none (mailLanguageFor in packages/schema).
  await rememberSiteLanguage(db, person.id, lang);
  const sessionToken = newToken();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db.insert(sessions).values({
    tokenHash: hashToken(sessionToken),
    personId: person.id,
    expiresAt,
    userAgent: userAgent?.slice(0, 300) ?? null,
  });
  return { personId: person.id, sessionToken, expiresAt };
}

/**
 * Sign in with the typed code instead of the link. Every guess, right or wrong, first uses up
 * one attempt on each of the address's live codes, atomically; a code is accepted only if its
 * attempt was within MAX_CODE_ATTEMPTS. Concurrent guesses therefore cannot exceed the limit.
 */
export async function verifyCode(
  db: Db,
  opts: {
    email: string;
    code: string;
    now: Date;
    secret: string;
    userAgent?: string;
    /** The language of the page the code was typed on; else that of the page that asked for it. */
    siteLanguage?: string | null;
  },
): Promise<{ personId: string; sessionToken: string; expiresAt: Date } | null> {
  const email = normalizeEmail(opts.email);
  const code = opts.code.replace(/\D/g, "");
  const charged = await db
    .update(loginTokens)
    .set({ codeAttempts: sql`${loginTokens.codeAttempts} + 1` })
    .where(
      and(
        eq(loginTokens.email, email),
        isNull(loginTokens.usedAt),
        gt(loginTokens.expiresAt, opts.now),
        lt(loginTokens.codeAttempts, MAX_CODE_ATTEMPTS),
      ),
    )
    .returning({
      id: loginTokens.id,
      codeHash: loginTokens.codeHash,
      codeAttempts: loginTokens.codeAttempts,
      lang: loginTokens.lang,
    });
  if (code.length !== 8) return null;
  const expected = codeHash(opts.secret, email, code);
  const match = charged.find((r) => r.codeHash === expected && r.codeAttempts <= MAX_CODE_ATTEMPTS);
  if (!match) return null;
  const [used] = await db
    .update(loginTokens)
    .set({ usedAt: opts.now })
    .where(and(eq(loginTokens.id, match.id), isNull(loginTokens.usedAt)))
    .returning({ id: loginTokens.id });
  return used
    ? openSession(db, email, opts.now, opts.userAgent, opts.siteLanguage ?? match.lang)
    : null;
}

/** Consume a magic-link token (once) and open a session. Null when invalid, used or expired. */
export async function verifyMagicLink(
  db: Db,
  opts: {
    token: string;
    now: Date;
    userAgent?: string;
    /** The language of the page the link was confirmed on; else that of the page that asked. */
    siteLanguage?: string | null;
  },
): Promise<{ personId: string; sessionToken: string; expiresAt: Date } | null> {
  const [used] = await db
    .update(loginTokens)
    .set({ usedAt: opts.now })
    .where(
      and(
        eq(loginTokens.tokenHash, hashToken(opts.token)),
        isNull(loginTokens.usedAt),
        gt(loginTokens.expiresAt, opts.now),
      ),
    )
    .returning({ email: loginTokens.email, lang: loginTokens.lang });
  if (!used) return null;
  return openSession(db, used.email, opts.now, opts.userAgent, opts.siteLanguage ?? used.lang);
}

export async function sessionViewer(
  db: Db,
  token: string,
  now: Date,
): Promise<PersonViewer | null> {
  const [s] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, now)));
  if (!s) return null;
  if (now.getTime() - s.lastSeenAt.getTime() > 5 * 60 * 1000) {
    await db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.tokenHash, s.tokenHash));
  }
  const real = await loadPersonViewer(db, s.personId);
  if (!real || !s.actingAsPersonId) return real;
  return actingViewer(db, s.tokenHash, real, s.actingAsPersonId);
}

/**
 * "View as" (spec 04). The session is its own person's, a chair's; it says which test person
 * it acts as. On every request that is checked again: the test person is one, and the chair
 * is in the chair group of its conference now. Then the viewer is the test person, with
 * exactly what the test person has and nothing of the chair's, and `acting` says who is
 * behind it. If not (the chair was removed, or the test person is gone), the acting ends
 * here, in the session and in the audit log, and the chair is themselves again.
 */
async function actingViewer(
  db: Db,
  tokenHash: string,
  real: PersonViewer,
  testPersonId: string,
): Promise<PersonViewer> {
  const as = await loadPersonViewer(db, testPersonId);
  const conferenceId = as?.testOf ?? null;
  if (as && conferenceId && !real.testOf && isConferenceChair(real, conferenceId)) {
    return { ...as, acting: { by: real.personId, conferenceId } };
  }
  const [ended] = await db
    .update(sessions)
    .set({ actingAsPersonId: null })
    .where(and(eq(sessions.tokenHash, tokenHash), eq(sessions.actingAsPersonId, testPersonId)))
    .returning({ personId: sessions.personId });
  if (ended) {
    await audit(db, real, {
      action: "test_person.acting_ended",
      conferenceId,
      targetType: "person",
      targetId: testPersonId,
      details: { reason: "no_longer_allowed" },
    });
  }
  return real;
}

/**
 * Begin to act as a test person, in this session. Who may is decided by the caller
 * (mayActAsTestPerson, and that the person is a test person of that conference); this writes
 * it. False if the session is gone.
 */
export async function beginActing(db: Db, token: string, testPersonId: string): Promise<boolean> {
  const [row] = await db
    .update(sessions)
    .set({ actingAsPersonId: testPersonId })
    .where(eq(sessions.tokenHash, hashToken(token)))
    .returning({ personId: sessions.personId });
  return row !== undefined;
}

/** "Return to yourself": the session stops acting. The test person it acted as, or null. */
export async function endActing(db: Db, token: string): Promise<string | null> {
  const hash = hashToken(token);
  const [was] = await db
    .select({ as: sessions.actingAsPersonId })
    .from(sessions)
    .where(eq(sessions.tokenHash, hash));
  if (!was?.as) return null;
  await db.update(sessions).set({ actingAsPersonId: null }).where(eq(sessions.tokenHash, hash));
  return was.as;
}

export async function endSession(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

export async function tokenViewer(db: Db, token: string, now: Date): Promise<AgentViewer | null> {
  const [t] = await db
    .select()
    .from(apiTokens)
    .where(
      and(
        eq(apiTokens.tokenHash, hashToken(token)),
        isNull(apiTokens.revokedAt),
        or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, now)),
      ),
    );
  if (!t) return null;
  const owner = await loadPersonViewer(db, t.personId);
  if (!owner) return null;
  if (!t.lastUsedAt || now.getTime() - t.lastUsedAt.getTime() > 60 * 1000) {
    await db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, t.id));
  }
  return {
    kind: "agent",
    tokenId: t.id,
    tier: t.tier as Tier,
    conferenceId: t.conferenceId,
    owner,
  };
}
