import {
  canActOnSubmission,
  type PersonViewer,
  type SubmissionAction,
  type SubmissionRecord,
  shownIdentity,
  submissionAccess,
  timingAllows,
} from "@elochair/policy";
import {
  type ContributionRole,
  findType,
  isCallOpen,
  localize,
  type Person,
  roleLabel,
  type SubmissionIssue,
} from "@elochair/schema";
import { eq } from "drizzle-orm";
import { audit } from "../audit";
import type { Deps } from "../context";
import type { Db } from "../db/client";
import { submissions } from "../db/schema";
import { deliverPending, enqueueProposalMail, type MailMessage } from "../mail";
import { type ConferenceRow, loadSubmission, shareConference } from "../repo";
import { RateLimited, Refusal } from "../routes/common";
import { type MailLang, mailLang } from "../templates";

export type MutationContext = {
  tx: Db;
  viewer: PersonViewer;
  conference: ConferenceRow;
  rec: SubmissionRecord;
  now: Date;
  /** Queue mail inside the transaction: it is sent only if the change commits. */
  mail: (kind: string, msg: MailMessage) => Promise<void>;
};

/**
 * Run one change to a submission: lock its row, re-read it, check the policy, the call window
 * and phase, then apply `fn` — all in one transaction with one `now`. Mail queued by `fn` goes
 * out after commit.
 */
export async function mutateSubmission<T>(
  deps: Deps,
  viewer: PersonViewer,
  submissionId: string,
  action: SubmissionAction,
  fn: (ctx: MutationContext) => Promise<T>,
): Promise<T> {
  const now = deps.now();
  const result = await deps.db
    .transaction(async (txRaw) => {
      const tx = txRaw as unknown as Db;
      const [locked] = await tx
        .select({ conferenceId: submissions.conferenceId })
        .from(submissions)
        .where(eq(submissions.id, submissionId))
        .for("update");
      // A configuration save checks submitted work against the new rules while it holds the
      // conference's row. Sharing that row here makes the two wait for each other, so this
      // change is checked against the configuration in force when it commits.
      if (locked) await shareConference(tx, locked.conferenceId);
      // A test proposal is its people's to change like any other (spec 04): who they are is
      // decided below, as for a real one.
      const loaded = await loadSubmission(tx, submissionId, "any");
      if (!loaded || submissionAccess(viewer, loaded.rec) === "none") {
        throw new Refusal(404, "not_found");
      }
      const { conference, rec } = loaded;
      if (!canActOnSubmission(viewer, rec, action)) throw new Refusal(403, "forbidden");
      // Whether the call and the phase allow it now. They do not bind a test proposal.
      const allowed = timingAllows(action, {
        test: rec.submission.test === true,
        callOpen: isCallOpen(conference.config, conference.phase, now),
        phase: conference.phase,
      });
      if (!allowed) throw new Refusal(409, "call_closed");
      return fn({
        tx,
        viewer,
        conference,
        rec,
        now,
        mail: (kind, msg) => enqueueProposalMail(tx, rec.submission, kind, msg, now),
      });
    })
    .catch(async (err: unknown) => {
      // A refusal over a limit is audited, but the transaction it was thrown in has rolled
      // back (audit row included): record it now, outside.
      if (err instanceof RateLimited) await audit(deps.db, viewer, err.entry);
      throw err;
    });
  deliverPending(deps.db, deps.mail, { now: deps.now }).catch((err) =>
    console.error("mail delivery failed", err),
  );
  return result;
}

export function requireVersion(rec: SubmissionRecord, version: number): void {
  if (rec.submission.version !== version) {
    throw new Refusal(409, "stale", { version: rec.submission.version });
  }
}

export function unprocessable(issues: SubmissionIssue[]): never {
  throw new Refusal(422, "invalid", { issues });
}

/** Localized conference title and format label, and a link to the submission, for mail. */
export function mailContext(
  conference: ConferenceRow,
  rec: SubmissionRecord,
  lang: MailLang,
  origin: string,
) {
  const config = conference.config;
  const type = findType(config, rec.submission.typeKey);
  return {
    conference: localize(config.title, lang, config.defaultLanguage),
    format: type ? localize(type.name, lang, config.defaultLanguage) : rec.submission.typeKey,
    link: `${origin}/${lang}/s/${rec.submission.id}`,
  };
}

/**
 * The format's own name for a role, for mail (spec 05, §1.1): in the language of the email, or
 * else in the conference's main language, as the format's name is. Null where the format has no
 * name of its own for the role; the email then uses its standard word.
 */
export function mailRoleName(
  conference: ConferenceRow,
  rec: SubmissionRecord,
  role: ContributionRole,
  lang: MailLang,
): string | null {
  const config = conference.config;
  const label = roleLabel(findType(config, rec.submission.typeKey), role);
  return label ? localize(label, lang, config.defaultLanguage) : null;
}

/**
 * The owner's name as the proposal has it (the owner's own entry, spec 05, §1.4): what an
 * invitation says of who invites, in its email and on its page. It is the owner's text, and is
 * cleaned where it goes into mail (sanitizeName).
 */
export function ownerName(rec: SubmissionRecord): string | null {
  const own = rec.contributions.find((c) => c.personId === rec.submission.ownerPersonId);
  return own ? shownIdentity(own, undefined).displayName : null;
}

export function personLang(person: Person | undefined, conference: ConferenceRow): MailLang {
  return mailLang(person?.languages ?? [], conference.config.defaultLanguage);
}
