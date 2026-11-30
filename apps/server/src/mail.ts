import { isTestAddress, TEST_PEOPLE_DOMAIN } from "@elochair/schema";
import { and, asc, eq, inArray, isNull, lt, lte, notIlike, or } from "drizzle-orm";
import nodemailer from "nodemailer";
import type { Db } from "./db/client";
import { outbox } from "./db/schema";

export type MailMessage = { to: string; subject: string; text: string };

export interface MailTransport {
  /**
   * `kind` is what the outbox calls the message ("magic_link", "invitation", ...). Nothing of
   * it is sent: it is for a transport that keeps what it was given (tests).
   */
  send(msg: MailMessage, kind?: string): Promise<void>;
}

/** Development: print the message (and so the magic link) to the server log. */
export class LogTransport implements MailTransport {
  async send(msg: MailMessage): Promise<void> {
    console.log(`\n--- mail to ${msg.to}: ${msg.subject}\n${msg.text}\n---\n`);
  }
}

/** Tests: keep messages in memory, each with the kind the outbox gave it. */
export class MemoryTransport implements MailTransport {
  readonly sent: (MailMessage & { kind?: string })[] = [];
  async send(msg: MailMessage, kind?: string): Promise<void> {
    this.sent.push({ ...msg, kind });
  }
  /**
   * The latest message to an address; of one kind, where one is named. A test that signs in
   * asks for the sign-in email by its kind, so that no other email to the same address (a
   * summary of the review's notices, say) can be taken for it.
   */
  latestTo(to: string, kind?: string): MailMessage | undefined {
    return this.sent.filter((m) => m.to === to && (!kind || m.kind === kind)).at(-1);
  }
}

export class SmtpTransport implements MailTransport {
  private readonly transporter;
  constructor(
    url: string,
    private readonly from: string,
  ) {
    this.transporter = nodemailer.createTransport(url);
  }
  async send(msg: MailMessage): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
    });
  }
}

/**
 * All mail goes through the outbox table so nothing is lost if delivery fails.
 * `at` is the app clock's "now" (tests use a fixed clock); it stamps creation and first attempt.
 */
export async function enqueueMail(
  db: Db,
  kind: string,
  msg: MailMessage,
  at: Date = new Date(),
): Promise<void> {
  await db.insert(outbox).values({
    kind,
    toEmail: msg.to,
    subject: msg.subject,
    bodyText: msg.text,
    createdAt: at,
    nextAttemptAt: at,
  });
}

/**
 * Mail about a proposal. Nothing about a test proposal (spec 04) is written to a real
 * address: its people are test people, whose mail is kept, and whoever else an email would
 * go to (the conference's contact address, when a proposal is withdrawn) is not written to at
 * all. Mail about a real proposal is queued as any other.
 */
export async function enqueueProposalMail(
  db: Db,
  proposal: { test?: boolean },
  kind: string,
  msg: MailMessage,
  at: Date = new Date(),
): Promise<void> {
  if (proposal.test && !isTestAddress(msg.to)) return;
  await enqueueMail(db, kind, msg, at);
}

export const MAX_ATTEMPTS = 8;
/** Minutes to wait after the 1st, 2nd, ... failed attempt. */
const BACKOFF_MINUTES = [1, 2, 5, 15, 30, 60, 120, 240];
/** A claim older than this is presumed abandoned (crashed process) and may be retried. */
const CLAIM_TIMEOUT_MS = 5 * 60 * 1000;
/** Sign-in mail is useless after the link expires; it is never sent late. */
const MAGIC_LINK_TTL_MS = 20 * 60 * 1000;

/** Remove sign-in secrets from a stored message body once it no longer needs them. */
export function redactSecrets(body: string): string {
  return redactTokens(body).replace(/\b\d{4} \d{4}\b/g, "[redacted]");
}

/** Remove link tokens (`#token=...`) from a stored message body. */
export function redactTokens(body: string): string {
  return body.replace(/#token=[A-Za-z0-9_-]+/g, "#token=[redacted]");
}

/**
 * Kinds of mail whose body carries a secret, and how to remove it from the stored copy once the
 * message has been sent or given up on: the secret then exists only in the recipient's inbox,
 * not in the database or its backups.
 */
const REDACT: Record<string, (body: string) => string> = {
  magic_link: redactSecrets,
  invitation: redactTokens,
  // An invitation to a role: its link gives that role to whoever follows it and accepts.
  role_invitation: redactTokens,
};
const redactStored = (kind: string, body: string) => REDACT[kind]?.(body) ?? body;

const inFlight = new WeakMap<Db, Promise<number>>();
const queued = new WeakMap<Db, Promise<number>>();

/**
 * Send pending mail; resolves with how many messages the pass that covers this call sent.
 * Safe to call often and from several places. Within one process at most one pass runs at a
 * time; a call that arrives during a pass gets a follow-up pass (shared by everyone who arrives
 * meanwhile), so mail queued mid-pass is not left for the timer. Across processes, rows are
 * claimed atomically, so no message is sent twice.
 */
export function deliverPending(
  db: Db,
  transport: MailTransport,
  opts: { now?: () => Date; limit?: number } = {},
): Promise<number> {
  const now = opts.now ?? (() => new Date());
  const limit = opts.limit ?? 50;
  const start = (): Promise<number> => {
    const pass: Promise<number> = deliverPass(db, transport, now, limit).finally(() => {
      if (inFlight.get(db) === pass) inFlight.delete(db);
    });
    inFlight.set(db, pass);
    return pass;
  };
  const current = inFlight.get(db);
  if (!current) return start();
  const waiting = queued.get(db);
  if (waiting) return waiting;
  const next = current
    .catch(() => 0)
    .then(() => {
      queued.delete(db);
      return start();
    });
  queued.set(db, next);
  return next;
}

/** One delivery pass. Exported for tests that need two passes to overlap. */
export function deliverOnce(db: Db, transport: MailTransport, now: () => Date, limit = 50) {
  return deliverPass(db, transport, now, limit);
}

async function deliverPass(
  db: Db,
  transport: MailTransport,
  now: () => Date,
  limit: number,
): Promise<number> {
  const t = now();
  const due = db
    .select({ id: outbox.id })
    .from(outbox)
    .where(
      and(
        // Mail to a test person (spec 04) is kept and never sent: it is not due, ever.
        notIlike(outbox.toEmail, `%@${TEST_PEOPLE_DOMAIN}`),
        isNull(outbox.sentAt),
        lt(outbox.attempts, MAX_ATTEMPTS),
        lte(outbox.nextAttemptAt, t),
        or(
          isNull(outbox.claimedAt),
          lt(outbox.claimedAt, new Date(t.getTime() - CLAIM_TIMEOUT_MS)),
        ),
      ),
    )
    .orderBy(asc(outbox.createdAt))
    .limit(limit)
    .for("update", { skipLocked: true });
  const claimed = await db
    .update(outbox)
    .set({ claimedAt: t })
    .where(inArray(outbox.id, due))
    .returning();

  let sent = 0;
  for (const m of claimed.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const isSignIn = m.kind === "magic_link";
    if (isSignIn && now().getTime() - m.createdAt.getTime() > MAGIC_LINK_TTL_MS) {
      await db
        .update(outbox)
        .set({
          claimedAt: null,
          attempts: MAX_ATTEMPTS,
          lastError: "expired before delivery",
          bodyText: redactSecrets(m.bodyText),
        })
        .where(eq(outbox.id, m.id));
      continue;
    }
    // The last line: whatever claimed it, nothing addressed to a test person is handed over.
    if (isTestAddress(m.toEmail)) {
      await db.update(outbox).set({ claimedAt: null }).where(eq(outbox.id, m.id));
      continue;
    }
    try {
      await transport.send({ to: m.toEmail, subject: m.subject, text: m.bodyText }, m.kind);
      await db
        .update(outbox)
        .set({
          sentAt: now(),
          claimedAt: null,
          attempts: m.attempts + 1,
          lastError: null,
          // Tokens and codes now exist only in the recipient's inbox.
          bodyText: redactStored(m.kind, m.bodyText),
        })
        .where(eq(outbox.id, m.id));
      sent++;
    } catch (err) {
      const attempts = m.attempts + 1;
      const wait = BACKOFF_MINUTES[Math.min(attempts - 1, BACKOFF_MINUTES.length - 1)] ?? 240;
      const gaveUp = attempts >= MAX_ATTEMPTS;
      await db
        .update(outbox)
        .set({
          claimedAt: null,
          attempts,
          lastError: String(err).slice(0, 500),
          nextAttemptAt: new Date(now().getTime() + wait * 60_000),
          // Never sent, never will be: nobody needs its secrets any more.
          ...(gaveUp ? { bodyText: redactStored(m.kind, m.bodyText) } : {}),
        })
        .where(eq(outbox.id, m.id));
      if (gaveUp) {
        console.error(
          `mail ${m.id} (${m.kind}) gave up after ${attempts} attempts: ${String(err)}`,
        );
      }
    }
  }
  return sent;
}

type Lang = "en" | "es" | "pt";

const MAGIC_LINK: Record<Lang, (link: string, code: string) => { subject: string; text: string }> =
  {
    en: (link, code) => ({
      subject: "Your ELOchair sign-in link",
      text: `Use this link to sign in to ELOchair. It works once and expires in 20 minutes:\n\n${link}\n\nOr type this code on the page where you asked for this email (useful in the installed app):\n\n${code}\n\nIf you did not ask for this, you can ignore this email.`,
    }),
    es: (link, code) => ({
      subject: "Tu enlace para entrar en ELOchair",
      text: `Usa este enlace para entrar en ELOchair. Funciona una sola vez y caduca en 20 minutos:\n\n${link}\n\nO escribe este código en la página donde pediste este correo (útil en la app instalada):\n\n${code}\n\nSi no lo solicitaste, puedes ignorar este correo.`,
    }),
    pt: (link, code) => ({
      subject: "O seu link de acesso ao ELOchair",
      text: `Use este link para entrar no ELOchair. Funciona uma única vez e expira em 20 minutos:\n\n${link}\n\nOu escreva este código na página onde pediu este email (útil na aplicação instalada):\n\n${code}\n\nSe não o pediu, pode ignorar este email.`,
    }),
  };

/** `code` is the 8-digit sign-in code; it is shown as "1234 5678". */
export function magicLinkMessage(
  lang: string,
  to: string,
  link: string,
  code: string,
): MailMessage {
  const l: Lang = lang === "es" || lang === "pt" ? lang : "en";
  return { to, ...MAGIC_LINK[l](link, `${code.slice(0, 4)} ${code.slice(4)}`) };
}
