import type { PersonViewer } from "@elochair/policy";
import {
  isTestAddress,
  type LocalizedText,
  localize,
  parseTestKey,
  TEST_AUTHORS,
  TEST_REVIEWERS,
  testAddress,
  testAuthorKey,
  testReviewerKey,
} from "@elochair/schema";
import { and, asc, count, desc, eq, inArray, or } from "drizzle-orm";
import { audit } from "../audit";
import type { Db } from "../db/client";
import {
  agreementAcks,
  invitationSends,
  notificationChoices,
  outbox,
  people,
  sessions,
  submissions,
} from "../db/schema";
import { type ConferenceRow, normalizeEmail } from "../repo";
import type { FileStore } from "./fileStore";
import { letGoFilesOf } from "./files";
import { stillChair } from "./roles";

/*
 * Test people (spec 04). Each conference has built-in people that nobody else can be, for its
 * chairs to try the conference as an author and as a reviewer would: a chair's session acts
 * as one ("View as", auth.ts). What a test person makes is test data: a proposal started by
 * one is a test proposal for good (`submissions.test`), which no list, count, export, guard
 * or agent is given unless it asks (`Which` in repo.ts); mail to a test person is kept and
 * never sent (mail.ts). All of it goes in one step: the reset.
 *
 * Two test authors, and two test reviewers for each review committee. A test reviewer is tied
 * to its committee by its key alone ("reviewer1.<committee>"): loadPersonViewer (repo.ts)
 * reads the key and gives it the reviewer's role for that one committee. No row of roles is
 * written for one, so every reader of the conference's reviewers is given real people only,
 * without having to ask.
 */

/** What a test person is called until someone gives them another name, by language. */
const NAMES: Record<string, { author: (n: number) => string; reviewer: (n: number) => string }> = {
  en: { author: (n) => `Test author ${n}`, reviewer: (n) => `Test reviewer ${n}` },
  es: { author: (n) => `Autor de prueba ${n}`, reviewer: (n) => `Persona revisora de prueba ${n}` },
  pt: { author: (n) => `Autor de teste ${n}`, reviewer: (n) => `Pessoa revisora de teste ${n}` },
};

/** A committee as a test reviewer's page names it: the review pool's key and its name. */
type Committee = { key: string; name: LocalizedText };

const committeeOf = (conference: ConferenceRow, pool: string): Committee | null => {
  const found = conference.config.reviewPools.find((p) => p.key === pool);
  return found ? { key: found.key, name: { ...found.name } } : null;
};

/**
 * The name a test person begins with, in the conference's default language: "Test author 1",
 * "Test reviewer 1 (Scientific committee)".
 */
function firstName(conference: ConferenceRow, key: string): string {
  const lang = conference.config.defaultLanguage;
  const named = NAMES[lang] ?? NAMES.en;
  const parsed = parseTestKey(key);
  if (!named || !parsed) return key;
  if (parsed.kind === "author") return named.author(parsed.n);
  const committee = committeeOf(conference, parsed.pool);
  const name = named.reviewer(parsed.n);
  return committee ? `${name} (${localize(committee.name, lang, lang)})` : name;
}

export type TestPerson = {
  id: string;
  key: string;
  kind: "author" | "reviewer";
  /** A test reviewer's committee; null for a test author. */
  committee: Committee | null;
  name: string;
  email: string;
};

type PersonRow = typeof people.$inferSelect;

/**
 * Every row that is a test person of the conference, whatever its key says now: also a test
 * reviewer whose committee the conference no longer has. What is kept for them and what a
 * reset removes are read from these, so the two agree. In the order of their ids, which is
 * the order the reset writes to them in: two resets at once take those rows in one order.
 */
const testRows = (db: Db, conference: ConferenceRow): Promise<PersonRow[]> =>
  db
    .select()
    .from(people)
    .where(eq(people.testOfConferenceId, conference.id))
    .orderBy(asc(people.id));

/** The keys of the test people a conference has as it is configured now, in their order. */
function wantedKeys(conference: ConferenceRow): string[] {
  return [
    ...Array.from({ length: TEST_AUTHORS }, (_, i) => testAuthorKey(i + 1)),
    ...conference.config.reviewPools.flatMap((pool) =>
      Array.from({ length: TEST_REVIEWERS }, (_, i) => testReviewerKey(i + 1, pool.key)),
    ),
  ];
}

/**
 * The conference's test people, as they are now: the authors first, then the reviewers by
 * committee in the configuration's order. None until a chair has opened their page. A test
 * reviewer whose committee the conference no longer has is not among them: it reviews for
 * nobody, and goes when the command line removes the test people.
 */
export async function listTestPeople(db: Db, conference: ConferenceRow): Promise<TestPerson[]> {
  const rows = new Map((await testRows(db, conference)).map((row) => [row.testKey ?? "", row]));
  return wantedKeys(conference).flatMap((key) => {
    const row = rows.get(key);
    const parsed = parseTestKey(key);
    if (!row || !parsed) return [];
    return [
      {
        id: row.id,
        key,
        kind: parsed.kind,
        committee: parsed.kind === "reviewer" ? committeeOf(conference, parsed.pool) : null,
        name: row.displayName ?? firstName(conference, key),
        email: row.email,
      },
    ];
  });
}

/**
 * The conference's test reviewers, as the policy's record of who reviews what takes them
 * (loadReviewersRecord in services/assignments.ts): each with the one committee it reviews
 * for.
 */
export async function testReviewers(
  db: Db,
  conference: ConferenceRow,
): Promise<{ personId: string; scope: string[]; test: true }[]> {
  return (await listTestPeople(db, conference)).flatMap((p) =>
    p.kind === "reviewer" && p.committee
      ? [{ personId: p.id, scope: [p.committee.key], test: true as const }]
      : [],
  );
}

/**
 * The conference's test people, made if they are not there yet: two test authors, and two
 * test reviewers for each review committee. They come into being when a chair first opens
 * their page, not at a migration; those of a committee that was added since are made at the
 * next visit. A row that is there is left as it is.
 *
 * Making them is on record: one audit row, in the transaction that makes them, with the chair
 * who opened the page as its actor and how many it made. A visit that makes nobody writes
 * none. Two chairs who open the page at once make each person once (the address is unique:
 * the second waits for the first, and then makes nobody), so there is one row; were one of
 * them to make only some, each row would count what its own request made, and the rows add up
 * to the people there are.
 */
export async function ensureTestPeople(
  db: Db,
  conference: ConferenceRow,
  by: PersonViewer | "system",
): Promise<TestPerson[]> {
  const there = new Set((await listTestPeople(db, conference)).map((p) => p.key));
  const missing = wantedKeys(conference).filter((k) => !there.has(k));
  if (missing.length === 0) return listTestPeople(db, conference);
  await db.transaction(async (txRaw) => {
    const tx = txRaw as unknown as Db;
    const made: string[] = [];
    for (const key of missing) {
      const [row] = await tx
        .insert(people)
        .values({
          email: testAddress(conference.slug, key),
          displayName: firstName(conference, key),
          testOfConferenceId: conference.id,
          testKey: key,
        })
        .onConflictDoNothing({ target: people.email })
        .returning({ id: people.id });
      if (row) made.push(key);
    }
    if (made.length > 0) {
      await audit(tx, by, {
        action: "test_people.created",
        conferenceId: conference.id,
        targetType: "conference",
        targetId: conference.id,
        details: { count: made.length, keys: made },
      });
    }
  });
  return listTestPeople(db, conference);
}

/** Whether an address is a test person's of this very conference. */
export async function isTestPersonOf(
  db: Db,
  email: string,
  conferenceId: string,
): Promise<boolean> {
  const address = normalizeEmail(email);
  if (!isTestAddress(address)) return false;
  const [row] = await db
    .select({ id: people.id })
    .from(people)
    .where(and(eq(people.email, address), eq(people.testOfConferenceId, conferenceId)));
  return row !== undefined;
}

/** How much test data the conference holds: what a reset would remove. */
export async function testDataCounts(db: Db, conference: ConferenceRow) {
  const addresses = (await testRows(db, conference)).map((p) => p.email);
  const [proposals] = await db
    .select({ n: count() })
    .from(submissions)
    .where(and(eq(submissions.conferenceId, conference.id), eq(submissions.test, true)));
  const [mail] = addresses.length
    ? await db.select({ n: count() }).from(outbox).where(inArray(outbox.toEmail, addresses))
    : [{ n: 0 }];
  return { proposals: proposals?.n ?? 0, mail: mail?.n ?? 0 };
}

export const KEPT_MAIL_PAGE = 20;

/**
 * The mail kept for the conference's test people, newest first, a page at a time: exactly
 * what each would have been sent, which is what a real author gets. It was never handed to
 * the mail system, so it is as it was written, the links in it too.
 */
export async function keptMail(db: Db, conference: ConferenceRow, offset: number) {
  // Mail to every test person there is, as the reset removes it: also to a test reviewer
  // whose committee is gone since, by the name it had.
  const testPeople = await testRows(db, conference);
  const names = new Map(
    testPeople.map((p) => [p.email, p.displayName ?? firstName(conference, p.testKey ?? "")]),
  );
  if (testPeople.length === 0) return { items: [], total: 0, nextOffset: null };
  const to = inArray(outbox.toEmail, [...names.keys()]);
  const [all] = await db.select({ n: count() }).from(outbox).where(to);
  const rows = await db
    .select()
    .from(outbox)
    .where(to)
    .orderBy(desc(outbox.createdAt), desc(outbox.id))
    .limit(KEPT_MAIL_PAGE)
    .offset(offset);
  const total = all?.n ?? 0;
  return {
    items: rows.map((m) => ({
      id: m.id,
      to: m.toEmail,
      toName: names.get(m.toEmail) ?? null,
      kind: m.kind,
      subject: m.subject,
      text: m.bodyText,
      at: m.createdAt.toISOString(),
    })),
    total,
    nextOffset: offset + rows.length < total ? offset + rows.length : null,
  };
}

/**
 * Remove the conference's test data, in one step: every test proposal with all that hangs on
 * it, and the mail kept for its test people. What hangs on a test proposal goes with its row,
 * each by its foreign key: its people, its test reviewers' assignments and the record of
 * those released, their reviews (sent ones and drafts), a conflict one of them declared with
 * it, and the notices waiting about it. The test people stay, as they began: their profiles
 * are cleared, what they agreed to is forgotten, and their choices about emails are the
 * defaults again. With `people`, they go too (the command line's, before the app is rolled
 * back to a version that would take them for real).
 *
 * It keeps to the one lock order (services/roles.ts): first the rows of what it changes,
 * every test proposal's, for update and in the order of their ids, as the sending of the
 * decisions takes its rows; and no other submission's row afterwards. Every write to a
 * proposal begins by taking that proposal's row, so a test author's write runs wholly before
 * this (and what it wrote is removed) or wholly after it (and finds the proposal gone). Two
 * resets ask for the same rows in the same order: the second waits, and then finds nothing.
 * A test proposal started at the very moment of a reset has no row yet for it to take, and
 * may outlive it; the counts say what was removed. (It was first written to take the
 * conference's row, which comes later in that order: a test author's write and a reset then
 * waited for each other, and the Postgres test below caught it.)
 * `by` is whoever asked, for the audit log: one row, with counts.
 */
export async function resetTestData(
  db: Db,
  conference: ConferenceRow,
  by: PersonViewer | "system",
  opts: {
    people?: boolean;
    /** Where proposals' files are kept: a test proposal's leave the disk a day later. */
    files?: FileStore | null;
    now?: Date;
  } = {},
): Promise<{ proposals: number; mail: number; people: number }> {
  return db.transaction(async (txRaw) => {
    const tx = txRaw as unknown as Db;
    const rows = await tx
      .select({ id: submissions.id })
      .from(submissions)
      .where(and(eq(submissions.conferenceId, conference.id), eq(submissions.test, true)))
      .orderBy(asc(submissions.id))
      .for("update");
    // The test proposals' files (spec 05, §1.5): their rows go with the proposals below, and
    // the files themselves a day later, as for any proposal that is removed.
    await letGoFilesOf(
      tx,
      opts.files ?? null,
      rows.map((r) => r.id),
      opts.now ?? new Date(),
    );
    const gone = rows.length
      ? await tx
          .delete(submissions)
          .where(
            and(
              eq(submissions.test, true),
              inArray(
                submissions.id,
                rows.map((r) => r.id),
              ),
            ),
          )
          .returning({ id: submissions.id })
      : [];
    // Whoever asked is one of the conference's chairs still, read again under the roles lock
    // (stillChair, services/roles.ts), which comes after the rows above in the lock order.
    if (by !== "system") await stillChair(tx, by, conference.id);
    // Every row that is a test person here, also one whose committee is gone since.
    const testPeople = await testRows(tx, conference);
    const ids = testPeople.map((p) => p.id);
    // The ledger of the day's invitations names a proposal without a foreign key, on purpose:
    // deleting a real draft must not hand back anyone's budget. So nothing removes its rows
    // with a test proposal, and they are removed here: the rows that name one of the proposals
    // removed above, and the rows that a test person of the conference sent or was sent.
    // Every invitation of a test proposal is from a test person to a test person and no real
    // proposal has either, so the second is the first again, and also the rows of test
    // drafts that were deleted before this, which no proposal's id would find. The real
    // ledger is not touched.
    const named = [
      ...(rows.length
        ? [
            inArray(
              invitationSends.submissionId,
              rows.map((r) => r.id),
            ),
          ]
        : []),
      ...(ids.length
        ? [
            inArray(invitationSends.ownerPersonId, ids),
            inArray(invitationSends.recipientPersonId, ids),
          ]
        : []),
    ];
    if (named.length) await tx.delete(invitationSends).where(or(...named));
    const mail = ids.length
      ? await tx
          .delete(outbox)
          .where(
            inArray(
              outbox.toEmail,
              testPeople.map((p) => p.email),
            ),
          )
          .returning({ id: outbox.id })
      : [];
    let removed = 0;
    if (ids.length && opts.people) {
      // A session that is acting as one of them stops, as the person is gone: on record,
      // with whose session it was.
      const acting = await tx
        .update(sessions)
        .set({ actingAsPersonId: null })
        .where(inArray(sessions.actingAsPersonId, ids))
        .returning({ personId: sessions.personId });
      for (const session of acting) {
        await audit(tx, "system", {
          action: "test_person.acting_ended",
          conferenceId: conference.id,
          targetType: "person",
          targetId: session.personId,
          details: { reason: "test_person_removed" },
        });
      }
      removed = (
        await tx.delete(people).where(inArray(people.id, ids)).returning({ id: people.id })
      ).length;
    } else if (ids.length) {
      await tx.delete(agreementAcks).where(inArray(agreementAcks.personId, ids));
      // A test reviewer's choices about emails go back to what everyone begins with.
      await tx.delete(notificationChoices).where(inArray(notificationChoices.personId, ids));
      for (const p of testPeople) {
        await tx
          .update(people)
          .set({
            displayName: firstName(conference, p.testKey ?? ""),
            orcid: null,
            affiliation: null,
            country: null,
            languages: [],
            bios: {},
            pronouns: null,
          })
          .where(eq(people.id, p.id));
      }
    }
    const counts = { proposals: gone.length, mail: mail.length, people: removed };
    await audit(tx, by, {
      action: "test_data.reset",
      conferenceId: conference.id,
      targetType: "conference",
      targetId: conference.id,
      details: counts,
    });
    return counts;
  });
}
