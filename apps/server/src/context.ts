import type { Viewer } from "@elochair/policy";
import type { Db } from "./db/client";
import type { Env } from "./env";
import type { MailTransport } from "./mail";
import type { Budget, RateLimiter } from "./ratelimit";
import type { FileStore } from "./services/fileStore";
import type { UploadDesk } from "./services/files";

export type Exposure = "public" | "internal";

export type Deps = {
  db: Db;
  env: Env;
  mail: MailTransport;
  now: () => Date;
  /**
   * Where proposals' files are kept (spec 05, §1.5), or null where the server runs without
   * files (FILES_DIR is not set): no file is then taken or sent.
   */
  files: FileStore | null;
  /** How many uploads are being read and worked on at this moment (services/files.ts). */
  uploads: UploadDesk;
  limits: {
    linkPerEmail: RateLimiter;
    linkPerIp: RateLimiter;
    codePerIp: RateLimiter;
    writesPerPerson: RateLimiter;
    invitationLinksPerIp: RateLimiter;
    /** The address check of "Add a person" (spec 05, §1.3), for each person who asks. */
    addressChecksPerPerson: RateLimiter;
    /**
     * Uploads (spec 05, §1.5): how many one person sends and one proposal is sent in a
     * window, and how many bytes are read for each. FILES has the numbers.
     */
    uploadsPerPerson: RateLimiter;
    uploadsPerProposal: RateLimiter;
    uploadBytesPerPerson: Budget;
    uploadBytesPerProposal: Budget;
    /**
     * What one person has put on the disk in a day, as stored, whether or not they removed
     * it since (FILES.megabytesStoredPerDay). Kept in memory like the others: a restart
     * forgets it, and what the directory holds in all, which is measured, does not.
     */
    storedBytesPerPerson: Budget;
  };
};

export type AppEnv = {
  Variables: { viewer: Viewer; deps: Deps; exposure: Exposure; clientIp: string };
};
