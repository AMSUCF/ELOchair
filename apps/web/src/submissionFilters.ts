import type { SubmissionStatus } from "@elochair/schema";
import { LIMITS } from "@elochair/schema/pure";

/*
 * The filters of the chairs' list of proposals, and where they are kept: in the page's own
 * address, so that a filtered list can be reloaded, bookmarked and sent to a co-chair (the
 * user tests of 2026-12-04, problem 9). No React here: the rules are tested as they are.
 *
 * What goes in the address is what the chair chose and typed in the three controls, and
 * nothing else: a status and a format by their keys ("accepted", "panel"), and the words
 * typed under "Search titles". No name, address or id of anyone, and nothing the page was
 * given by the server. Whoever opens the address is shown the list they themselves may see:
 * the address asks, and decides nothing.
 */

/** The statuses a list can be narrowed to, in the order the control offers them. */
export const LIST_STATUSES: readonly SubmissionStatus[] = [
  "submitted",
  "withdrawn",
  "accepted",
  "waitlisted",
  "rejected",
  "confirmed",
  "published",
];

/** `status` empty: every status. `type` empty: every format. */
export type ListFilters = { status: SubmissionStatus | ""; type: string; q: string };

/** What the list opens on: the proposals under consideration. */
export const STARTING_FILTERS: ListFilters = { status: "submitted", type: "", q: "" };

/** A format's key, as a configuration writes one. Anything else in the address names none. */
const KEY = /^[a-z][a-z0-9_]{0,63}$/;

/**
 * The filters an address asks for. An address that says nothing asks for the list as it
 * opens; "status=all" asks for every status. Whatever it says that is no status, no key or
 * too long is left out or cut, never refused: an address may come from anywhere.
 */
export function filtersFromAddress(search: URLSearchParams): ListFilters {
  const status = search.get("status");
  const type = search.get("type") ?? "";
  return {
    status:
      status === "all" ? "" : (LIST_STATUSES.find((s) => s === status) ?? STARTING_FILTERS.status),
    type: KEY.test(type) ? type : "",
    q: (search.get("q") ?? "").trim().slice(0, LIMITS.query).trim(),
  };
}

/** The address of a filtered list: nothing for the list as it opens, so that address stays bare. */
export function addressOf(filters: ListFilters): URLSearchParams {
  const out = new URLSearchParams();
  if (filters.status !== STARTING_FILTERS.status) out.set("status", filters.status || "all");
  if (filters.type) out.set("type", filters.type);
  if (filters.q.trim()) out.set("q", filters.q.trim());
  return out;
}

/** What the server is asked for a list, and for the two exports of what the list shows. */
export function listQuery(filters: ListFilters): string {
  const out = new URLSearchParams();
  if (filters.status) out.set("status", filters.status);
  if (filters.type) out.set("type", filters.type);
  if (filters.q.trim()) out.set("q", filters.q.trim());
  return out.toString();
}
