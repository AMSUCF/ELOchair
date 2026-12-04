import {
  canEditEntry,
  mayCheckAddress,
  projectAddressCheck,
  projectCheck,
  projectSubmission,
  shownIdentity,
  submissionAccess,
  submissionIssues,
  timingAllows,
} from "@elochair/policy";
import {
  AddressCheckInput,
  bioOverLimit,
  ContributorChangeInput,
  EntityInput,
  EntryInput,
  entityRevision,
  entryRevision,
  findType,
  formatDeadline,
  InviteInput,
  isCallOpen,
  isTestAddress,
  offersRole,
  type Submission,
  SubmitInput,
  sizeIssues,
  UpdateSubmissionInput,
  VersionInput,
} from "@elochair/schema";
import { and, count, eq, gt, max, ne, sql } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { audit } from "../audit";
import type { AppEnv } from "../context";
import type { Db } from "../db/client";
import {
  agreementAcks,
  conflicts,
  contributionEntries,
  contributions,
  invitationSends,
  invitationTokens,
  people,
  submissions,
} from "../db/schema";
import { createInvitationToken } from "../invitations";
import {
  findOrCreatePerson,
  getPerson,
  loadSubmission,
  loadSubmissionRecords,
  normalizeEmail,
  seedSiteLanguage,
  whichOf,
} from "../repo";
import { addressFacts } from "../services/addressCheck";
import { everHadReviewer } from "../services/assignments";
import { dropEntry, giveEntries } from "../services/entries";
import { letGoFiles, letGoFilesOf } from "../services/files";
import {
  mailContext,
  mailRoleName,
  mutateSubmission,
  ownerName,
  personLang,
  requireVersion,
  unprocessable,
} from "../services/mutations";
import { ownCapCount } from "../services/submissions";
import { isTestPersonOf } from "../services/testPeople";
import {
  answeredMessage,
  draftDeletedMessage,
  invitationMessage,
  invitationWithdrawnMessage,
  type MailLang,
  mailLang,
  receivedMessage,
  withdrawnMessage,
  wordingOf,
} from "../templates";
import { idParam, person, RateLimited, Refusal, writer } from "./common";

const DAY = 24 * 60 * 60 * 1000;
const INVITES_PER_OWNER_PER_DAY = 20;
const INVITES_PER_RECIPIENT_PER_DAY = 5;
const RESEND_INTERVAL = 60 * 60 * 1000;

async function json(c: { req: { json: () => Promise<unknown> } }): Promise<unknown> {
  return c.req.json();
}

/** The language the owner chose when inviting someone (kept on their invitation links). */
async function invitationLang(
  tx: Db,
  submissionId: string,
  personId: string,
  fallback: MailLang,
): Promise<MailLang> {
  const [tok] = await tx
    .select({ lang: invitationTokens.lang })
    .from(invitationTokens)
    .where(
      and(eq(invitationTokens.submissionId, submissionId), eq(invitationTokens.personId, personId)),
    )
    .limit(1);
  return tok?.lang === "es" || tok?.lang === "pt" || tok?.lang === "en" ? tok.lang : fallback;
}

type InvitationLimit = "per_owner" | "per_recipient";

/**
 * The daily invitation limits (spec §1.2), counted from the send ledger, which removing an
 * invitee or deleting a draft cannot touch. First invitations and resends both count. Locks
 * the owner's and the address's budgets until the transaction ends, so concurrent requests
 * cannot both pass the count. Returns the limit a further email would break, if any.
 */
async function invitationBudget(
  tx: Db,
  v: { ownerId: string; email: string; now: Date },
): Promise<{ over: InvitationLimit | null; recipientId: string | null }> {
  for (const key of [`invitations:owner:${v.ownerId}`, `invitations:recipient:${v.email}`]) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}::text, 0))`);
  }
  const since = new Date(v.now.getTime() - DAY);
  const sentSince = async (who: "owner" | "recipient", personId: string) => {
    const column =
      who === "owner" ? invitationSends.ownerPersonId : invitationSends.recipientPersonId;
    const [row] = await tx
      .select({ n: count() })
      .from(invitationSends)
      .where(and(eq(column, personId), gt(invitationSends.sentAt, since)));
    return row?.n ?? 0;
  };
  // One person row per normalized address: an address never invited has no row and no sends.
  const [recipient] = await tx
    .select({ id: people.id })
    .from(people)
    .where(eq(people.email, v.email));
  const recipientId = recipient?.id ?? null;
  if ((await sentSince("owner", v.ownerId)) >= INVITES_PER_OWNER_PER_DAY)
    return { over: "per_owner", recipientId };
  if (recipientId && (await sentSince("recipient", recipientId)) >= INVITES_PER_RECIPIENT_PER_DAY)
    return { over: "per_recipient", recipientId };
  return { over: null, recipientId };
}

/** Re-read after a change and project for the viewer. */
async function projected(c: Context<AppEnv>, id: string) {
  const loaded = await loadSubmission(c.get("deps").db, id, "any");
  return loaded ? projectSubmission(c.get("viewer"), loaded.rec) : null;
}

export const submissionRoutes = new Hono<AppEnv>()
  .get("/:id", async (c) => {
    // A proposal's page asks this for whatever its address names, signed in or not (spec 02,
    // §1.11): what is no id names nothing, and is answered as an id nobody has.
    const loaded = await loadSubmission(c.get("deps").db, idParam(c.req.param("id")), "any");
    const out = loaded && projectSubmission(c.get("viewer"), loaded.rec);
    return out ? c.json(out) : c.json({ error: "not_found" }, 404);
  })

  .get("/:id/conference", async (c) => {
    // The conference a visible submission belongs to (its configuration is public material).
    const deps = c.get("deps");
    const loaded = await loadSubmission(deps.db, idParam(c.req.param("id")), "any");
    if (!loaded || !projectSubmission(c.get("viewer"), loaded.rec))
      throw new Refusal(404, "not_found");
    const k = loaded.conference;
    return c.json({
      slug: k.slug,
      phase: k.phase,
      config: k.config,
      callOpen: isCallOpen(k.config, k.phase, deps.now()),
      // A proposal in a practice conference (spec 07): its page says so.
      ...(k.practiceOf ? { practice: true as const } : {}),
    });
  })

  .get("/:id/check", async (c) => {
    const viewer = c.get("viewer");
    if (viewer.kind === "agent") throw new Refusal(403, "agents_read_only");
    const p = person(c);
    const { db } = c.get("deps");
    const loaded = await loadSubmission(db, c.req.param("id"), "any");
    if (!loaded) throw new Refusal(404, "not_found");
    const records = await loadSubmissionRecords(
      db,
      loaded.conference,
      undefined,
      whichOf(loaded.rec),
    );
    const check = projectCheck(
      p,
      loaded.rec,
      ownCapCount(records, p.personId, loaded.rec.submission.id),
    );
    return check ? c.json(check) : c.json({ error: "not_found" }, 404);
  })

  .patch("/:id", async (c) => {
    const viewer = writer(c);
    const input = UpdateSubmissionInput.parse(await json(c));
    const id = c.req.param("id");
    const { files: store } = c.get("deps");
    await mutateSubmission(
      c.get("deps"),
      viewer,
      id,
      "edit",
      async ({ tx, rec, conference, now }) => {
        requireVersion(rec, input.version);
        const before = rec.submission;
        if (input.typeKey && input.typeKey !== before.typeKey && before.status !== "draft") {
          unprocessable([{ path: "typeKey", code: "locked" }]);
        }
        if (input.typeKey && !findType(conference.config, input.typeKey)) {
          unprocessable([{ path: "typeKey", code: "unknown_type" }]);
        }
        // A proposal that has had a reviewer keeps its format, a draft too (one taken back while
        // its call is open again): the format decides what its reviewers are shown (spec 03,
        // §1.3). Read under the proposal's row, which an assignment takes as well.
        if (input.typeKey && input.typeKey !== before.typeKey && (await everHadReviewer(tx, id))) {
          unprocessable([{ path: "typeKey", code: "locked" }]);
        }
        const { version: _v, ...changes } = input;
        const next: Submission = {
          ...before,
          ...Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)),
        };
        const changed = Object.keys(changes).filter(
          (k) => changes[k as keyof typeof changes] !== undefined,
        );
        // Only the format's own fields may be stored, in drafts too: an owner-chosen key would
        // reach agents (filledFieldKeys) and could carry text.
        const type = findType(conference.config, next.typeKey);
        if (type) {
          const known = new Set(type.fields.map((f) => f.key));
          if (input.fields) {
            const unknown = Object.keys(input.fields).filter((k) => !known.has(k));
            if (unknown.length) {
              unprocessable(
                unknown.sort().map((k) => ({ path: `fields.${k}`, code: "unknown_field" })),
              );
            }
          } else if (next.typeKey !== before.typeKey) {
            // A draft changing format keeps only the answers its new format asks for.
            next.fields = Object.fromEntries(
              Object.entries(before.fields).filter(([k]) => known.has(k)),
            );
            if (Object.keys(next.fields).length !== Object.keys(before.fields).length)
              changed.push("fields");
          }
          // A files field's answer is the proposal's files, and never a value sent here
          // (spec 05, §1.5): files are added and removed one by one, by their own routes.
          const asFiles = type.fields.filter((f) => f.kind === "files").map((f) => f.key);
          const sent = Object.keys(input.fields ?? {}).filter((k) => asFiles.includes(k));
          if (sent.length) {
            unprocessable(sent.sort().map((k) => ({ path: `fields.${k}`, code: "wrong_kind" })));
          }
          // And a draft that changes format keeps only the files its new format asks for,
          // under the same keys: the others go, as its other answers do.
          if (next.typeKey !== before.typeKey) {
            const gone = (before.files ?? []).filter((f) => !asFiles.includes(f.fieldKey));
            if (gone.length) {
              await letGoFiles(
                tx,
                store,
                gone.map((f) => f.id),
                now,
              );
              next.files = (before.files ?? []).filter((f) => asFiles.includes(f.fieldKey));
              changed.push("files");
            }
          }
        }
        const sizes = sizeIssues(conference.config, next);
        if (sizes.length) unprocessable(sizes);
        if (next.status === "submitted") {
          // Submitted work must stay valid: refuse the edit rather than save an invalid proposal.
          const issues = submissionIssues(conference.config, next, rec.contributions);
          if (issues.length) unprocessable(issues);
        }
        await tx
          .update(submissions)
          .set({
            typeKey: next.typeKey,
            title: next.title,
            abstract: next.abstract,
            trackKey: next.trackKey,
            topicKeys: next.topicKeys,
            language: next.language,
            fields: next.fields,
            participationMode: next.participationMode,
            version: before.version + 1,
            updatedAt: now,
          })
          .where(eq(submissions.id, id));
        await audit(tx, viewer, {
          action: "submission.updated",
          conferenceId: conference.id,
          targetType: "submission",
          targetId: id,
          details: { changed: changed.sort() },
        });
      },
    );
    return c.json(await projected(c, id));
  })

  .delete("/:id", async (c) => {
    const viewer = writer(c);
    const { version } = VersionInput.parse(await json(c));
    const id = c.req.param("id");
    const origin = new URL(c.get("deps").env.APP_ORIGIN).origin;
    const { files: store } = c.get("deps");
    await mutateSubmission(
      c.get("deps"),
      viewer,
      id,
      "delete_draft",
      async ({ tx, rec, conference, mail, now }) => {
        requireVersion(rec, version);
        for (const contrib of rec.contributions.filter((x) => x.status === "invited")) {
          const p = rec.people.get(contrib.personId);
          const lang = await invitationLang(tx, id, contrib.personId, personLang(p, conference));
          const to = contrib.invitedEmail ?? p?.email;
          if (to)
            await mail(
              "draft_deleted",
              draftDeletedMessage(
                wordingOf(conference),
                lang,
                to,
                mailContext(conference, rec, lang, origin),
              ),
            );
        }
        // Its files' rows go with it; the files leave the disk a day later (spec 05, §1.5).
        await letGoFilesOf(tx, store, [id], now);
        await tx.delete(submissions).where(eq(submissions.id, id));
        await audit(tx, viewer, {
          action: "submission.deleted",
          conferenceId: conference.id,
          targetType: "submission",
          targetId: id,
        });
      },
    );
    return c.body(null, 204);
  })

  .post("/:id/submit", async (c) => {
    const viewer = writer(c);
    const input = SubmitInput.parse(await json(c));
    const id = c.req.param("id");
    const deps = c.get("deps");
    const origin = new URL(deps.env.APP_ORIGIN).origin;
    await mutateSubmission(
      deps,
      viewer,
      id,
      "submit",
      async ({ tx, rec, conference, now, mail }) => {
        requireVersion(rec, input.version);
        const config = conference.config;
        const issues = submissionIssues(config, rec.submission, rec.contributions);
        const accepted = new Set(input.acceptedAgreements.map((a) => `${a.key}@${a.version}`));
        if (config.agreements.some((a) => !accepted.has(`${a.key}@${a.version}`))) {
          issues.push({ path: "agreements", code: "agreements_required" });
        }
        if (issues.length) unprocessable(issues);
        const changed = await tx
          .update(submissions)
          .set({
            status: "submitted",
            submittedAt: now,
            updatedAt: now,
            version: rec.submission.version + 1,
          })
          .where(and(eq(submissions.id, id), eq(submissions.status, "draft")))
          .returning({ id: submissions.id });
        if (changed.length === 0)
          throw new Refusal(409, "stale", { version: rec.submission.version });
        if (config.agreements.length) {
          await tx
            .insert(agreementAcks)
            .values(
              config.agreements.map((a) => ({
                personId: viewer.personId,
                conferenceId: conference.id,
                key: a.key,
                version: a.version,
                acceptedAt: now,
              })),
            )
            .onConflictDoNothing();
          await audit(tx, viewer, {
            action: "agreements.accepted",
            conferenceId: conference.id,
            targetType: "person",
            targetId: viewer.personId,
            details: { agreements: config.agreements.map((a) => `${a.key}@${a.version}`) },
          });
        }
        for (const contrib of rec.contributions.filter((x) => x.status === "confirmed")) {
          const p = rec.people.get(contrib.personId);
          if (!p) continue;
          const lang = personLang(p, conference);
          await mail(
            "submission_received",
            receivedMessage(wordingOf(conference), lang, p.email, {
              ...mailContext(conference, rec, lang, origin),
              title: rec.submission.title,
              deadline: formatDeadline(config.deadlines.submissionsClose, config.timezone, lang),
            }),
          );
        }
        await audit(tx, viewer, {
          action: "submission.submitted",
          conferenceId: conference.id,
          targetType: "submission",
          targetId: id,
        });
      },
    );
    const { db } = deps;
    const loaded = await loadSubmission(db, id, "any");
    const records = loaded
      ? await loadSubmissionRecords(db, loaded.conference, undefined, whichOf(loaded.rec))
      : [];
    return c.json({
      submission: loaded && projectSubmission(viewer, loaded.rec),
      check: loaded && projectCheck(viewer, loaded.rec, ownCapCount(records, viewer.personId, id)),
    });
  })

  .post("/:id/unsubmit", async (c) => {
    const viewer = writer(c);
    const { version } = VersionInput.parse(await json(c));
    const id = c.req.param("id");
    await mutateSubmission(
      c.get("deps"),
      viewer,
      id,
      "unsubmit",
      async ({ tx, rec, conference, now }) => {
        requireVersion(rec, version);
        await tx
          .update(submissions)
          .set({ status: "draft", updatedAt: now, version: rec.submission.version + 1 })
          .where(eq(submissions.id, id));
        await audit(tx, viewer, {
          action: "submission.unsubmitted",
          conferenceId: conference.id,
          targetType: "submission",
          targetId: id,
        });
      },
    );
    return c.json(await projected(c, id));
  })

  .post("/:id/withdraw", async (c) => {
    const viewer = writer(c);
    const { version } = VersionInput.parse(await json(c));
    const id = c.req.param("id");
    const origin = new URL(c.get("deps").env.APP_ORIGIN).origin;
    await mutateSubmission(
      c.get("deps"),
      viewer,
      id,
      "withdraw",
      async ({ tx, rec, conference, now, mail }) => {
        requireVersion(rec, version);
        await tx
          .update(submissions)
          .set({ status: "withdrawn", updatedAt: now, version: rec.submission.version + 1 })
          .where(eq(submissions.id, id));
        // People still invited never agreed to anything: their notice carries no title (no
        // owner-written text, as in the invitation) and uses the invitation's language.
        // Confirmed contributors and the conference's contact address get the full notice.
        const recipients = new Map<string, { lang: MailLang; invitee: boolean }>();
        for (const contrib of rec.contributions.filter((x) => x.status === "invited")) {
          const p = rec.people.get(contrib.personId);
          const to = contrib.invitedEmail ?? p?.email;
          const lang = await invitationLang(tx, id, contrib.personId, personLang(p, conference));
          if (to) recipients.set(to, { lang, invitee: true });
        }
        for (const contrib of rec.contributions.filter((x) => x.status === "confirmed")) {
          const p = rec.people.get(contrib.personId);
          if (p) recipients.set(p.email, { lang: personLang(p, conference), invitee: false });
        }
        recipients.set(conference.config.contactEmail, {
          lang: mailLang(null, conference.config.defaultLanguage),
          invitee: false,
        });
        for (const [to, { lang, invitee }] of recipients) {
          const ctx = mailContext(conference, rec, lang, origin);
          await mail(
            "submission_withdrawn",
            invitee
              ? invitationWithdrawnMessage(wordingOf(conference), lang, to, {
                  conference: ctx.conference,
                })
              : withdrawnMessage(wordingOf(conference), lang, to, {
                  ...ctx,
                  title: rec.submission.title,
                }),
          );
        }
        await audit(tx, viewer, {
          action: "submission.withdrawn",
          conferenceId: conference.id,
          targetType: "submission",
          targetId: id,
          details: { phase: conference.phase },
        });
      },
    );
    return c.json(await projected(c, id));
  })

  .post("/:id/contributors", async (c) => {
    const viewer = writer(c);
    const input = InviteInput.parse(await json(c));
    const id = c.req.param("id");
    const deps = c.get("deps");
    const origin = new URL(deps.env.APP_ORIGIN).origin;
    await mutateSubmission(
      deps,
      viewer,
      id,
      "manage_contributors",
      async ({ tx, rec, conference, now, mail }) => {
        requireVersion(rec, input.version);
        const email = normalizeEmail(input.email);
        // The role is one the proposal's format offers (spec 05, §1.1).
        const type = findType(conference.config, rec.submission.typeKey);
        if (!offersRole(type, input.role)) {
          unprocessable([{ path: "role", code: "role_not_offered" }]);
        }

        // Test people and everyone else are kept apart (spec 04). A test proposal's people
        // are test people of its conference, and the page says so. A real proposal cannot take
        // a test person's address, and is told no more than that the address cannot be
        // invited: whether a conference has test people is its chairs' to know. Said before
        // the day's budget is looked at, so that the answer is the same every time.
        if (rec.submission.test) {
          if (!(await isTestPersonOf(tx, email, conference.id))) {
            unprocessable([{ path: "email", code: "test_people_only" }]);
          }
        } else if (isTestAddress(email)) {
          unprocessable([{ path: "email", code: "cannot_be_invited" }]);
        }

        // Abuse limits: per owner and per recipient address, across all submissions. They
        // guard real mailboxes; a test proposal's invitations reach none, and are not held
        // to them.
        const budget = rec.submission.test
          ? { over: null, recipientId: undefined }
          : await invitationBudget(tx, { ownerId: viewer.personId, email, now });
        if (budget.over) {
          throw new RateLimited({
            action: "contributor.invite_rate_limited",
            conferenceId: conference.id,
            targetType: "submission",
            targetId: id,
            details: {
              limit: budget.over,
              ...(budget.recipientId ? { personId: budget.recipientId } : {}),
            },
          });
        }

        // Never write what the owner typed into anyone's profile: it goes on the invitation,
        // and is where the proposal's entry for the person starts (spec 05, §1.4).
        const invitee = await findOrCreatePerson(tx, email);
        const existing = rec.contributions.find((x) => x.personId === invitee.id);
        if (existing?.status === "declined")
          unprocessable([{ path: "email", code: "declined_cannot_reinvite" }]);
        if (existing) unprocessable([{ path: "email", code: "already_contributor" }]);
        const liveCount = rec.contributions.filter((x) => x.status !== "declined").length;
        if (type && liveCount + 1 > type.team.max) {
          unprocessable([
            {
              path: "contributions",
              code: "team_size",
              params: { count: liveCount + 1, min: type.team.min, max: type.team.max },
            },
          ]);
        }
        const [pos] = await tx
          .select({ m: max(contributions.position) })
          .from(contributions)
          .where(eq(contributions.submissionId, id));
        await tx.insert(contributions).values({
          submissionId: id,
          personId: invitee.id,
          role: input.role,
          position: (pos?.m ?? -1) + 1,
          status: "invited",
          invitedEmail: email,
          invitedName: input.name ?? null,
          invitedAffiliation: input.affiliation ?? null,
          invitedAt: now,
          lastSentAt: now,
        });
        // What the proposal holds about them begins as what was typed here: nothing of the
        // address's account, whether or not it has one.
        await giveEntries(tx, { submissionId: id });
        // Whoever has seen a submission as its co-author may never review it, even after declining.
        await tx.insert(conflicts).values({
          conferenceId: conference.id,
          personId: invitee.id,
          submissionId: id,
          kind: "coauthor",
          declaredBy: "system",
        });
        if (rec.submission.status === "submitted") {
          const after = await loadSubmission(tx, id, "any");
          const issues = after
            ? submissionIssues(conference.config, after.rec.submission, after.rec.contributions)
            : [];
          if (issues.length) unprocessable(issues);
        }
        await tx
          .update(submissions)
          .set({ version: rec.submission.version + 1, updatedAt: now })
          .where(eq(submissions.id, id));

        const token = await createInvitationToken(tx, {
          submissionId: id,
          personId: invitee.id,
          lang: input.lang,
          now,
          callCloses: new Date(conference.config.deadlines.submissionsClose),
        });
        // The invitation's language stands in for someone who has never used the site, for the
        // mail that follows it. Nothing the owner can read back.
        await seedSiteLanguage(tx, invitee.id, input.lang);
        const ctx = mailContext(conference, rec, input.lang, origin);
        await mail(
          "invitation",
          invitationMessage(wordingOf(conference), input.lang, email, {
            ownerName: ownerName(rec),
            conference: ctx.conference,
            format: ctx.format,
            role: input.role,
            roleName: mailRoleName(conference, rec, input.role, input.lang),
            link: `${origin}/${input.lang}/invitation#token=${token}`,
          }),
        );
        await tx.insert(invitationSends).values({
          ownerPersonId: viewer.personId,
          recipientPersonId: invitee.id,
          submissionId: id,
          kind: "invite",
          sentAt: now,
        });
        await audit(tx, viewer, {
          action: "contributor.invited",
          conferenceId: conference.id,
          targetType: "submission",
          targetId: id,
          details: { personId: invitee.id, role: input.role },
        });
      },
    );
    return c.json(await projected(c, id), 201);
  })

  .post("/:id/address-check", async (c) => {
    // "Add a person" asks whether an account uses an address (spec 05, §1.3). The answer is
    // one word out of a short list (projectAddressCheck), never anything of the person. Who
    // may ask is whoever may add people to this proposal, in person, at the moment they may:
    // the policy says who (mayCheckAddress), and the call says when, as for the invitation.
    // It changes nothing, so it takes no lock and is audited only where it is refused over
    // its limit, without the address.
    const viewer = c.get("viewer");
    if (viewer.kind === "agent") throw new Refusal(403, "agents_read_only");
    const asker = person(c);
    const deps = c.get("deps");
    const input = AddressCheckInput.parse(await json(c));
    const id = idParam(c.req.param("id"));
    const loaded = await loadSubmission(deps.db, id, "any");
    if (!loaded || submissionAccess(asker, loaded.rec) === "none") {
      throw new Refusal(404, "not_found");
    }
    const { conference, rec } = loaded;
    if (!mayCheckAddress(asker, rec)) throw new Refusal(403, "forbidden");
    const test = rec.submission.test === true;
    const inTime = timingAllows("manage_contributors", {
      test,
      callOpen: isCallOpen(conference.config, conference.phase, deps.now()),
      phase: conference.phase,
    });
    if (!inTime) throw new Refusal(409, "call_closed");
    const outcome = deps.limits.addressChecksPerPerson.attempt(asker.personId);
    if (outcome !== "allowed") {
      if (outcome === "refused_first") {
        await audit(deps.db, asker, {
          action: "address_check.rate_limited",
          conferenceId: conference.id,
          targetType: "submission",
          targetId: id,
          details: { limit: "address_checks_per_person" },
        });
      }
      throw new Refusal(429, "rate_limited");
    }
    const email = normalizeEmail(input.email);
    // A test proposal asks one thing, whether the address is a test person of its conference:
    // no real account is read for it at all.
    const facts = test
      ? {
          person: null,
          signedIn: false,
          testPersonHere: await isTestPersonOf(deps.db, email, conference.id),
        }
      : await addressFacts(deps.db, email);
    const answer = projectAddressCheck(asker, rec, email, facts);
    if (!answer) throw new Refusal(403, "forbidden");
    return c.json(answer);
  })

  .patch("/:id/contributors/:personId", async (c) => {
    const viewer = writer(c);
    const input = ContributorChangeInput.parse(await json(c));
    const id = c.req.param("id");
    const target = c.req.param("personId");
    await mutateSubmission(
      c.get("deps"),
      viewer,
      id,
      "manage_contributors",
      async ({ tx, rec, conference, now }) => {
        requireVersion(rec, input.version);
        const mine = rec.contributions.find(
          (x) => x.personId === target && x.status !== "declined",
        );
        if (!mine) throw new Refusal(404, "not_found");
        // A role is changed to one the format offers (spec 05, §1.1). One that it does not
        // offer, kept from before the format had its own roles or from another format, stays
        // until it is changed: moving someone in the list does not touch it.
        if (
          input.role !== undefined &&
          input.role !== mine.role &&
          !offersRole(findType(conference.config, rec.submission.typeKey), input.role)
        ) {
          unprocessable([{ path: "role", code: "role_not_offered" }]);
        }
        if (input.role === "lead" && mine.status !== "confirmed") {
          unprocessable([{ path: "role", code: "lead_unconfirmed" }]);
        }
        const updated = rec.contributions.map((x) =>
          x.personId === target ? { ...x, role: input.role ?? x.role } : x,
        );
        if (input.position !== undefined) {
          // `position` is an index into the live (not declined) contributors in display order:
          // the list the owner sees. Declined rows, kept as evidence and shown only to chairs,
          // keep their slots; live people fill the others in their new order. Then everyone is
          // renumbered 0..n-1.
          const isLive = (x: (typeof updated)[number]) => x.status !== "declined";
          const order = [...updated].sort((a, b) => a.position - b.position);
          const live = order.filter((x) => isLive(x) && x.personId !== target);
          const moved = order.find((x) => x.personId === target);
          if (moved) live.splice(Math.min(input.position, live.length), 0, moved);
          let slot = 0;
          order
            .map((x) => (isLive(x) ? (live[slot++] ?? x) : x))
            .forEach((x, i) => {
              x.position = i;
            });
        }
        if (rec.submission.status === "submitted") {
          const issues = submissionIssues(conference.config, rec.submission, updated);
          if (issues.length) unprocessable(issues);
        }
        for (const x of updated) {
          await tx
            .update(contributions)
            .set({ role: x.role, position: x.position })
            .where(and(eq(contributions.submissionId, id), eq(contributions.personId, x.personId)));
        }
        await tx
          .update(submissions)
          .set({ version: rec.submission.version + 1, updatedAt: now })
          .where(eq(submissions.id, id));
        await audit(tx, viewer, {
          action: "contributor.changed",
          conferenceId: conference.id,
          targetType: "submission",
          targetId: id,
          details: {
            personId: target,
            changed: Object.keys(input)
              .filter((k) => k !== "version")
              .sort(),
          },
        });
      },
    );
    return c.json(await projected(c, id));
  })

  .delete("/:id/contributors/:personId", async (c) => {
    const viewer = writer(c);
    const { version } = VersionInput.parse(await json(c));
    const id = c.req.param("id");
    const target = c.req.param("personId");
    await mutateSubmission(
      c.get("deps"),
      viewer,
      id,
      "manage_contributors",
      async ({ tx, rec, conference, now }) => {
        requireVersion(rec, version);
        if (target === rec.submission.ownerPersonId)
          unprocessable([{ path: "personId", code: "owner_cannot_be_removed" }]);
        const mine = rec.contributions.find(
          (x) => x.personId === target && x.status !== "declined",
        );
        if (!mine) throw new Refusal(404, "not_found");
        const remaining = rec.contributions.filter((x) => x.personId !== target);
        if (rec.submission.status === "submitted") {
          const issues = submissionIssues(conference.config, rec.submission, remaining);
          if (issues.length) unprocessable(issues);
        }
        // The invitation conflict stays: they have seen the submission. What the proposal
        // held about them goes with their place on it (the entry's foreign key).
        await tx
          .delete(contributions)
          .where(and(eq(contributions.submissionId, id), eq(contributions.personId, target)));
        await tx
          .delete(invitationTokens)
          .where(and(eq(invitationTokens.submissionId, id), eq(invitationTokens.personId, target)));
        await tx
          .update(submissions)
          .set({ version: rec.submission.version + 1, updatedAt: now })
          .where(eq(submissions.id, id));
        await audit(tx, viewer, {
          action: "contributor.removed",
          conferenceId: conference.id,
          targetType: "submission",
          targetId: id,
          details: { personId: target },
        });
      },
    );
    return c.json(await projected(c, id));
  })

  .put("/:id/contributors/:personId/entry", async (c) => {
    // What the proposal holds about one of its people (spec 05, §1.4): the name as it should
    // appear, an affiliation, a bio and a link. A change to the proposal like any other: by
    // whoever the policy lets (the owner for anyone on it, someone confirmed for themself), in
    // the call's window, on the proposal's version, audited, and submitted work stays valid.
    const viewer = writer(c);
    const input = EntryInput.parse(await json(c));
    const id = idParam(c.req.param("id"));
    const target = idParam(c.req.param("personId"));
    await mutateSubmission(
      c.get("deps"),
      viewer,
      id,
      "edit_entry",
      async ({ tx, rec, conference, now }) => {
        // First the version, as for every other change to the people of a proposal: whoever
        // got here is the owner or someone confirmed, and reads the proposal anyway. A page
        // that is out of date (the person left meanwhile, say) is told so, and loads it again.
        requireVersion(rec, input.version);
        // Someone who may save an entry here, and not this one: a co-author and another
        // person's. Then whether there is such a person on the proposal at all.
        const theirs = rec.contributions.find(
          (x) => x.personId === target && x.status !== "declined",
        );
        if (!canEditEntry(viewer, rec, target)) {
          throw theirs ? new Refusal(403, "forbidden") : new Refusal(404, "not_found");
        }
        if (!theirs) throw new Refusal(404, "not_found");
        const before = theirs.entry;
        // What was typed is never saved over a newer entry unasked: the save says which
        // saved entry it was typed on, and is refused where the entry says something else by
        // now, whoever saved that and whatever the page has loaded since. The page then shows
        // what is saved now beside what was typed, and sends the newer base only once the
        // person has chosen to keep their text.
        if (input.base !== entryRevision(before)) throw new Refusal(409, "entry_stale");
        const next = {
          name: input.name,
          affiliation: input.affiliation,
          bio: input.bio?.trim() ? input.bio.trim() : null,
          link: input.link,
        };
        const changed = (["name", "affiliation", "bio", "link"] as const).filter(
          (k) => (before?.[k] ?? null) !== next[k],
        );
        // Nothing to save: the entry stands as it is, with whoever saved it last.
        if (before && changed.length === 0) return;
        // The bio's length is the conference's rule. One that is over it is refused where it
        // is written: a bio that was there already (from before the entries, or before the
        // limit was lowered) does not keep the rest of the entry from being saved.
        const over = changed.includes("bio")
          ? bioOverLimit(conference.config, rec.submission.language, next.bio)
          : null;
        if (over) unprocessable([{ path: "bio", code: "too_many_words", params: over }]);
        if (rec.submission.status === "submitted") {
          const after = rec.contributions.map((x) =>
            x.personId === target
              ? { ...x, entry: { ...next, savedByPersonId: viewer.personId, savedAt: null } }
              : x,
          );
          const issues = submissionIssues(conference.config, rec.submission, after);
          if (issues.length) unprocessable(issues);
        }
        const saved = { ...next, savedAt: now, savedByPersonId: viewer.personId };
        await tx
          .insert(contributionEntries)
          .values({ submissionId: id, personId: target, ...saved })
          .onConflictDoUpdate({
            target: [contributionEntries.submissionId, contributionEntries.personId],
            set: saved,
          });
        await tx
          .update(submissions)
          .set({ version: rec.submission.version + 1, updatedAt: now })
          .where(eq(submissions.id, id));
        // Which values changed, and whose entry it is: never a word of them.
        await audit(tx, viewer, {
          action: "contributor.entry_saved",
          conferenceId: conference.id,
          targetType: "submission",
          targetId: id,
          details: { personId: target, changed: [...changed].sort() },
        });
      },
    );
    return c.json(await projected(c, id));
  })

  // What ELMS records of an entity (spec 08, §2): a person or a group, where they are from,
  // the name they are credited under, what they did in making the work, and whether they
  // are its lead entity. For a format that asks (its `entityRoles`), and for whoever may
  // save the person's entry: the same rule, and the same refusal of a save that was made on
  // values someone has changed since.
  .put("/:id/contributors/:personId/entity", async (c) => {
    const viewer = writer(c);
    const input = EntityInput.parse(await json(c));
    const id = idParam(c.req.param("id"));
    const target = idParam(c.req.param("personId"));
    await mutateSubmission(
      c.get("deps"),
      viewer,
      id,
      "edit_entry",
      async ({ tx, rec, conference, now }) => {
        requireVersion(rec, input.version);
        const theirs = rec.contributions.find(
          (x) => x.personId === target && x.status !== "declined",
        );
        if (!canEditEntry(viewer, rec, target)) {
          throw theirs ? new Refusal(403, "forbidden") : new Refusal(404, "not_found");
        }
        if (!theirs) throw new Refusal(404, "not_found");
        const asks = findType(conference.config, rec.submission.typeKey)?.entityRoles ?? [];
        if (asks.length === 0) throw new Refusal(422, "entity_not_asked");
        const before = theirs.entry?.entity;
        if (input.base !== entityRevision(before)) throw new Refusal(409, "entity_stale");
        const next = {
          type: input.type,
          country: input.country,
          creditedAs: input.creditedAs,
          relators: [...input.relators],
          primary: input.primary,
        };
        const was = before ?? {
          type: null,
          country: null,
          creditedAs: null,
          relators: [],
          primary: false,
        };
        const changed = (["type", "country", "creditedAs", "relators", "primary"] as const).filter(
          (k) => JSON.stringify(was[k]) !== JSON.stringify(next[k]),
        );
        // Nothing to save: what is said of them stands as it is.
        if (changed.length === 0) return;
        // One lead entity at most: whoever is saved as it takes it from whoever was.
        if (next.primary && !was.primary) {
          await tx
            .update(contributionEntries)
            .set({ workPrimary: false })
            .where(
              and(
                eq(contributionEntries.submissionId, id),
                ne(contributionEntries.personId, target),
              ),
            );
        }
        const saved = {
          entityType: next.type,
          countryOfOrigin: next.country,
          creditedAs: next.creditedAs,
          relators: next.relators,
          workPrimary: next.primary,
        };
        await tx
          .insert(contributionEntries)
          .values({ submissionId: id, personId: target, ...saved })
          .onConflictDoUpdate({
            target: [contributionEntries.submissionId, contributionEntries.personId],
            set: saved,
          });
        await tx
          .update(submissions)
          .set({ version: rec.submission.version + 1, updatedAt: now })
          .where(eq(submissions.id, id));
        // Which of the values changed, and whose they are: never a word of them.
        await audit(tx, viewer, {
          action: "contributor.entity_saved",
          conferenceId: conference.id,
          targetType: "submission",
          targetId: id,
          details: { personId: target, changed: [...changed].sort() },
        });
      },
    );
    return c.json(await projected(c, id));
  })

  .post("/:id/contributors/:personId/resend", async (c) => {
    const viewer = writer(c);
    const { version } = VersionInput.parse(await json(c));
    const id = c.req.param("id");
    const target = c.req.param("personId");
    const deps = c.get("deps");
    const origin = new URL(deps.env.APP_ORIGIN).origin;
    await mutateSubmission(
      deps,
      viewer,
      id,
      "manage_contributors",
      async ({ tx, rec, conference, now, mail }) => {
        requireVersion(rec, version);
        const mine = rec.contributions.find((x) => x.personId === target && x.status === "invited");
        if (!mine?.invitedEmail) throw new Refusal(404, "not_found");
        const [row] = await tx
          .select({ lastSentAt: contributions.lastSentAt })
          .from(contributions)
          .where(and(eq(contributions.submissionId, id), eq(contributions.personId, target)));
        const refusal = (limit: string) =>
          new RateLimited({
            action: "contributor.resend_rate_limited",
            conferenceId: conference.id,
            targetType: "submission",
            targetId: id,
            details: { personId: target, limit },
          });
        if (row?.lastSentAt && now.getTime() - row.lastSentAt.getTime() < RESEND_INTERVAL) {
          throw refusal("per_invitation_hourly");
        }
        // A resend is another email to the same address: it counts toward the daily limits.
        // Those guard real mailboxes. A test proposal's invitations reach none and are not
        // held to them (spec 04, §1.4), as its first invitation is not; the rule above, once
        // an hour for the same invitation, holds for a test proposal as for any other: it is
        // part of what a chair is trying out.
        const budget = rec.submission.test
          ? { over: null }
          : await invitationBudget(tx, {
              ownerId: viewer.personId,
              email: mine.invitedEmail,
              now,
            });
        if (budget.over) throw refusal(budget.over);
        const lang = await invitationLang(tx, id, target, "en");
        const token = await createInvitationToken(tx, {
          submissionId: id,
          personId: target,
          lang,
          now,
          callCloses: new Date(conference.config.deadlines.submissionsClose),
        });
        await tx
          .update(contributions)
          .set({ lastSentAt: now })
          .where(and(eq(contributions.submissionId, id), eq(contributions.personId, target)));
        const ctx = mailContext(conference, rec, lang, origin);
        await mail(
          "invitation",
          invitationMessage(wordingOf(conference), lang, mine.invitedEmail, {
            ownerName: ownerName(rec),
            conference: ctx.conference,
            format: ctx.format,
            role: mine.role,
            roleName: mailRoleName(conference, rec, mine.role, lang),
            link: `${origin}/${lang}/invitation#token=${token}`,
          }),
        );
        await tx.insert(invitationSends).values({
          ownerPersonId: viewer.personId,
          recipientPersonId: target,
          submissionId: id,
          kind: "resend",
          sentAt: now,
        });
        await audit(tx, viewer, {
          action: "contributor.invitation_resent",
          conferenceId: conference.id,
          targetType: "submission",
          targetId: id,
          details: { personId: target },
        });
      },
    );
    return c.body(null, 204);
  })

  .post("/:id/leave", async (c) => {
    const viewer = writer(c);
    const id = c.req.param("id");
    const deps = c.get("deps");
    const origin = new URL(deps.env.APP_ORIGIN).origin;
    await mutateSubmission(
      deps,
      viewer,
      id,
      "leave",
      async ({ tx, rec, conference, now, mail }) => {
        await tx
          .update(contributions)
          .set({ status: "declined" })
          .where(
            and(eq(contributions.submissionId, id), eq(contributions.personId, viewer.personId)),
          );
        // Their bio and their link go with them, and what was corrected of their name: what
        // is left for the chairs is what the owner typed when inviting (spec 05, §1.4).
        await dropEntry(tx, id, viewer.personId);
        await tx
          .update(submissions)
          .set({ version: rec.submission.version + 1, updatedAt: now })
          .where(eq(submissions.id, id));
        const owner =
          rec.people.get(rec.submission.ownerPersonId) ??
          (await getPerson(tx, rec.submission.ownerPersonId)) ??
          undefined;
        if (owner) {
          const lang = personLang(owner, conference);
          const ctx = mailContext(conference, rec, lang, origin);
          const mine = rec.contributions.find((x) => x.personId === viewer.personId);
          await mail(
            "invitation_answered",
            answeredMessage(wordingOf(conference), lang, owner.email, {
              conference: ctx.conference,
              // As in the confirm and decline notices: the name the proposal had for them,
              // which the owner has read on its page, else the address they invited.
              who:
                (mine && shownIdentity(mine, undefined).displayName) ?? mine?.invitedEmail ?? "—",
              answer: "left",
              link: ctx.link,
            }),
          );
        }
        await audit(tx, viewer, {
          action: "contributor.left",
          conferenceId: conference.id,
          targetType: "submission",
          targetId: id,
        });
      },
    );
    return c.body(null, 204);
  });
