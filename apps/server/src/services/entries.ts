import { and, eq, type SQL, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { contributionEntries } from "../db/schema";

/*
 * What a proposal holds about each of its people (spec 05, §1.4): the rows of
 * `contribution_entries`. A row is there while its person is on the proposal, invited or
 * confirmed. Who may read one and who may save one is packages/policy's to say; this file
 * only keeps the rows.
 *
 * WHERE AN ENTRY STARTS has one definition, `giveEntries`, in the database's own words:
 * - someone who is confirmed and has no entry gets their profile's name and affiliation, and
 *   one bio of their profile's: the one in the proposal's language, or else in the conference's
 *   main language, or else the first there is by the language's code;
 * - someone who is invited and has no entry gets what the owner typed when inviting, and
 *   nothing of their profile.
 * It is asked at three moments, and gives the same answer at each:
 * - when a proposal is started, for its owner (confirmed from the first moment): "the owner's
 *   from their profile";
 * - when someone is invited: "from what the owner typed";
 * - when the server starts (`moveOverEntries`), for whoever has none. On the day this table
 *   came, the migration did the same for everyone there was (its own copy of the statement, in
 *   0014_entries_moved_over.sql): each entry began as what the proposal showed that day, the
 *   profile for someone who had confirmed and what was typed for someone invited. After a
 *   roll-back to a version from before the table, it is whoever that version added.
 * Someone who was invited under this version and then confirms keeps the entry they had: a
 * confirmation moves nothing of a profile into a proposal, except a name where the owner typed
 * none (`nameWhoConfirmed`).
 */

/** Spaces, tabs and line breaks: what is taken off the ends of a bio. */
const BLANK = sql.raw(`E' \\t\\n\\r'`);

/** Which proposals: one, a conference's, or (named neither) every one there is. */
type Only = { submissionId: string } | { conferenceId: string };

/**
 * Give an entry to everyone on a proposal who has none (see above). Run it in the transaction
 * that puts someone on a proposal, with that proposal named; a seed names its conference;
 * without either it looks at every proposal there is. Whoever has an entry keeps it untouched.
 */
export async function giveEntries(db: Db, only?: Only): Promise<void> {
  const narrowed: SQL = !only
    ? sql``
    : "submissionId" in only
      ? sql`and c."submission_id" = ${only.submissionId}`
      : sql`and s."conference_id" = ${only.conferenceId}`;
  await db.execute(sql`
    insert into "contribution_entries" ("submission_id", "person_id", "name", "affiliation", "bio")
    select c."submission_id", c."person_id",
      case when c."status" = 'confirmed'
        then nullif(btrim(p."display_name"), '')
        else nullif(btrim(c."invited_name"), '') end,
      case when c."status" = 'confirmed'
        then nullif(btrim(p."affiliation"), '')
        else nullif(btrim(c."invited_affiliation"), '') end,
      case when c."status" = 'confirmed' and jsonb_typeof(p."bios") = 'object' then coalesce(
        nullif(btrim(p."bios" ->> s."language", ${BLANK}), ''),
        nullif(btrim(p."bios" ->> (k."config" ->> 'defaultLanguage'), ${BLANK}), ''),
        (select btrim(b."value", ${BLANK}) from jsonb_each_text(p."bios") as b
          where btrim(b."value", ${BLANK}) <> '' order by b."key" limit 1)
      ) end
    from "contributions" c
    join "people" p on p."id" = c."person_id"
    join "submissions" s on s."id" = c."submission_id"
    join "conferences" k on k."id" = s."conference_id"
    where c."status" <> 'declined' ${narrowed}
      and not exists (
        select 1 from "contribution_entries" e
        where e."submission_id" = c."submission_id" and e."person_id" = c."person_id"
      )
    on conflict do nothing
  `);
}

/**
 * Someone who was invited and has confirmed, and whose entry has no name (the owner typed
 * none), gets the name of their own profile: the one they confirmed under, which confirming
 * asks for where the profile has none. Without it a proposal would hold a person nobody can
 * name, and a submitted one would stop being valid at the moment an invitation is confirmed.
 * An entry that has a name keeps it: what the owner typed stands until the owner or that
 * person changes it. The owner's own entry is not touched: its name is the owner's to type.
 */
export async function nameWhoConfirmed(
  db: Db,
  only?: { submissionId: string; personId: string },
): Promise<void> {
  await db.execute(sql`
    update "contribution_entries" e
    set "name" = nullif(btrim(p."display_name"), '')
    from "contributions" c
    join "people" p on p."id" = c."person_id"
    where c."submission_id" = e."submission_id" and c."person_id" = e."person_id"
      and c."status" = 'confirmed' and c."invited_email" is not null
      and nullif(btrim(e."name"), '') is null
      and nullif(btrim(p."display_name"), '') is not null
      ${only ? sql`and e."submission_id" = ${only.submissionId} and e."person_id" = ${only.personId}` : sql``}
  `);
}

/**
 * When someone declines or leaves, their entry goes: their bio and their link with it, and
 * whatever was corrected of their name. What the owner typed when inviting stays on their row
 * of `contributions`, which is what the chairs are shown of them, as before.
 */
export async function dropEntry(tx: Db, submissionId: string, personId: string): Promise<void> {
  await tx
    .delete(contributionEntries)
    .where(
      and(
        eq(contributionEntries.submissionId, submissionId),
        eq(contributionEntries.personId, personId),
      ),
    );
}

/**
 * At the start of the server, before any request is served: what a version of the app from
 * before the entries left behind is put right. That version knows nothing of them, so
 * - someone it put on a proposal has no entry, and gets one now (giveEntries: what that
 *   version showed of them, which is what moving over means);
 * - someone who confirmed under it may have an entry without a name, and gets their own;
 * - someone who declined or left under it still has their entry, which goes now.
 * On a database this version has always run on, all three find nothing to do.
 */
export async function moveOverEntries(db: Db): Promise<void> {
  await db.execute(sql`
    delete from "contribution_entries" e
    using "contributions" c
    where c."submission_id" = e."submission_id" and c."person_id" = e."person_id"
      and c."status" = 'declined'
  `);
  await giveEntries(db);
  await nameWhoConfirmed(db);
}
