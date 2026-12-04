import { conferences } from "@elochair/schema";
import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { openDatabase } from "./db/client";
import { makeDeps } from "./deps";
import { loadEnv } from "./env";
import {
  seedCallPage,
  seedChairReviews,
  seedDecisionsRoom,
  seedFilesRoom,
  seedOpenCall,
  seedPhaseRoom,
  seedSandbox,
  seedTestRoom,
} from "./fixtures";
import { deliverPending } from "./mail";
import {
  createConferenceIfMissing,
  fillSiteLanguages,
  getConference,
  markReviewBegun,
} from "./repo";
import { moveOverEntries } from "./services/entries";
import { openFileStore } from "./services/fileStore";
import { recordMissingHashes } from "./services/files";
import { runNotifications } from "./services/notifications";
import { copyConference, NotCopied } from "./services/practice";

const env = loadEnv();
// Where the files people add to proposals are kept (spec 05, §1.5). A directory that was
// asked for and cannot be used stops the server here, before it serves anything, with the
// reason: a server that looked well and lost every upload would be worse. With none asked
// for the server runs without files, and says so once.
// On a development machine that keeps its database in .data, the files go beside it.
const filesDir =
  env.FILES_DIR ??
  (env.NODE_ENV === "development" && !env.DATABASE_URL ? ".data/files" : undefined);
const opened = filesDir
  ? openFileStore(filesDir, {
      maxTotalMegabytes: env.FILES_MAX_TOTAL_MB,
      minFreeMegabytes: env.FILES_MIN_FREE_MB,
    })
  : null;
await opened?.check();
const files = opened?.store ?? null;
if (!files) {
  console.log(
    "FILES_DIR is not set: this server keeps no files. A files field on a form will refuse every upload until it is (deploy/README.md).",
  );
}
const dataDir = env.DATA_DIR ?? (env.DATABASE_URL ? undefined : ".data/pglite");
const database = openDatabase({
  url: env.DATABASE_URL,
  dataDir,
  migrationsDir: env.MIGRATIONS_DIR,
});
if (env.MIGRATE_ON_START || !env.DATABASE_URL) await database.migrate();
// A conference that is in review, or past it, and was never marked as having been (it got
// there before the mark existed, or under an earlier version of the app) is marked now, before
// any request is served: the guard on the review form's settings decides by the mark.
await markReviewBegun(database.db, new Date());
// What a proposal holds about its people (spec 05, §1.4): whoever is on a proposal without an
// entry gets one, and an entry left for someone who declined goes. On a database this version
// has always run on there is nothing to do; after a roll-back to a version from before the
// entries, this puts right what that version left (services/entries.ts).
await moveOverEntries(database.db);
// The language each person uses the site in, which their mail follows: whoever has none
// remembered (they last signed in under a version from before it was kept) gets the language of
// the sign-in email they last used, or of the latest invitation to them (repo.ts).
await fillSiteLanguages(database.db);
// A file's row holds the SHA-256 of what was stored, which the backups hold their copies to.
// A row from before that was recorded, or written by a version from before it, gets its own
// now, from the file on the disk: once, since a recorded one is never written again. A
// picture that is not there keeps none, and is said here (services/files.ts).
if (files) {
  await recordMissingHashes(database.db, files)
    .then(({ recorded, lacking }) => {
      if (recorded > 0) console.log(`files: recorded the SHA-256 of ${recorded} stored before`);
      if (lacking.length > 0) {
        console.error(
          `files: ${lacking.length} that a proposal holds are not in ${files.dir} or cannot be read, ${lacking[0]} for one: no SHA-256 was recorded for them, and a backup will fail on them and say so`,
        );
      }
    })
    .catch((err) =>
      console.error("files: the SHA-256 of files stored before was not recorded", err),
    );
}

if (env.SEED_ON_START) {
  await createConferenceIfMissing(database.db, conferences.elo2026, "archived");
  await createConferenceIfMissing(database.db, conferences.elo2027, "draft");
  if (!(await getConference(database.db, "sandbox"))) await seedSandbox(database.db);
  // The sandbox stays in review, where its reviewers write. A phase is moved in this one.
  if (!(await getConference(database.db, "phase-room"))) {
    await seedPhaseRoom(database.db, { chairEmails: ["chair@example.org"] });
  }
  // Test users are tried in a conference of their own, which nothing else reads.
  if (!(await getConference(database.db, "test-room"))) {
    await seedTestRoom(database.db, { chairEmails: ["chair@example.org"] });
  }
  // Pictures on a proposal are tried in a conference of its own, whose made-up formats ask
  // for them (spec 05, §1.5): only where this server keeps files at all.
  if (files && !(await getConference(database.db, "files-room"))) {
    await seedFilesRoom(database.db, { chairEmails: ["chair@example.org"] });
  }
  // A chair may also review: a small conference where the sandbox's chair does.
  if (!(await getConference(database.db, "chair-reviews"))) {
    await seedChairReviews(database.db, { chairEmail: "chair@example.org" });
  }
  // Decisions are recorded and sent in a conference of their own, past its review.
  if (!(await getConference(database.db, "decisions-room"))) {
    await seedDecisionsRoom(database.db, { chairEmail: "chair@example.org" });
  }
  await seedOpenCall(database.db, {
    now: new Date(),
    chairEmails: ["chair@example.org", "admin@example.org"],
  });
  // A practice conference (spec 07): the open test call's hidden copy, made as the command
  // makes one, and brought up to date with it at every start (the call's dates move with
  // the day). What someone tried in it meanwhile may keep it from being brought up to date:
  // it is then left as it is, and the log says why.
  await copyConference(database.db, files, {
    from: "elo2027-open",
    to: "elo2027-open-practice",
    alias: "practice",
    now: new Date(),
    by: "seed",
  }).catch((err: unknown) => {
    if (!(err instanceof NotCopied)) throw err;
    console.error(err.message);
  });
  // A conference whose own page is ELO 2027's call (spec 06), with its pictures: only where
  // this server keeps files. Made once: what a chair then does to its page stays.
  // The seeded admin runs it, and not the seeded chair: the browser tests count the
  // conferences that chair has a role at.
  if (files && !(await getConference(database.db, "elo2027-page"))) {
    await seedCallPage(database.db, files, { now: new Date(), chairEmails: ["admin@example.org"] });
  }
  console.log(
    "seeded elo2026, elo2027, the synthetic sandbox, an empty conference in review (phase-room), a small one whose chair also reviews (chair-reviews), a small one whose decisions are being made (decisions-room) an open test call (elo2027-open) and its practice copy (elo2027-open-practice); sign in as chair@example.org",
  );
}

const deps = makeDeps(database.db, env, { files });
// Files whose rows are gone leave the disk a day later (services/fileStore.ts): once now,
// before anything is served, and then every hour. Safe to run beside uploads, and twice.
const sweepFiles = () =>
  files
    ?.sweep(database.db, deps.now())
    .then(({ removed }) => {
      if (removed > 0) console.log(`files: removed ${removed} that no proposal holds any more`);
    })
    .catch((err) => console.error("files: the sweep failed", err));
await sweepFiles();
const filesTimer = setInterval(sweepFiles, 60 * 60 * 1000);
const publicServer = serve({
  fetch: createApp(deps, "public").fetch,
  hostname: env.PUBLIC_HOST,
  port: env.PUBLIC_PORT,
});
const internalServer = serve({
  fetch: createApp(deps, "internal").fetch,
  hostname: env.INTERNAL_HOST,
  port: env.INTERNAL_PORT,
});
console.log(`ELOchair public listener   http://${env.PUBLIC_HOST}:${env.PUBLIC_PORT}`);
console.log(
  `ELOchair internal listener http://${env.INTERNAL_HOST}:${env.INTERNAL_PORT} (tier C agents only)`,
);

// Every half minute: first the emails of the review phase are made of what has happened (spec
// 03, §1.7: decided by each person's choice, and safe to run as often as one likes), then
// whatever is in the outbox is delivered. A failure of the first does not hold up the second.
const mailTimer = setInterval(() => {
  runNotifications(deps)
    .catch((err) => console.error("notifications failed", err))
    .then(() => deliverPending(deps.db, deps.mail))
    .catch((err) => console.error("mail delivery failed", err));
}, 30_000);

async function shutdown() {
  clearInterval(mailTimer);
  clearInterval(filesTimer);
  publicServer.close();
  internalServer.close();
  await database.close();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
