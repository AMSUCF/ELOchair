import { FILES, MEGABYTE } from "@elochair/schema";
import type { Deps } from "./context";
import type { Db } from "./db/client";
import type { Env } from "./env";
import { LogTransport, type MailTransport, MemoryTransport, SmtpTransport } from "./mail";
import { Budget, RateLimiter } from "./ratelimit";
import { UploadDesk } from "./services/files";

export function makeTransport(env: Env): MailTransport {
  if (env.MAIL_TRANSPORT === "smtp")
    return new SmtpTransport(env.SMTP_URL as string, env.MAIL_FROM);
  if (env.MAIL_TRANSPORT === "memory") return new MemoryTransport();
  return new LogTransport();
}

export function makeDeps(db: Db, env: Env, overrides: Partial<Deps> = {}): Deps {
  return {
    db,
    env,
    mail: makeTransport(env),
    now: () => new Date(),
    // Without a store no file is taken or sent: main.ts opens FILES_DIR and hands it in.
    files: null,
    uploads: new UploadDesk(),
    limits: {
      linkPerEmail: new RateLimiter(5, 15 * 60 * 1000),
      linkPerIp: new RateLimiter(30, 15 * 60 * 1000),
      codePerIp: new RateLimiter(30, 15 * 60 * 1000),
      writesPerPerson: new RateLimiter(60, 60 * 1000),
      invitationLinksPerIp: new RateLimiter(60, 15 * 60 * 1000),
      addressChecksPerPerson: new RateLimiter(30, 15 * 60 * 1000),
      uploadsPerPerson: new RateLimiter(FILES.uploadsPerWindow, FILES.windowMinutes * 60 * 1000),
      uploadsPerProposal: new RateLimiter(FILES.uploadsPerWindow, FILES.windowMinutes * 60 * 1000),
      uploadBytesPerPerson: new Budget(
        FILES.megabytesPerWindow * MEGABYTE,
        FILES.windowMinutes * 60 * 1000,
      ),
      uploadBytesPerProposal: new Budget(
        FILES.megabytesPerWindow * MEGABYTE,
        FILES.windowMinutes * 60 * 1000,
      ),
      storedBytesPerPerson: new Budget(FILES.megabytesStoredPerDay * MEGABYTE, 24 * 60 * 60 * 1000),
    },
    ...overrides,
  };
}
