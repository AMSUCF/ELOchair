import type { PersonViewer, Viewer } from "@elochair/policy";
import { Id, isMailLanguage, type MailLang } from "@elochair/schema";
import type { Context } from "hono";
import { type AuditEntry, audit } from "../audit";
import type { AppEnv } from "../context";

/** A deliberate refusal with a stable error code; thrown inside transactions to roll back. */
export class Refusal extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 408 | 409 | 413 | 415 | 422 | 428 | 429 | 503,
    readonly code: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

/**
 * 429 `rate_limited`, which is audited. Thrown inside a transaction, an audit row written there
 * would roll back with everything else, so whoever runs the transaction (mutateSubmission)
 * writes `entry` after the rollback. `entry` holds IDs and enumerations only.
 */
export class RateLimited extends Refusal {
  constructor(readonly entry: AuditEntry) {
    super(429, "rate_limited");
  }
}

/**
 * An id from the address, as the database writes ids: in lower case. An id may be typed in
 * capitals and still name the same row, and what is compared with it (the caller's own id, a
 * reviewer's assignments, who is on a proposal) must not be fooled by that. One that is no id
 * names nothing: 404, as for one that is unknown.
 */
export function idParam(value: string | undefined): string {
  const parsed = Id.safeParse(value);
  if (!parsed.success) throw new Refusal(404, "not_found");
  return parsed.data.toLowerCase();
}

/** The request header in which a page says which language it is shown in (apps/web/src/api.ts). */
export const SITE_LANGUAGE_HEADER = "x-site-language";

/**
 * The language of the page a request came from, as the page says it (the header the web app
 * sends with every request), or null: an agent, an older page, anything that is no language of
 * the site. It is remembered for the person at a few moments (rememberSiteLanguage in repo.ts)
 * and decides nothing else.
 */
export function siteLanguage(c: Context<AppEnv>): MailLang | null {
  const said = c.req.header(SITE_LANGUAGE_HEADER);
  return said && isMailLanguage(said) ? said : null;
}

/**
 * Whether a request is a person's own: made by a session signed in as that very person, in
 * person. Never an agent, never the public, never another account that happens to hold a
 * link addressed to them. (A chair viewing as a test person is that test person: the row a
 * request of theirs may touch is the test person's.)
 */
export function isOwnRequest(viewer: Viewer, personId: string): boolean {
  return viewer.kind === "person" && viewer.personId === personId;
}

export function refuse(c: Context<AppEnv>, r: Refusal) {
  return c.json({ error: r.code, ...r.extra }, r.status);
}

/**
 * The signed-in person, or a refusal: agents may never write (403 agents_read_only), and the
 * public must sign in (401). Also applies the per-person write rate limit; the first refusal in
 * each window is audited.
 */
export function writer(c: Context<AppEnv>): PersonViewer {
  const viewer = c.get("viewer");
  if (viewer.kind === "agent") throw new Refusal(403, "agents_read_only");
  if (viewer.kind !== "person") throw new Refusal(401, "unauthenticated");
  const deps = c.get("deps");
  const outcome = deps.limits.writesPerPerson.attempt(viewer.personId);
  if (outcome !== "allowed") {
    if (outcome === "refused_first") {
      // writer() is synchronous for its callers, so the row is written without waiting for it.
      audit(deps.db, viewer, {
        action: "person.rate_limited",
        details: { limit: "writes_per_person", method: c.req.method, route: c.req.routePath },
      }).catch((err) => console.error("audit of a rate-limit refusal failed", err));
    }
    throw new Refusal(429, "rate_limited");
  }
  return viewer;
}

export function person(c: Context<AppEnv>): PersonViewer {
  const viewer = c.get("viewer");
  if (viewer.kind !== "person") throw new Refusal(401, "unauthenticated");
  return viewer;
}
