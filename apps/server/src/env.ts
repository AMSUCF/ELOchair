import { randomBytes } from "node:crypto";
import { relative, resolve } from "node:path";
import { FILES } from "@elochair/schema";
import { z } from "zod";

const bool = z
  .enum(["0", "1", "true", "false"])
  .default("0")
  .transform((v) => v === "1" || v === "true");

export const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /** Postgres connection string. Unset: PGlite (in memory, or in DATA_DIR when set). */
  DATABASE_URL: z.string().optional(),
  DATA_DIR: z.string().optional(),
  /** The origin people use in their browsers; magic links and the CSRF check use it. */
  APP_ORIGIN: z.url().default("http://localhost:5173"),
  PUBLIC_HOST: z.string().default("0.0.0.0"),
  PUBLIC_PORT: z.coerce.number().int().default(8080),
  /** The internal listener serves tier C (content) agents. Never expose it publicly. */
  INTERNAL_HOST: z.string().default("127.0.0.1"),
  INTERNAL_PORT: z.coerce.number().int().default(8081),
  /** Trust X-Forwarded-For from the reverse proxy (Caddy) for client IPs. */
  TRUST_PROXY: bool,
  MAIL_TRANSPORT: z.enum(["log", "memory", "smtp"]).default("log"),
  /** e.g. smtp://user:pass@smtp.example.org:587 */
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default("ELOchair <no-reply@eliterature.org>"),
  /**
   * Where the files people add to proposals are kept (spec 05, §1.5): a directory on the
   * server's disk, beside the database and never inside it. In production it is a volume of
   * its own (deploy/docker-compose.yml). Set and not usable (it cannot be made, or the server
   * cannot write to it), the server does not start, and says why. Unset: the server runs
   * without files, and an upload is refused in plain words (503 `files_unavailable`).
   */
  FILES_DIR: z.string().min(1).optional(),
  /**
   * The most megabytes FILES_DIR may hold in all, everything in it counted (pictures, small
   * copies, removed files that wait a day for the sweep). At it, no file is taken, and the
   * log and /healthz say so. Raise it where the disk has the room.
   */
  FILES_MAX_TOTAL_MB: z.coerce.number().int().min(1).default(FILES.maxTotalMegabytes),
  /**
   * Megabytes that must stay free on the disk that holds FILES_DIR: below it, no file is
   * taken. The disk is shared with the database and the backups.
   */
  FILES_MIN_FREE_MB: z.coerce.number().int().min(0).default(FILES.minFreeMegabytes),
  /** Directory of the built web app to serve; unset in development (Vite serves it). */
  WEB_DIST: z.string().optional(),
  /** Where the SQL migrations live; defaults to apps/server/drizzle next to the source. */
  MIGRATIONS_DIR: z.string().optional(),
  MIGRATE_ON_START: bool,
  /**
   * Server secret for keying sign-in codes (kept out of the database). Required in production;
   * elsewhere a random one is made per process (codes then stop working on restart).
   */
  SECRET_KEY: z
    .string()
    .min(32, "SECRET_KEY must be at least 32 characters (openssl rand -hex 32)")
    .optional(),
  /** Development and tests only: load the ELO configurations and the synthetic sandbox at boot. */
  SEED_ON_START: bool,
  /** Test-only helpers such as reading the outbox. Refused unless NODE_ENV is test. */
  ENABLE_TEST_ENDPOINTS: bool,
});
export type Env = z.infer<typeof Env> & { SECRET_KEY: string };

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = Env.parse(source);
  if (!parsed.SECRET_KEY && parsed.NODE_ENV === "production") {
    throw new Error("SECRET_KEY is required in production (generate with: openssl rand -hex 32)");
  }
  const env: Env = { ...parsed, SECRET_KEY: parsed.SECRET_KEY ?? randomBytes(32).toString("hex") };
  if (env.MAIL_TRANSPORT === "smtp" && !env.SMTP_URL) {
    throw new Error("MAIL_TRANSPORT=smtp needs SMTP_URL");
  }
  if (env.SEED_ON_START && env.NODE_ENV === "production") {
    throw new Error("SEED_ON_START is not allowed in production");
  }
  if (env.ENABLE_TEST_ENDPOINTS && env.NODE_ENV !== "test") {
    throw new Error("ENABLE_TEST_ENDPOINTS is only allowed when NODE_ENV=test");
  }
  // The files people add to proposals are sent by the app alone, to whoever may see them.
  // Kept inside the directory the web app is served from, they would be sent to anyone who
  // asked for them by name: the two are never the same place, nor one inside the other.
  if (env.FILES_DIR && env.WEB_DIST) {
    const within = (inner: string, outer: string) => {
      const path = relative(resolve(outer), resolve(inner));
      return path === "" || (!path.startsWith("..") && !path.startsWith("/"));
    };
    if (within(env.FILES_DIR, env.WEB_DIST) || within(env.WEB_DIST, env.FILES_DIR)) {
      throw new Error(
        `FILES_DIR (${env.FILES_DIR}) and WEB_DIST (${env.WEB_DIST}) must not be the same directory or one inside the other: the files people add to proposals would be served to anyone`,
      );
    }
  }
  return env;
}
