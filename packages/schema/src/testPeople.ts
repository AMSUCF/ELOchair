/*
 * Test people (spec 04): each conference has built-in people that nobody else can be, for its
 * chairs to try the conference as an author would. They are rows of `people`, marked as the
 * test people of that one conference, with addresses in a domain that no mail system delivers
 * to. Zod-free: the browser reads these too.
 *
 * The address is the one thing every guard can read without asking the database: nothing is
 * ever mailed to one, no sign-in link is ever made for one, and nobody is made a person by
 * typing one.
 */

/** `.invalid` is reserved (RFC 2606): no name under it ever resolves, so no mail is delivered. */
export const TEST_PEOPLE_DOMAIN = "testpeople.invalid";

/** Whether an address is a test person's. The address is taken as stored: lowercased. */
export function isTestAddress(email: string): boolean {
  return email.trim().toLowerCase().endsWith(`@${TEST_PEOPLE_DOMAIN}`);
}

/** How many test authors a conference has. */
export const TEST_AUTHORS = 2;

/** A test person's key within its conference: "author1", "author2". */
export const testAuthorKey = (n: number): string => `author${n}`;

/** How many test reviewers each review committee of a conference has. */
export const TEST_REVIEWERS = 2;

/**
 * A test reviewer's key: "reviewer1.<committee>", the committee being its review pool's key.
 * The key is what ties a test reviewer to its committee: no role row is written for one, so
 * no list of the conference's reviewers ever holds one.
 */
export const testReviewerKey = (n: number, pool: string): string => `reviewer${n}.${pool}`;

/** What a test person's key says: a test author, or a test reviewer of one committee. */
export type TestKey = { kind: "author"; n: number } | { kind: "reviewer"; n: number; pool: string };

/** A test person's key, read; null for anything that is not one. */
export function parseTestKey(key: string | null | undefined): TestKey | null {
  const author = /^author([1-9]\d*)$/.exec(key ?? "");
  if (author) return { kind: "author", n: Number(author[1]) };
  const reviewer = /^reviewer([1-9]\d*)\.([a-z][a-z0-9_]*)$/.exec(key ?? "");
  return reviewer?.[2] ? { kind: "reviewer", n: Number(reviewer[1]), pool: reviewer[2] } : null;
}

/** The address of a conference's test person: unique because the conference's address is. */
export function testAddress(slug: string, key: string): string {
  return `${slug}.${key}@${TEST_PEOPLE_DOMAIN}`;
}
