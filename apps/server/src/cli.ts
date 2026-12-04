import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import type { Tier } from "@elochair/policy";
import {
  ConferenceConfig,
  ConferencePhase,
  ConferenceRole,
  conferencePages,
  conferences,
  findType,
  isTestAddress,
  localize,
} from "@elochair/schema";
import { eq } from "drizzle-orm";
import { ZodError } from "zod";
import { audit } from "./audit";
import { type Db, openDatabase } from "./db/client";
import { apiTokens, conferences as conferenceTable, people } from "./db/schema";
import { type Env, loadEnv } from "./env";
import { seedSandbox } from "./fixtures";
import { PAGE_ASSETS_DIR } from "./pageAssets";
import {
  createApiToken,
  createConferenceIfMissing,
  findOrCreatePerson,
  getConference,
  grantRole,
  loadSubmissionRecords,
  lockAddresses,
  lockConference,
  movePhase,
  type PhaseMoveResult,
  revokeApiToken,
  saveConference,
} from "./repo";
import { everAssigned } from "./services/assignments";
import { type FileStore, openFileStore } from "./services/fileStore";
import { checkFiles } from "./services/files";
import { loadPageSeed, PageNotLoaded } from "./services/pageSeed";
import { copyConference, NotCopied } from "./services/practice";
import { fieldsRevealed, submittedWorkGains } from "./services/settings";
import { resetTestData } from "./services/testPeople";
import { addWorkMetadata, NotAdded } from "./services/works";

const HELP = `ELOchair command line. Usage: npm run cli -- <command> [options]

  migrate                                   apply database migrations
  seed [--sandbox] [--force]                add the ELO 2026 and ELO 2027 configurations if
                                            missing; --force replaces them and resets their
                                            phases (development only: refused in production);
                                            --sandbox also loads synthetic test data
  import-config <file.json> [--phase P [--force --reason TEXT]] [--slug S] [--window OPEN/CLOSE]
                                            create or replace a conference from a JSON config;
                                            an existing conference's phase moves forward only
                                            unless forced with a reason; --slug and --window
                                            (ISO times) make a dry-run copy; refused, whatever
                                            the flags, if a submitted proposal would get a
                                            problem it does not have now
  set-phase <slug> <phase> [--force --reason TEXT]
                                            move a conference to a phase (forward only unless
                                            forced with a reason)
  export-config <slug>                      print a conference's configuration as JSON
  reset-test-data <slug>                    remove a conference's test proposals, the mail kept
                                            for its test people, and the test people (run it
                                            before rolling the app back a version)
  load-page <slug> [--page NAME] [--publish] [--overwrite]
                                            load the page the repository holds for a conference
                                            (its call, as sections, with its pictures) into
                                            that conference, and touch nothing else of it;
                                            NAME is the page's name where it is not the slug
                                            (pages: ${Object.keys(conferencePages).join(", ")}); without --publish
                                            only the draft is written, and a chair publishes
                                            it; a page the chairs have changed since the last
                                            load is left alone unless --overwrite is given
  copy-conference <from> <to> [--alias NAME] [--title "TEXT"]
                                            make <to> as a PRACTICE conference of <from>: a
                                            hidden copy with <from>'s configuration, phase,
                                            page and look, chaired by <from>'s chairs, that
                                            says on every screen and in every email that it
                                            is not the real one; nothing anyone sent to <from>
                                            is copied. Where <to> is a practice conference of
                                            <from> already, its configuration, page and look
                                            are brought up to date and nothing else is
                                            changed. --alias gives it a short address, --title
                                            a title (else <from>'s, with "(practice)")
  add-work-metadata <slug> [--formats a,b]  add to some of a conference's formats (exhibition
                                            and performance unless told otherwise) the
                                            questions "About the work", after The NEXT's
                                            schema, and the roles for what each person did:
                                            every question the format does not have yet, and
                                            the roles where it lists none; nothing else of
                                            the conference is touched
  check-files                               read every file people added to proposals, and
                                            every picture of a conference's page, back from the
                                            disk and hold it to the SHA-256 in its row; says
                                            what is missing or changed, and changes nothing
  site-admin <email>                        make someone a site administrator
  grant <email> <slug> <role> [--scope a,b] roles: ${ConferenceRole.options.join(", ")}
  create-token <email> <slug> --tier M|C --name NAME [--days N]
                                            agent token for a chair (printed once)
  list-tokens <slug>                        list agent tokens (never the secrets)
  revoke-token <token-id>                   revoke an agent token

Uses DATABASE_URL, or the development PGlite database in .data/pglite (stop the dev server first).`;

/** What a command needs from its surroundings; tests pass an in-memory database. */
export type CliContext = {
  db: Db;
  env: Pick<Env, "NODE_ENV" | "FILES_DIR"> &
    Partial<Pick<Env, "FILES_MAX_TOTAL_MB" | "FILES_MIN_FREE_MB">>;
  /** Where the pictures of the repository's pages are, where it is not PAGE_ASSETS_DIR. */
  pageAssets?: string;
  migrate: () => Promise<void>;
  /** Who ran the command, for the audit log. */
  user?: string;
  now?: () => Date;
  out?: Pick<Console, "log" | "error" | "table">;
};

/** A refusal or usage error: printed, and the command exits with status 1. */
class CliFailure extends Error {}
function fail(message: string): never {
  throw new CliFailure(message);
}

function phaseArg(value: string): ConferencePhase {
  const parsed = ConferencePhase.safeParse(value);
  if (!parsed.success)
    fail(`unknown phase "${value}"; phases: ${ConferencePhase.options.join(", ")}`);
  return parsed.data;
}

/**
 * The id and phase of a stored conference, without parsing its config. For commands that
 * replace the config: one stored under an older schema, which no longer parses, can still be
 * replaced.
 */
async function storedPhase(db: Db, slug: string): Promise<{ id: string; phase: string } | null> {
  const [row] = await db
    .select({ id: conferenceTable.id, phase: conferenceTable.phase })
    .from(conferenceTable)
    .where(eq(conferenceTable.slug, slug));
  return row ?? null;
}

/** Why a phase move was refused, in words. */
function phaseRefusal(slug: string, to: string, result: Exclude<PhaseMoveResult, { ok: true }>) {
  if (result.code === "not_found") return `no conference "${slug}"`;
  if (result.code === "stale") return `${slug} changed phase meanwhile; run the command again`;
  return `${slug} is in ${result.from}: moving it to ${to} is not a forward move and needs --force and --reason`;
}

/**
 * Submitted work stays valid (spec 02, §1.9): why a configuration is not imported, where it
 * would leave proposals that were sent in with a problem they do not have now. One line for each
 * format, with how many proposals and which problems, by their codes; no proposal is named.
 */
function submittedWorkRefusal(
  slug: string,
  stored: ConferenceConfig,
  blocked: ReturnType<typeof submittedWorkGains>["blocked"],
): string {
  const byFormat = new Map<string, { n: number; codes: Map<string, number> }>();
  for (const { record, codes } of blocked) {
    const key = record.submission.typeKey;
    const format = byFormat.get(key) ?? { n: 0, codes: new Map<string, number>() };
    format.n += 1;
    for (const code of codes) format.codes.set(code, (format.codes.get(code) ?? 0) + 1);
    byFormat.set(key, format);
  }
  const proposals = (n: number) => `${n} submitted ${n === 1 ? "proposal" : "proposals"}`;
  const lines = [...byFormat].map(([key, format]) => {
    const type = findType(stored, key);
    const name = type ? ` (${localize(type.name, stored.defaultLanguage)})` : "";
    const codes = [...format.codes]
      .sort(([a], [b]) => a.localeCompare(b, "en"))
      .map(([code, n]) => `${code}: ${n}`)
      .join(", ");
    return `  format ${key}${name}: ${proposals(format.n)} (${codes})`;
  });
  const lead = blocked.some((b) => b.codes.includes("no_lead"))
    ? [
        "  no_lead: the format would have a lead's role (its list of roles has one, or it has no list), and these proposals have no lead.",
      ]
    : [];
  return [
    `${slug} was not imported: ${proposals(blocked.length)} would get a problem ${blocked.length === 1 ? "it does" : "they do"} not have now, and submitted work stays valid. Nothing was changed.`,
    ...lines,
    ...lead,
    "No flag overrides this: change the configuration so that submitted work stays valid.",
  ].join("\n");
}

/**
 * Why a configuration is not imported, where it would show anonymized reviewers a field that
 * was kept from them (fieldsRevealed): each field by its path, and the one way that is open.
 */
function fieldsRevealedRefusal(slug: string, issues: ReturnType<typeof fieldsRevealed>): string {
  const n = issues.length;
  return [
    `${slug} was not imported: it marks ${n === 1 ? "a field" : `${n} fields`} as no longer identifying, in a format that is reviewed anonymized and has proposals that were given a reviewer. Nothing was changed.`,
    ...issues.map((i) => `  ${i.path}`),
    "What authors wrote or added there was kept from reviewers, and would be shown to them at once.",
    "No flag overrides this once a reviewer has been assigned. To show reviewers something more, add a new field that is not identifying: it holds nothing yet, and its form tells authors that reviewers will see it.",
  ].join("\n");
}

function parseCli(argv: string[]) {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      sandbox: { type: "boolean" },
      force: { type: "boolean" },
      phase: { type: "string" },
      slug: { type: "string" },
      window: { type: "string" },
      reason: { type: "string" },
      scope: { type: "string" },
      page: { type: "string" },
      alias: { type: "string" },
      formats: { type: "string" },
      title: { type: "string" },
      publish: { type: "boolean" },
      overwrite: { type: "boolean" },
      tier: { type: "string" },
      name: { type: "string" },
      days: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, ...args] = positionals;
  return { command, args, values, help: !command || Boolean(values.help) };
}

/** Run one command line (without the program name). Returns the exit status. */
export async function runCli(argv: string[], ctx: CliContext): Promise<number> {
  const parsed = parseCli(argv);
  if (parsed.help) {
    (ctx.out ?? console).log(HELP);
    return parsed.command ? 0 : 1;
  }
  return runCommand(parsed, ctx);
}

async function runCommand(
  { command, args, values }: ReturnType<typeof parseCli>,
  ctx: CliContext,
): Promise<number> {
  const out = ctx.out ?? console;
  const now = ctx.now ?? (() => new Date());
  const by = ctx.user ?? "unknown";
  const { db } = ctx;
  const arg = (i: number, name: string) => args[i] ?? fail(`missing <${name}>\n\n${HELP}`);
  const conferenceOrFail = async (slug: string) =>
    (await getConference(db, slug)) ?? fail(`no conference "${slug}"`);
  /**
   * The person a role or the site's administration is given to. Never a test person (spec
   * 04): those are a conference's own, hold no role, and are no person to anyone else.
   */
  const realPerson = async (email: string) => {
    if (isTestAddress(email)) fail(`${email} is a test person's address: it cannot hold a role`);
    return findOrCreatePerson(db, email);
  };
  const forced = Boolean(values.force);
  const reason = values.reason?.trim() || undefined;
  /** Where proposals' files are kept, as the server has it (FILES_DIR), or null without one. */
  const fileStore = (): FileStore | null =>
    ctx.env.FILES_DIR
      ? openFileStore(ctx.env.FILES_DIR, {
          // What the server may hold and must keep free, where its settings say (they are
          // the defaults otherwise): a command that stores files is held to them too.
          ...(ctx.env.FILES_MAX_TOTAL_MB === undefined
            ? {}
            : { maxTotalMegabytes: ctx.env.FILES_MAX_TOTAL_MB }),
          ...(ctx.env.FILES_MIN_FREE_MB === undefined
            ? {}
            : { minFreeMegabytes: ctx.env.FILES_MIN_FREE_MB }),
        }).store
      : null;

  /** Audit a phase move made by the CLI (inside the move's transaction). */
  const auditPhaseChange = (
    tx: Db,
    conferenceId: string,
    move: { from: string; to: string; forced: boolean; reason?: string },
  ) =>
    audit(tx, "system", {
      action: "conference.phase_changed",
      conferenceId,
      targetType: "conference",
      targetId: conferenceId,
      details: {
        from: move.from,
        to: move.to,
        forced: move.forced,
        by,
        ...(move.reason ? { reason: move.reason } : {}),
      },
    });

  try {
    switch (command) {
      case "migrate":
        await ctx.migrate();
        out.log("migrations applied");
        break;
      case "seed": {
        // --force overwrites the real configurations with the built-in placeholders and resets
        // their phases: a development reset, never something to run against a live conference.
        if (values.force && ctx.env.NODE_ENV === "production") {
          fail(
            "seed --force is for development only: it would replace live configurations and phases. In production use import-config and set-phase.",
          );
        }
        await ctx.migrate();
        for (const [config, phase] of [
          [conferences.elo2026, "archived"],
          [conferences.elo2027, "draft"],
        ] as const) {
          const existing = await storedPhase(db, config.slug);
          if (existing && !values.force) {
            out.log(`${config.slug} already exists; left unchanged (use --force to replace it)`);
            continue;
          }
          if (!existing) {
            const created = await createConferenceIfMissing(db, config, phase);
            if (!created) continue;
            await audit(db, "system", {
              action: "conference.created",
              conferenceId: created.id,
              targetType: "conference",
              targetId: created.id,
              details: { slug: created.slug, phase: created.phase, source: "seed" },
            });
            out.log(`added ${created.slug} (phase ${created.phase})`);
            continue;
          }
          const seedReason = reason ?? "seed --force";
          const saved = await db.transaction(async (txRaw) => {
            const tx = txRaw as unknown as Db;
            // Before the conference's row (movePhase, saveConference): the one lock order.
            await lockAddresses(tx);
            if (existing.phase !== phase) {
              const moved = await movePhase(tx, existing.id, {
                to: phase,
                force: true,
                reason: seedReason,
                now: now(),
              });
              if (!moved.ok) fail(phaseRefusal(config.slug, phase, moved));
              await auditPhaseChange(tx, existing.id, {
                from: moved.from,
                to: phase,
                forced: true,
                reason: seedReason,
              });
            }
            const replaced = await saveConference(tx, config);
            await audit(tx, "system", {
              action: "conference.config_replaced",
              conferenceId: replaced.id,
              targetType: "conference",
              targetId: replaced.id,
              details: { slug: replaced.slug, phase: replaced.phase, source: "seed" },
            });
            return replaced;
          });
          out.log(`replaced ${saved.slug} (phase ${existing.phase} → ${saved.phase})`);
        }
        if (values.sandbox) {
          if (await getConference(db, "sandbox")) {
            out.log("sandbox already exists; left unchanged");
            break;
          }
          const s = await seedSandbox(db);
          out.log(
            `sandbox: ${s.submissionCount} synthetic submissions, ${s.assignmentCount} assignments\n` +
              `  sign in as ${s.chairEmail} (chair), ${s.adminEmail} (admin), or ${s.reviewerEmails[0]} (reviewer)`,
          );
        }
        break;
      }
      case "import-config": {
        const json = JSON.parse(await readFile(arg(0, "file.json"), "utf8"));
        if (values.slug) json.slug = values.slug;
        if (values.window) {
          const [open, close] = values.window.split("/");
          if (
            !open ||
            !close ||
            Number.isNaN(Date.parse(open)) ||
            Number.isNaN(Date.parse(close))
          ) {
            fail(
              "--window must be OPEN/CLOSE as ISO times, e.g. 2026-12-01T00:00:00-05:00/2026-12-15T23:59:00-05:00",
            );
          }
          json.deadlines = { ...json.deadlines, submissionsOpen: open, submissionsClose: close };
        }
        const config = ConferenceConfig.parse(json);
        // A form that asks for files needs somewhere to keep them (spec 05, §1.5): a server
        // that has no such place is not given such a form, and says why. The check also
        // writes a file there and removes it, as the server does when it starts.
        const asksForFiles = config.submissionTypes.flatMap((t) =>
          t.fields.filter((f) => f.kind === "files").map((f) => `${t.key}.${f.key}`),
        );
        if (asksForFiles.length > 0) {
          if (!ctx.env.FILES_DIR) {
            fail(
              `this configuration asks for files (${asksForFiles.join(", ")}), and this server has nowhere to keep them: FILES_DIR is not set. Give the server its files volume first (deploy/README.md, "Files"), then import.`,
            );
          }
          try {
            await openFileStore(ctx.env.FILES_DIR).check();
          } catch (err) {
            fail(err instanceof Error ? err.message : String(err));
          }
        }
        const phase = values.phase === undefined ? undefined : phaseArg(values.phase);
        /** The stored configuration could not be read, so nothing was compared with it. */
        let unread = false;
        const saved = await db.transaction(async (txRaw) => {
          const tx = txRaw as unknown as Db;
          // Before the conference's row is locked below: the one lock order (repo.ts).
          await lockAddresses(tx);
          const existing = await storedPhase(tx, config.slug);
          // Submitted work stays valid, as for a settings save (spec 02, §1.9): checked under
          // the conference's row, which every write to a proposal shares, before anything is
          // moved or written. --force and --reason are about the phase, and do not change this.
          if (existing) {
            let stored: Awaited<ReturnType<typeof lockConference>> = null;
            try {
              stored = await lockConference(tx, existing.id);
            } catch (err) {
              // A configuration stored under an older schema, which no longer reads, can still
              // be replaced: there is nothing to compare the new one with.
              if (!(err instanceof ZodError)) throw err;
              unread = true;
            }
            if (stored) {
              const records = await loadSubmissionRecords(tx, stored);
              const work = submittedWorkGains(records, config);
              if (work.blocked.length > 0) {
                fail(submittedWorkRefusal(config.slug, stored.config, work.blocked));
              }
              // And what was kept from anonymized reviewers stays kept from them, as for a
              // settings save: read under the same row, which an assignment shares.
              const shown = fieldsRevealed(
                stored.config,
                config,
                records,
                await everAssigned(tx, stored.id),
              );
              if (shown.length > 0) fail(fieldsRevealedRefusal(config.slug, shown));
            }
          }
          // A new conference starts in the phase given. An existing one moves like set-phase:
          // forward only unless forced with a reason, checked and audited before the import.
          let moved: { from: string; to: string } | null = null;
          if (existing && phase && phase !== existing.phase) {
            const result = await movePhase(tx, existing.id, {
              to: phase,
              force: forced,
              reason,
              now: now(),
            });
            if (!result.ok) fail(phaseRefusal(config.slug, phase, result));
            moved = { from: result.from, to: phase };
            await auditPhaseChange(tx, existing.id, { ...moved, forced, reason });
          }
          const row = await saveConference(tx, config, existing ? undefined : phase);
          await audit(tx, "system", {
            action: "conference.config_imported",
            conferenceId: row.id,
            targetType: "conference",
            targetId: row.id,
            details: {
              slug: row.slug,
              phase: row.phase,
              created: !existing,
              ...(moved ? { from: moved.from } : {}),
              by,
            },
          });
          return row;
        });
        out.log(`saved ${saved.slug} (phase ${saved.phase})`);
        if (unread) {
          out.log(
            "the stored configuration could not be read: submitted proposals were not checked against the new one",
          );
        }
        break;
      }
      case "set-phase": {
        const k = await conferenceOrFail(arg(0, "slug"));
        const phase = phaseArg(arg(1, "phase"));
        const from = await db.transaction(async (txRaw) => {
          const tx = txRaw as unknown as Db;
          const moved = await movePhase(tx, k.id, { to: phase, force: forced, reason, now: now() });
          if (!moved.ok) fail(phaseRefusal(k.slug, phase, moved));
          await auditPhaseChange(tx, k.id, { from: moved.from, to: phase, forced, reason });
          return moved.from;
        });
        out.log(`${k.slug}: ${from} → ${phase}`);
        break;
      }
      case "export-config": {
        const k = await conferenceOrFail(arg(0, "slug"));
        out.log(JSON.stringify(k.config, null, 2));
        break;
      }
      case "site-admin": {
        const p = await realPerson(arg(0, "email"));
        await db.update(people).set({ siteAdmin: true }).where(eq(people.id, p.id));
        await audit(db, "system", {
          action: "person.site_admin_granted",
          targetType: "person",
          targetId: p.id,
        });
        out.log(`${p.email} is now a site administrator`);
        break;
      }
      case "reset-test-data": {
        // Everything of the conference's test people (spec 04): their proposals, the mail kept
        // for them, and the test people themselves. Run it before rolling the app back to a
        // version that does not know them: that version would take what is left for real.
        const k = await conferenceOrFail(arg(0, "slug"));
        const gone = await resetTestData(db, k, "system", {
          people: true,
          files: fileStore(),
          now: now(),
        });
        out.log(
          `${k.slug}: removed ${gone.proposals} test proposals, ${gone.mail} kept emails and ${gone.people} test people`,
        );
        break;
      }
      case "load-page": {
        // The page the repository holds for a conference, into that conference as it stands
        // (spec 06, §1.9): its configuration, phase, people and proposals are not touched.
        const k = await conferenceOrFail(arg(0, "slug"));
        const name = values.page ?? k.slug;
        const seed =
          conferencePages[name] ??
          fail(
            `the repository holds no page named "${name}"; pages: ${Object.keys(conferencePages).join(", ")}`,
          );
        const store =
          fileStore() ??
          fail("this server keeps no files: FILES_DIR is not set, and a page has pictures");
        const loaded = await loadPageSeed(db, store, k, seed, {
          assets: `${ctx.pageAssets ?? PAGE_ASSETS_DIR}/${name}`,
          publish: Boolean(values.publish),
          overwrite: Boolean(values.overwrite),
          now: now(),
          by,
        }).catch((err: unknown) => {
          if (err instanceof PageNotLoaded) fail(err.message);
          throw err;
        });
        out.log(
          loaded.changed
            ? `${k.slug}: loaded the page "${name}" (${loaded.sections} sections; ${loaded.pictures.stored} pictures stored, ${loaded.pictures.reused} already there) as ${loaded.published ? "its draft and its public page" : "its draft: nothing is public until a chair publishes it (Manage conference, Conference page), or run the command again with --publish"}`
            : `${k.slug}: the page "${name}" is there already, to the letter; nothing was changed`,
        );
        break;
      }
      case "copy-conference": {
        // A practice conference (spec 07): made from a conference, or brought up to date.
        const [from, to] = [arg(0, "from"), arg(1, "to")];
        const copied = await copyConference(db, fileStore(), {
          from,
          to,
          alias: values.alias?.trim() || undefined,
          title: values.title?.trim() || undefined,
          now: now(),
          by,
        }).catch((err: unknown) => {
          if (err instanceof NotCopied) fail(err.message);
          throw err;
        });
        const wrote = Object.entries(copied.changed)
          .filter(([, changed]) => changed)
          .map(([what]) => (what === "config" ? "configuration" : what));
        const pictures = `${copied.pictures.stored} pictures stored, ${copied.pictures.reused} already there`;
        if (copied.created) {
          out.log(
            `made ${to}, a practice conference of ${from} (phase ${copied.phase}): its configuration, page and look (${pictures}); ${copied.roles} ${copied.roles === 1 ? "person chairs" : "people chair"} it, as at ${from}. No proposal, person or review was copied.`,
          );
          out.log(
            copied.aliases.length > 0
              ? `its short address: /${copied.aliases.join(", /")}`
              : "it has no short address (--alias gives it one): it is reached at its own address",
          );
        } else if (wrote.length > 0) {
          out.log(
            `${to}: brought up to date from ${from}: its ${wrote.join(", ")} (${pictures}). Its phase, its people and what was sent there were not touched.`,
          );
        } else {
          out.log(`${to} is up to date with ${from}; nothing was changed`);
        }
        if (!copied.dressedAlike) {
          out.log(
            `${to} does not wear what ${from} wears: a practice copy named ${from}-practice does`,
          );
        }
        break;
      }
      case "add-work-metadata": {
        // "About the work" and the roles (spec 08, §4), on a conference that is stored.
        const slug = arg(0, "slug");
        const formats = (values.formats ?? "exhibition,performance")
          .split(",")
          .map((key) => key.trim())
          .filter(Boolean);
        const added = await addWorkMetadata(db, slug, formats, { now: now(), by }).catch(
          (err: unknown) => {
            if (err instanceof NotAdded) fail(err.message);
            throw err;
          },
        );
        const nothing = (a: (typeof added)[number]) =>
          a.fields.length === 0 && a.restored.length === 0 && !a.roles;
        const questions = (n: number) => `${n} ${n === 1 ? "question" : "questions"}`;
        if (added.every(nothing)) {
          out.log(
            `${slug}: ${formats.join(" and ")} have every question about the work and their roles already; nothing was changed`,
          );
        } else {
          for (const a of added) {
            // What a save under a version from before dropped (spec 08, §5) is put back.
            const did = [
              ...(a.fields.length > 0
                ? [`added ${questions(a.fields.length)} about the work`]
                : []),
              ...(a.restored.length > 0
                ? [
                    `put back the archive's terms, definitions and suggestions on ${questions(a.restored.length)} that had lost them`,
                  ]
                : []),
              ...(a.roles
                ? [
                    a.fields.length > 0 && a.restored.length === 0
                      ? "the roles for what each person did"
                      : "gave it the roles for what each person did",
                  ]
                : []),
            ];
            out.log(
              nothing(a)
                ? `${slug}, ${a.format}: nothing to add`
                : `${slug}, ${a.format}: ${did.join(" and ")}`,
            );
          }
          out.log("Nothing else of the conference was touched. Every question added is optional.");
        }
        break;
      }
      case "check-files": {
        // Every stored file, read back and held to the SHA-256 the app recorded when it
        // stored it. Nothing is changed or put right here: what is wrong is said, and the
        // operator puts the file back from a backup (deploy/README.md, "Restoring").
        const store = fileStore() ?? fail("this server keeps no files: FILES_DIR is not set");
        const { checked, unhashed, wrong } = await checkFiles(db, store);
        for (const { name, why } of wrong) {
          out.log(
            why === "missing"
              ? `${name}: not in ${store.dir}, or it cannot be read`
              : `${name}: not the file that was stored (its SHA-256 is not the one in its row)`,
          );
        }
        const summary = `${checked} files are as they were stored; ${unhashed} have no SHA-256 on record yet (the server records it when it starts); ${wrong.length} are missing or changed`;
        if (wrong.length > 0) fail(summary);
        out.log(summary);
        break;
      }
      case "grant": {
        const p = await realPerson(arg(0, "email"));
        const k = await conferenceOrFail(arg(1, "slug"));
        const role = ConferenceRole.parse(arg(2, "role"));
        const scope = values.scope?.split(",").filter(Boolean) ?? [];
        await grantRole(db, { conferenceId: k.id, personId: p.id, role, scope });
        await audit(db, "system", {
          action: "role.granted",
          conferenceId: k.id,
          targetType: "person",
          targetId: p.id,
          details: { role, scope },
        });
        out.log(
          `${p.email} is ${role} of ${k.slug}${scope.length ? ` (${scope.join(", ")})` : ""}`,
        );
        break;
      }
      case "create-token": {
        const p = await realPerson(arg(0, "email"));
        const k = await conferenceOrFail(arg(1, "slug"));
        const tier = values.tier?.toUpperCase();
        if (tier !== "M" && tier !== "C")
          fail("--tier must be M (cloud-safe metadata) or C (local models only)");
        const name =
          values.name ?? fail("--name is required, e.g. --name 'Claude Code on my laptop'");
        const days = values.days ? Number(values.days) : 90;
        const created = await createApiToken(db, {
          personId: p.id,
          conferenceId: k.id,
          tier: tier as Tier,
          name,
          expiresAt: new Date(now().getTime() + days * 86_400_000),
        });
        await audit(db, "system", {
          action: "agent_token.created",
          conferenceId: k.id,
          targetType: "api_token",
          targetId: created.id,
          details: { tier, name, ownerId: p.id, days },
        });
        out.log(
          `token ${created.id} (tier ${tier}, expires in ${days} days). Shown once:\n\n${created.token}\n`,
        );
        if (tier === "C")
          out.log(
            "Tier C works only on the internal listener (local models). Never give it to a cloud agent.",
          );
        break;
      }
      case "list-tokens": {
        const k = await conferenceOrFail(arg(0, "slug"));
        const rows = await db
          .select({
            id: apiTokens.id,
            tier: apiTokens.tier,
            name: apiTokens.name,
            owner: people.email,
            expiresAt: apiTokens.expiresAt,
            revokedAt: apiTokens.revokedAt,
            lastUsedAt: apiTokens.lastUsedAt,
          })
          .from(apiTokens)
          .innerJoin(people, eq(people.id, apiTokens.personId))
          .where(eq(apiTokens.conferenceId, k.id));
        out.table(rows);
        break;
      }
      case "revoke-token": {
        const ok = await revokeApiToken(db, arg(0, "token-id"));
        if (!ok) fail("no such token, or it was already revoked");
        await audit(db, "system", {
          action: "agent_token.revoked",
          targetType: "api_token",
          targetId: args[0],
        });
        out.log("revoked");
        break;
      }
      default:
        fail(`unknown command "${command}"\n\n${HELP}`);
    }
  } catch (err) {
    if (err instanceof CliFailure) {
      out.error(err.message);
      return 1;
    }
    throw err;
  }
  return 0;
}

/** Run as a program (tsx src/cli.ts, or node dist/cli.js), not when a test imports it. */
const isMain = (() => {
  const script = process.argv[1];
  if (!script) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(script)).href;
  } catch {
    return false;
  }
})();

if (isMain) {
  const parsed = parseCli(process.argv.slice(2));
  if (parsed.help) {
    console.log(HELP);
    process.exitCode = parsed.command ? 0 : 1;
  } else {
    const env = loadEnv();
    const database = openDatabase({
      url: env.DATABASE_URL,
      dataDir: env.DATA_DIR ?? (env.DATABASE_URL ? undefined : ".data/pglite"),
      migrationsDir: env.MIGRATIONS_DIR,
    });
    try {
      process.exitCode = await runCommand(parsed, {
        db: database.db,
        env,
        migrate: database.migrate,
        user: process.env.USER,
      });
    } finally {
      await database.close();
    }
  }
}
