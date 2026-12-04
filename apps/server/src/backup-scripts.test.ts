/**
 * The backup scripts in deploy/, run for real with sh and bash. They are tested here so that
 * `npm run check` covers the retention policy and the backup's failure paths. The round trip
 * against Postgres, and the policy under dash/mawk and busybox, are in deploy/test/backup-e2e.sh.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { getTableConfig } from "drizzle-orm/pg-core";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { pageImages, submissionFiles } from "./db/schema";

const RETENTION = fileURLToPath(new URL("../../../deploy/backup-retention.sh", import.meta.url));
const BACKUP = fileURLToPath(new URL("../../../deploy/backup.sh", import.meta.url));
const UNUSED = fileURLToPath(new URL("../../../deploy/backup-files.sh", import.meta.url));
const README = fileURLToPath(new URL("../../../deploy/README.md", import.meta.url));
const PATH = process.env.PATH ?? "";

/** Neither script is for Windows; elsewhere a missing shell is a failure, not a skip. */
const posix = process.platform !== "win32";
/** backup.sh locks only where flock is installed (the postgres image has it; macOS does not). */
const hasFlock = posix && spawnSync("flock", ["--version"]).status === 0;
/** The copy off the server is by rsync, which a development machine may not have. */
const hasRsync = posix && spawnSync("rsync", ["--version"]).status === 0;
/** The version before the SHA-256 came to the backups: its scripts are run against ours. */
const BEFORE_HASHES = "8e8dfdf";
const REPO = fileURLToPath(new URL("../../../", import.meta.url));
/** Whether that version's scripts can be read out of the repository's history here. */
const hasOldScripts =
  posix &&
  spawnSync("git", ["cat-file", "-e", `${BEFORE_HASHES}:deploy/backup.sh`], { cwd: REPO })
    .status === 0;
/** Where the tool that computes a SHA-256 is, on this machine. */
const realSha256sum = posix
  ? spawnSync("sh", ["-c", "command -v sha256sum"], { encoding: "utf8" }).stdout.trim()
  : "";
/**
 * A directory that holds every command this machine's PATH has except the two that compute a
 * SHA-256: a machine on which neither is installed.
 */
function toolsWithoutHashes(into: string): string {
  mkdirSync(into);
  for (const from of PATH.split(":").filter(Boolean)) {
    let names: string[] = [];
    try {
      names = readdirSync(from);
    } catch {}
    for (const name of names) {
      if (name === "sha256sum" || name === "shasum") continue;
      // The first directory that has a command is the one whose command it is.
      try {
        symlinkSync(join(from, name), join(into, name));
      } catch {}
    }
  }
  return into;
}

interface Keep {
  hourly: number;
  daily: number;
  weekly: number;
  monthly: number;
}
const DEFAULTS: Keep = { hourly: 48, daily: 14, weekly: 8, monthly: 12 };
const OFF: Keep = { hourly: 0, daily: 0, weekly: 0, monthly: 0 };

const keepEnv = (k: Partial<Record<keyof Keep, number | string>>) => ({
  ...(k.hourly === undefined ? {} : { BACKUP_KEEP_HOURLY: String(k.hourly) }),
  ...(k.daily === undefined ? {} : { BACKUP_KEEP_DAILY: String(k.daily) }),
  ...(k.weekly === undefined ? {} : { BACKUP_KEEP_WEEKLY: String(k.weekly) }),
  ...(k.monthly === undefined ? {} : { BACKUP_KEEP_MONTHLY: String(k.monthly) }),
});

/** Runs the policy script; `names` go in on standard input, one per line. */
function retention(
  mode: string,
  names: string[],
  keep: Partial<Record<keyof Keep, number | string>> = {},
) {
  const r = spawnSync("sh", [RETENTION, mode], {
    input: names.map((n) => `${n}\n`).join(""),
    env: { PATH, ...keepEnv(keep) },
    encoding: "utf8",
  });
  // A script that refuses its settings may exit before it has read every name: not an error here.
  if (r.error && (r.error as NodeJS.ErrnoException).code !== "EPIPE") throw r.error;
  return { status: r.status, out: r.stdout.split("\n").filter(Boolean), err: r.stderr };
}

const name = (iso: string) => `elochair-${iso.replace(/[-:]/g, "")}.dump`;
const at = (seconds: number) => name(`${new Date(seconds * 1000).toISOString().slice(0, 19)}Z`);
const seconds = (iso: string) => Date.parse(iso) / 1000;

// The policy again, written independently and with real calendar dates, to check the script by.
const NAME = /^elochair-(\d{4})(\d{2})(\d{2})T(\d{2})\d{4}Z\.dump$/;
function isoWeek(year: number, month: number, day: number): string {
  // ISO 8601: weeks start on Monday, and a week belongs to the year that holds its Thursday.
  const d = new Date(Date.UTC(year, month - 1, day));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const week = Math.ceil(((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${week}`;
}
function expectedToStay(names: string[], k: Keep): string[] {
  const newestFirst = [...new Set(names.filter((n) => NAME.test(n)))].sort().reverse();
  const stay = new Set(newestFirst.slice(0, 1));
  const tiers: [number, (m: RegExpExecArray) => string][] = [
    [k.hourly, (m) => `${m[1]}${m[2]}${m[3]}T${m[4]}`],
    [k.daily, (m) => `${m[1]}${m[2]}${m[3]}`],
    [k.weekly, (m) => isoWeek(Number(m[1]), Number(m[2]), Number(m[3]))],
    [k.monthly, (m) => `${m[1]}${m[2]}`],
  ];
  for (const [limit, periodOf] of tiers) {
    const periods: string[] = [];
    for (const n of newestFirst) {
      const period = periodOf(NAME.exec(n)!);
      if (periods.includes(period)) continue;
      if (periods.length >= limit) break;
      periods.push(period);
      stay.add(n);
    }
  }
  return [...stay].sort().reverse();
}
const bound = (k: Keep) => Math.max(1, k.hourly + k.daily + k.weekly + k.monthly);

/** A small deterministic generator, so the long simulations are the same on every run. */
function random(seed: number) {
  let s = seed;
  return (below: number) => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((s / 2_147_483_648) * below);
  };
}

describe.skipIf(!posix)("deploy/backup-retention.sh: which dumps stay", () => {
  it("keeps the newest dump of each of the latest N hours, days, weeks and months that have one", () => {
    const names = [
      name("2027-03-10T14:20:00Z"), // newest of its hour: hourly 1, daily 1, weekly 1, monthly 1
      name("2027-03-10T14:05:00Z"), // same hour, older: goes
      name("2027-03-10T13:00:00Z"), // hourly 2
      name("2027-03-10T09:00:00Z"), // a third hour: goes
      name("2027-03-09T23:00:00Z"), // daily 2
      name("2027-03-09T08:00:00Z"), // goes
      name("2027-03-07T23:00:00Z"), // Sunday, so the week before: weekly 2
      name("2027-03-01T23:00:00Z"), // Monday of that same week: goes
      name("2027-02-28T23:00:00Z"), // a third week, but monthly 2
      name("2027-02-01T00:00:00Z"), // goes
      name("2027-01-31T23:00:00Z"), // a third month: goes
    ];
    const keep = { hourly: 2, daily: 2, weekly: 2, monthly: 2 };
    const stay = [
      name("2027-03-10T14:20:00Z"),
      name("2027-03-10T13:00:00Z"),
      name("2027-03-09T23:00:00Z"),
      name("2027-03-07T23:00:00Z"),
      name("2027-02-28T23:00:00Z"),
    ];
    expect(retention("keep", names, keep)).toMatchObject({ status: 0, out: stay });
    expect(retention("prune", names, keep).out).toEqual(names.filter((n) => !stay.includes(n)));
    expect(expectedToStay(names, keep)).toEqual(stay);
  });

  it("uses 48 hourly, 14 daily, 8 weekly and 12 monthly unless told otherwise: 82 at most", () => {
    // Three years of hourly dumps, with a burst of manual ones every so often.
    const names: string[] = [];
    for (let t = seconds("2025-01-01T00:00:00Z"); t < seconds("2028-01-01T00:00:00Z"); t += 3600) {
      names.push(at(t));
      if ((t / 3600) % 101 === 0) names.push(at(t + 600), at(t + 1200), at(t + 1800));
    }
    const { status, out } = retention("keep", names);
    expect(status).toBe(0);
    expect(out).toEqual(expectedToStay(names, DEFAULTS));
    expect(out.length).toBeLessThanOrEqual(82);
    expect(out.length).toBeGreaterThan(60);
    expect(retention("prune", names).out).toHaveLength(names.length - out.length);
  });

  it("counts periods that hold a dump, not time on the clock: a gap ages nothing out", () => {
    const names = [
      name("2027-06-20T10:00:00Z"),
      name("2027-06-05T10:00:00Z"),
      name("2027-06-01T10:00:00Z"),
      name("2027-05-31T10:00:00Z"),
    ];
    expect(retention("keep", names, { ...OFF, daily: 3 }).out).toEqual(names.slice(0, 3));
    expect(retention("keep", names, { ...OFF, hourly: 4 }).out).toEqual(names);
  });

  it("with only the hourly tier on, keeps the newest dump of each of the latest N hours", () => {
    const hourly = Array.from({ length: 30 }, (_, i) =>
      at(seconds("2027-03-10T12:00:00Z") - i * 3600),
    );
    // One dump an hour: exactly the latest N dumps.
    expect(retention("keep", hourly, { ...OFF, hourly: 7 }).out).toEqual(hourly.slice(0, 7));
    expect(retention("prune", hourly, { ...OFF, hourly: 7 }).out).toEqual(hourly.slice(7));
    // Extra dumps inside an hour do not take a place each: that hour still counts once.
    const extra = [name("2027-03-10T12:40:00Z"), name("2027-03-10T12:20:00Z"), ...hourly];
    expect(retention("keep", extra, { ...OFF, hourly: 7 }).out).toEqual([
      name("2027-03-10T12:40:00Z"),
      ...hourly.slice(1, 7),
    ]);
  });

  it("turns a tier off at 0, and always keeps the single newest dump", () => {
    const names = Array.from({ length: 90 * 24 }, (_, i) =>
      at(seconds("2027-03-10T12:00:00Z") - i * 3600),
    );
    expect(retention("keep", names, OFF).out).toEqual([names[0]]);
    expect(retention("prune", names, OFF).out).toEqual(names.slice(1));
    for (const tier of ["hourly", "daily", "weekly", "monthly"] as const) {
      const only = { ...OFF, [tier]: 3 };
      const { out } = retention("keep", names, only);
      expect(out).toEqual(expectedToStay(names, only));
      expect(out).toHaveLength(3);
    }
  });

  it("groups by ISO 8601 week, across the turn of the year", () => {
    const names = [
      name("2027-01-04T00:00:00Z"), // Monday: 2027-W01
      name("2027-01-03T23:59:59Z"), // Sunday: still 2026-W53
      name("2027-01-01T00:00:00Z"), // 2026-W53
      name("2026-12-28T00:00:00Z"), // Monday: 2026-W53
      name("2026-12-27T23:59:59Z"), // Sunday: 2026-W52
      name("2025-01-01T00:00:00Z"), // 2025-W01, which began on Monday 2024-12-30
      name("2024-12-30T00:00:00Z"), // 2025-W01
      name("2024-12-29T23:59:59Z"), // Sunday: 2024-W52
    ];
    const weekly = { ...OFF, weekly: 5 };
    expect(retention("keep", names, weekly).out).toEqual([
      name("2027-01-04T00:00:00Z"),
      name("2027-01-03T23:59:59Z"),
      name("2026-12-27T23:59:59Z"),
      name("2025-01-01T00:00:00Z"),
      name("2024-12-29T23:59:59Z"),
    ]);
    expect(expectedToStay(names, weekly)).toEqual(retention("keep", names, weekly).out);
  });

  it("agrees with the policy written out independently, and never keeps more than the sum of the tiers", () => {
    const setting = fc.integer({ min: 0, max: 6 });
    const moment = fc
      .record({
        base: fc.constantFrom("2024-12-20", "2026-12-20", "2027-02-20", "2028-02-20", "2027-06-01"),
        day: fc.integer({ min: 0, max: 100 }),
        hour: fc.constantFrom(0, 1, 11, 23),
        second: fc.constantFrom(0, 1, 900, 3599),
      })
      .map((m) => at(seconds(`${m.base}T00:00:00Z`) + m.day * 86_400 + m.hour * 3600 + m.second));
    fc.assert(
      fc.property(
        fc.array(moment, { maxLength: 60 }),
        fc.record({ hourly: setting, daily: setting, weekly: setting, monthly: setting }),
        (names, keep) => {
          const stay = retention("keep", names, keep).out;
          const go = retention("prune", names, keep).out;
          expect(stay).toEqual(expectedToStay(names, keep));
          expect([...stay, ...go].sort()).toEqual([...new Set(names)].sort());
          expect(stay.length).toBeLessThanOrEqual(bound(keep));
          if (names.length > 0) expect(stay[0]).toBe([...names].sort().reverse()[0]);
        },
      ),
      { numRuns: 150 },
    );
  }, 120_000);

  it.each([
    ["a small set", { hourly: 4, daily: 3, weekly: 2, monthly: 2 }, 400],
    ["the defaults", DEFAULTS, 400],
  ])(
    "stays within the bound over many backup runs, with manual dumps in between: %s",
    (_, keep, runs) => {
      // What the backup service does, run after run: add a dump, then delete what the policy says.
      const next = random(runs + keep.hourly);
      let present: string[] = [];
      let model: string[] = [];
      let t = seconds("2026-11-01T00:00:00Z");
      let most = 0;
      for (let run = 0; run < runs; run++) {
        const kind = next(20);
        // Mostly the hourly schedule; sometimes a manual dump minutes later, inside the same hour;
        // sometimes the service was down for days or weeks.
        t += kind < 12 ? 3600 : kind < 17 ? 60 + next(900) : (1 + next(40)) * 86_400 + next(86_400);
        present = [...present, at(t)];
        const go = retention("prune", present, keep);
        expect(go.status).toBe(0);
        present = present.filter((n) => !go.out.includes(n));
        model = expectedToStay([...model, at(t)], keep);
        expect([...present].sort().reverse()).toEqual(model);
        expect(present.length).toBeLessThanOrEqual(bound(keep));
        expect(present).toContain(at(t));
        most = Math.max(most, present.length);
      }
      // The simulation must come close to the bound, or it shows nothing.
      expect(most).toBeGreaterThan(bound(keep) / 2);
    },
    120_000,
  );

  it("ignores every name that is not exactly one of ours, and never prints it", () => {
    const ours = [name("2027-03-10T12:00:00Z"), name("2027-03-09T12:00:00Z")];
    const others = [
      "elochair-manual.dump",
      "elochair-before-upgrade-20270310T120000Z.dump",
      "elochair-20270310T120000Z.dump.partial",
      "elochair-20270310T120000Z.dump.bak",
      "elochair-2027031T0120000Z.dump",
      "elochair-20270310t120000z.dump",
      "elochair-20270310T120000.dump",
      "elochair-20270310T1200000Z.dump",
      "other-20270310T120000Z.dump",
      "backups/elochair-20270310T120000Z.dump",
      "elochair-20270310T120000Z.dump ",
      " elochair-20270310T120000Z.dump",
      "elochair-20270310T12000xZ.dump",
      "notes.txt",
      "",
    ];
    const names = [...others, ...ours, ...others];
    expect(retention("keep", names, { ...OFF, hourly: 1 }).out).toEqual([ours[0]]);
    expect(retention("prune", names, { ...OFF, hourly: 1 }).out).toEqual([ours[1]]);
    expect(retention("keep", others, DEFAULTS)).toMatchObject({ status: 0, out: [] });
    expect(retention("prune", others, OFF)).toMatchObject({ status: 0, out: [] });
    expect(retention("keep", [], DEFAULTS)).toMatchObject({ status: 0, out: [] });
  });

  it("passes over a name whose date or time cannot exist, as it does any name that is not ours", () => {
    const real = [name("2027-03-10T12:00:00Z"), name("2027-03-09T12:00:00Z")];
    const impossible = [
      "elochair-20270231T120000Z.dump", // 31 February
      "elochair-20270229T120000Z.dump", // 2027 is not a leap year
      "elochair-20271301T120000Z.dump", // a thirteenth month
      "elochair-20270300T120000Z.dump", // day 0
      "elochair-20270310T240000Z.dump", // 24 o'clock
      "elochair-20270310T126000Z.dump", // minute 60
      "elochair-99999999T999999Z.dump",
    ];
    const names = [...impossible, ...real];
    expect(retention("keep", names, { ...OFF, hourly: 1 }).out).toEqual([real[0]]);
    expect(retention("prune", names, { ...OFF, hourly: 1 }).out).toEqual([real[1]]);
    expect(retention("keep", impossible, DEFAULTS)).toMatchObject({ status: 0, out: [] });
    expect(retention("prune", impossible, OFF)).toMatchObject({ status: 0, out: [] });
    // 29 February is a date in a leap year.
    const leapDay = "elochair-20280229T120000Z.dump";
    expect(retention("keep", [leapDay], OFF).out).toEqual([leapDay]);
  });

  it("counts a name once however often it is listed", () => {
    const names = [name("2027-03-10T12:00:00Z"), name("2027-03-09T12:00:00Z")];
    expect(retention("keep", [...names, ...names], { ...OFF, hourly: 2 }).out).toEqual(names);
  });

  it("prints nothing and fails on a setting that is not a whole number", () => {
    const names = Array.from({ length: 200 }, (_, i) =>
      at(seconds("2027-03-10T12:00:00Z") - i * 3600),
    );
    for (const bad of ["many", "-1", "1.5", "3 ", "1e2", "0x10"]) {
      for (const tier of ["hourly", "daily", "weekly", "monthly"] as const) {
        for (const mode of ["keep", "prune"]) {
          const r = retention(mode, names, { [tier]: bad });
          expect(r.status, `${tier}=${bad}`).not.toBe(0);
          expect(r.out).toEqual([]);
          expect(r.err).toContain("whole number");
        }
      }
    }
    // Leading zeros are still whole numbers.
    expect(retention("keep", names, { ...OFF, hourly: "007" }).out).toHaveLength(7);
  });

  it("prints nothing and fails when it is not told whether to keep or prune", () => {
    const names = [name("2027-03-10T12:00:00Z"), name("2027-03-09T12:00:00Z")];
    for (const mode of ["", "delete", "--help"]) {
      const r = retention(mode, names, OFF);
      expect(r.status).not.toBe(0);
      expect(r.out).toEqual([]);
    }
  });
});

describe.skipIf(!posix)("deploy/backup.sh: taking, pruning and watching dumps", () => {
  let dir: string;
  let backups: string;
  const NOW = seconds("2027-03-10T12:00:00Z");

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "elochair-backup-test-"));
    backups = join(dir, "backups");
    mkdirSync(backups);
    // Stand-ins for the Postgres tools: the real ones are exercised by deploy/test/backup-e2e.sh.
    mkdirSync(join(dir, "bin"));
    const stub = (tool: string, body: string) => {
      writeFileSync(join(dir, "bin", tool), `#!/bin/sh\n${body}\n`);
      chmodSync(join(dir, "bin", tool), 0o755);
    };
    stub(
      "pg_dump",
      [
        'for a in "$@"; do case "$a" in --file=*) out=$(printf "%s" "$a" | cut -d= -f2-) ;; esac; done',
        'echo "half a dump" > "$out"',
        'if [ -n "$STUB_PG_DUMP_FAILS" ]; then exit 1; fi',
        'echo "a whole dump" > "$out"',
      ].join("\n"),
    );
    stub("pg_restore", '[ -z "$STUB_PG_RESTORE_FAILS" ]');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function backup(args: string[], env: Record<string, string> = {}) {
    const r = spawnSync("bash", [BACKUP, ...args], {
      env: {
        PATH: `${join(dir, "bin")}:${PATH}`,
        BACKUP_DIR: backups,
        BACKUP_TEST_NOW: String(NOW),
        ...env,
      },
      encoding: "utf8",
      // A command that waits for a lock it has no business waiting for fails here, not hangs.
      timeout: 20_000,
    });
    if (r.error) throw r.error;
    return { status: r.status, out: r.stdout, err: r.stderr };
  }
  /**
   * Backups as the script leaves them: a dump, and beside it the list of the files it names.
   * These name none (the database of these tests holds no file), so each is whole as it is.
   */
  const touch = (...names: string[]) => {
    for (const n of names) {
      writeFileSync(join(backups, n), "x");
      if (/^elochair-\d{8}T\d{6}Z\.dump$/.test(n)) {
        writeFileSync(join(backups, n.replace(/\.dump$/, ".files")), "");
      }
    }
  };
  /** What is in the directory, newest first, leaving out the lists and the note of a failure. */
  const present = () =>
    readdirSync(backups)
      .filter((n) => !n.endsWith(".files") && n !== "last-failure" && n !== "last-verify")
      .sort()
      .reverse();
  const lists = () =>
    readdirSync(backups)
      .filter((n) => n.endsWith(".files"))
      .map((n) => n.replace(/\.files$/, ".dump"))
      .sort()
      .reverse();
  const ago = (s: number) => at(NOW - s);

  it("writes a dump named for the moment, private to its owner, and leaves no .partial", () => {
    const r = backup(["now"]);
    expect(r).toMatchObject({ status: 0 });
    expect(present()).toEqual([name("2027-03-10T12:00:00Z")]);
    expect(statSync(join(backups, present()[0]!)).mode & 0o777).toBe(0o600);
    expect(statSync(backups).mode & 0o777).toBe(0o700);
    expect(r.out).toContain(`wrote ${join(backups, name("2027-03-10T12:00:00Z"))}`);
  });

  it("applies the retention policy after a dump, and only to its own files", () => {
    const old = Array.from({ length: 10 }, (_, i) => ago((i + 1) * 3600));
    touch(...old, "elochair-before-upgrade.dump", "notes.txt");
    const keep = { ...OFF, hourly: 3 };
    expect(backup(["now"], keepEnv(keep)).status).toBe(0);
    expect(present()).toEqual(
      ["notes.txt", "elochair-before-upgrade.dump", at(NOW), old[0], old[1]].sort().reverse(),
    );
  });

  it("never holds more than the sum of the tiers, run after run", () => {
    const keep = { hourly: 3, daily: 2, weekly: 1, monthly: 1 };
    const next = random(7);
    let t = NOW;
    for (let run = 0; run < 60; run++) {
      t += [3600, 3600, 300, 86_400 * (1 + next(20))][next(4)]!;
      expect(backup(["now"], { ...keepEnv(keep), BACKUP_TEST_NOW: String(t) }).status).toBe(0);
      expect(present().length).toBeLessThanOrEqual(7);
      expect(present()[0]).toBe(at(t));
    }
  }, 60_000);

  it("leaves no dump, deletes nothing and says so when pg_dump fails", () => {
    const old = Array.from({ length: 5 }, (_, i) => ago((i + 1) * 3600));
    touch(...old);
    const r = backup(["now"], { ...keepEnv({ ...OFF, hourly: 1 }), STUB_PG_DUMP_FAILS: "1" });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("FAILED");
    expect(present()).toEqual(old);
  });

  /** A stand-in for sync that records what it was asked to write through, and can refuse. */
  const stubSync = () => {
    writeFileSync(
      join(dir, "bin", "sync"),
      [
        "#!/bin/sh",
        `echo "$1" >> "${join(dir, "synced")}"`,
        'if [ "$STUB_SYNC_FAILS" = file ] && [ -f "$1" ]; then echo "sync: error syncing" >&2; exit 1; fi',
        'case "$STUB_SYNC_FAILS:$1" in dump:*.dump.partial | list:*.files.partial) echo "sync: error syncing" >&2; exit 1 ;; esac',
        'if [ "$STUB_SYNC_FAILS" = directory ] && [ -d "$1" ]; then echo "sync: error syncing" >&2; exit 1; fi',
        "exit 0",
        "",
      ].join("\n"),
    );
    chmodSync(join(dir, "bin", "sync"), 0o755);
  };

  it("writes the dump through to the disk, then its name, before anything older goes", () => {
    stubSync();
    const old = Array.from({ length: 5 }, (_, i) => ago((i + 1) * 3600));
    touch(...old);
    expect(backup(["now"], keepEnv({ ...OFF, hourly: 1 })).status).toBe(0);
    // The list of the dump's files, the dump, and then the two names.
    expect(readFileSync(join(dir, "synced"), "utf8").split("\n").filter(Boolean)).toEqual([
      `${join(backups, at(NOW)).replace(/\.dump$/, ".files")}.partial`,
      `${join(backups, at(NOW))}.partial`,
      backups,
    ]);
    expect(present()).toEqual([at(NOW)]);
    expect(lists()).toEqual([at(NOW)]);
  });

  it("discards a dump the disk did not take, and deletes nothing", () => {
    stubSync();
    const old = Array.from({ length: 5 }, (_, i) => ago((i + 1) * 3600));
    touch(...old);
    for (const [fails, said] of [
      ["dump", "FAILED: the new dump could not be written through to the disk"],
      ["list", "FAILED: the copies of the files could not be written through to the disk"],
      ["file", "could not be written through to the disk"],
    ] as const) {
      const r = backup(["now"], { ...keepEnv({ ...OFF, hourly: 1 }), STUB_SYNC_FAILS: fails });
      expect([fails, r.status]).not.toEqual([fails, 0]);
      expect(r.out).toContain(said);
      // No final name, no .partial left behind, and every older dump still there with its list.
      expect(present()).toEqual(old);
      expect(lists()).toEqual(old);
    }
  });

  it("deletes nothing when the new dump's name could not be written through to the disk", () => {
    stubSync();
    const old = Array.from({ length: 5 }, (_, i) => ago((i + 1) * 3600));
    touch(...old);
    const r = backup(["now"], { ...keepEnv({ ...OFF, hourly: 1 }), STUB_SYNC_FAILS: "directory" });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("no older dump was deleted");
    expect(present()).toEqual([at(NOW), ...old]);
  });

  it("discards a dump that does not read back, and deletes nothing", () => {
    const old = Array.from({ length: 5 }, (_, i) => ago((i + 1) * 3600));
    touch(...old);
    const r = backup(["now"], { ...keepEnv({ ...OFF, hourly: 1 }), STUB_PG_RESTORE_FAILS: "1" });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("FAILED");
    expect(present()).toEqual(old);
  });

  it("still takes the dump, but deletes nothing, when a retention setting is not valid", () => {
    const old = Array.from({ length: 5 }, (_, i) => ago((i + 1) * 3600));
    touch(...old);
    const r = backup(["now"], { BACKUP_KEEP_DAILY: "lots" });
    expect(r.status).toBe(0);
    expect(r.out).toContain("ERROR");
    expect(present()).toEqual([at(NOW), ...old]);
    expect(backup(["prune"], { BACKUP_KEEP_DAILY: "lots" }).status).not.toBe(0);
    expect(present()).toEqual([at(NOW), ...old]);
  });

  it("prune --dry-run names what would go and deletes nothing", () => {
    const old = Array.from({ length: 5 }, (_, i) => ago(i * 3600));
    touch(...old);
    const r = backup(["prune", "--dry-run"], keepEnv({ ...OFF, hourly: 2 }));
    expect(r.status).toBe(0);
    expect(r.out.trim().split("\n")).toEqual(
      old.slice(2).map((n) => `would delete ${join(backups, n)}`),
    );
    expect(present()).toEqual(old);
    expect(backup(["prune"], keepEnv({ ...OFF, hourly: 2 })).status).toBe(0);
    expect(present()).toEqual(old.slice(0, 2));
  });

  it.skipIf(!hasFlock)(
    "a prune run by hand waits for a dump or a restore that holds the directory; a dry run does not",
    async () => {
      const old = Array.from({ length: 4 }, (_, i) => ago(i * 3600));
      touch(...old);
      const keep = keepEnv({ ...OFF, hourly: 1 });
      const held = join(dir, "held");
      const release = join(dir, "release");
      // Stands in for a dump in progress: it holds the directory's lock until it is told to let go.
      const holder = spawn("flock", [
        backups,
        "sh",
        "-c",
        `touch "${held}"; while [ ! -e "${release}" ]; do sleep 0.05; done`,
      ]);
      const holderGone = new Promise((resolve) => holder.on("exit", resolve));
      try {
        while (!existsSync(held)) await new Promise((resolve) => setTimeout(resolve, 20));

        // A dry run only reads: it answers at once, lock or no lock.
        const dry = backup(["prune", "--dry-run"], keep);
        expect(dry.status).toBe(0);
        expect(dry.out.trim().split("\n")).toHaveLength(3);
        expect(present()).toEqual(old);

        const pruning = spawn("bash", [BACKUP, "prune"], {
          env: {
            PATH: `${join(dir, "bin")}:${PATH}`,
            BACKUP_DIR: backups,
            BACKUP_TEST_NOW: String(NOW),
            ...keep,
          },
        });
        let ended = false;
        const status = new Promise<number | null>((resolve) =>
          pruning.on("exit", (code) => {
            ended = true;
            resolve(code);
          }),
        );
        // Long enough for an unlocked prune to have finished many times over.
        await new Promise((resolve) => setTimeout(resolve, 1500));
        expect(ended).toBe(false);
        expect(present()).toEqual(old);

        writeFileSync(release, "");
        expect(await status).toBe(0);
        expect(present()).toEqual(old.slice(0, 1));
      } finally {
        writeFileSync(release, "");
        await holderGone;
      }
    },
    20_000,
  );

  it("prunes nothing, and waits for nothing, where there is no backup directory yet", () => {
    const r = backup(["prune"], { BACKUP_DIR: join(dir, "not-there") });
    expect(r.status).toBe(0);
    // It stops before the policy is asked anything: it never goes on without the lock.
    expect(r.out).toContain("nothing to prune");
    expect(existsSync(join(dir, "not-there"))).toBe(false);
  });

  it.skipIf(!hasFlock)(
    "refuses, at once, work that needs the lock where there is no directory to lock",
    () => {
      const elsewhere = join(dir, "elsewhere.dump");
      writeFileSync(elsewhere, "x");
      const r = backup(["restore", "--into", "elochair_check", elsewhere], {
        BACKUP_DIR: join(dir, "not-there"),
        PGDATABASE: "elochair",
      });
      expect(r.status).not.toBe(0);
      expect(r.out).toContain("cannot be locked");
      expect(existsSync(join(dir, "not-there"))).toBe(false);
    },
  );

  it("removes a .partial left over for more than a day, going by its name and not its file time", () => {
    const stale = `${ago(86_400 + 60)}.partial`;
    const recent = `${ago(86_400 - 60)}.partial`;
    touch(stale, recent, ago(0));
    // File times say the opposite of the names, as they would after a copy.
    utimesSync(join(backups, stale), NOW, NOW);
    utimesSync(join(backups, recent), NOW - 10 * 86_400, NOW - 10 * 86_400);
    expect(backup(["prune"]).status).toBe(0);
    expect(present()).toEqual([recent, ago(0)].sort().reverse());
  });

  it("takes a dump from the loop only when the newest is older than the interval", () => {
    touch(ago(59 * 60));
    expect(backup(["tick"]).status).toBe(0);
    expect(present()).toEqual([ago(59 * 60)]);
    expect(backup(["tick"], { BACKUP_INTERVAL_MINUTES: "30" }).status).toBe(0);
    expect(present()).toEqual([at(NOW), ago(59 * 60)]);
  });

  it("takes the first dump at once, and reports a failed attempt to the loop", () => {
    expect(backup(["tick"], { STUB_PG_DUMP_FAILS: "1" }).status).not.toBe(0);
    expect(present()).toEqual([]);
    expect(backup(["tick"]).status).toBe(0);
    expect(present()).toEqual([at(NOW)]);
  });

  it("is unhealthy at once when the last backup failed, however recent the one before it, and tries again on the next round", () => {
    touch(ago(60));
    expect(backup(["healthy"]).status).toBe(0);
    const failed = backup(["now"], { STUB_PG_DUMP_FAILS: "1" });
    expect(failed.status).not.toBe(0);
    // No waiting for the newest dump to grow old: the health check says no, and why.
    expect(backup(["healthy"])).toMatchObject({
      status: 1,
      out: expect.stringContaining("the last backup failed: "),
    });
    expect(backup(["healthy"]).out).toContain("pg_dump did not finish");
    expect(present()).toEqual([ago(60)]);
    // The loop does not wait for the interval either: the next round is the next attempt.
    expect(backup(["tick"], { STUB_PG_DUMP_FAILS: "1" }).status).not.toBe(0);
    expect(backup(["tick"]).status).toBe(0);
    expect(present()).toEqual([at(NOW), ago(60)]);
    expect(backup(["healthy"]).status).toBe(0);
    // And with nothing failed and a whole backup just taken, the round after that takes none.
    expect(backup(["tick"], { STUB_PG_DUMP_FAILS: "1" }).status).toBe(0);
  });

  it("a dump with no list beside it is a database-only backup: the health check says so, and the next round takes a whole one", () => {
    // As an earlier version of the script left it, or as someone copied it here.
    writeFileSync(join(backups, ago(600)), "x");
    expect(backup(["healthy"])).toMatchObject({
      status: 1,
      out: expect.stringContaining(`${ago(600)}, is a database-only backup`),
    });
    expect(backup(["list"]).out.trim()).toBe(`${ago(600)}  1 bytes  database only`);
    expect(backup(["tick"]).status).toBe(0);
    expect(present()).toEqual([at(NOW), ago(600)]);
    expect(lists()).toEqual([at(NOW)]);
    expect(backup(["healthy"]).status).toBe(0);
  });

  it("is healthy while the newest dump is within two intervals and five minutes", () => {
    expect(backup(["healthy"])).toMatchObject({
      status: 1,
      out: expect.stringContaining("no dump"),
    });
    touch(ago(125 * 60));
    expect(backup(["healthy"]).status).toBe(0);
    rmSync(join(backups, ago(125 * 60)));
    touch(ago(126 * 60));
    expect(backup(["healthy"])).toMatchObject({
      status: 1,
      out: expect.stringContaining("126 min old"),
    });
    expect(backup(["healthy"], { BACKUP_INTERVAL_MINUTES: "120" }).status).toBe(0);
    expect(backup(["healthy"], { BACKUP_MAX_AGE_MINUTES: "10" }).status).toBe(1);
  });

  it("is unhealthy when a retention setting is not valid, because dumps then pile up", () => {
    touch(ago(60));
    expect(backup(["healthy"]).status).toBe(0);
    expect(backup(["healthy"], { BACKUP_KEEP_WEEKLY: "-2" })).toMatchObject({
      status: 1,
      out: expect.stringContaining("retention settings are not valid"),
    });
  });

  it("does not take a dump stamped in the future, from a clock that was wrong, for a recent one", () => {
    touch(at(NOW + 400 * 86_400));
    expect(backup(["healthy"]).status).toBe(1);
    expect(backup(["tick"]).status).toBe(0);
    expect(existsSync(join(backups, at(NOW)))).toBe(true);
    expect(backup(["healthy"]).status).toBe(0);
  });

  it("says so, and fails, when dumps from a wrong clock crowd out the one just written", () => {
    touch(at(NOW + 400 * 86_400), at(NOW + 401 * 86_400));
    const r = backup(["now"], keepEnv({ ...OFF, hourly: 2 }));
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("pruned as soon as it was written");
    expect(backup(["healthy"]).status).toBe(1);
  });

  it("leaves a file whose date cannot exist alone: it is never pruned and never in the way", () => {
    const impossible = [
      "elochair-20270231T120000Z.dump",
      "elochair-20270310T116000Z.dump",
      "elochair-99999999T999999Z.dump",
      // By plain arithmetic this one was left more than a day ago; it is not ours to remove.
      "elochair-20260231T120000Z.dump.partial",
    ];
    const old = Array.from({ length: 5 }, (_, i) => ago((i + 1) * 3600));
    touch(...impossible, ...old);
    const keep = keepEnv({ ...OFF, hourly: 2 });
    expect(backup(["prune", "--dry-run"], keep).out.trim().split("\n")).toEqual(
      old.slice(2).map((n) => `would delete ${join(backups, n)}`),
    );
    expect(backup(["prune"], keep).status).toBe(0);
    expect(present()).toEqual([...impossible, old[0], old[1]].sort().reverse());
    expect(backup(["now"], keep).status).toBe(0);
    expect(present()).toEqual([...impossible, at(NOW), old[0]].sort().reverse());
    const listed = backup(["list"]).out;
    expect(listed).toContain(at(NOW));
    for (const n of impossible) expect(listed).not.toContain(n);
  });

  it("does not take a file whose date cannot exist for a recent dump", () => {
    // By plain arithmetic, minute 60 of eleven o'clock would be this very moment.
    touch("elochair-20270310T116000Z.dump");
    expect(backup(["healthy"])).toMatchObject({
      status: 1,
      out: expect.stringContaining("no dump"),
    });
    expect(backup(["tick"]).status).toBe(0);
    expect(existsSync(join(backups, at(NOW)))).toBe(true);
    expect(backup(["healthy"]).status).toBe(0);
  });

  it("refuses to run with an interval that is not a whole number of minutes", () => {
    for (const bad of ["soon", "0", "-5", "1.5"]) {
      expect(backup(["now"], { BACKUP_INTERVAL_MINUTES: bad }).status).toBe(2);
    }
    expect(present()).toEqual([]);
  });

  it("lists the dumps newest first, each with what it has beside it, and then what was set aside", () => {
    touch(ago(7200), ago(0), ago(3600), "elochair-manual.dump", "before-the-deadline.dump");
    rmSync(join(backups, ago(3600).replace(/\.dump$/, ".files")));
    expect(backup(["list"]).out.trim().split("\n")).toEqual([
      `${ago(0)}  1 bytes  0 files`,
      `${ago(3600)}  1 bytes  database only`,
      `${ago(7200)}  1 bytes  0 files`,
      "before-the-deadline.dump  1 bytes  database only  (set aside)",
    ]);
  });
});

describe.skipIf(!posix)("deploy/backup.sh: a backup is a dump together with its files", () => {
  let dir: string;
  let backups: string;
  let files: string;
  let table: string;
  const NOW = seconds("2027-03-10T12:00:00Z");
  const A = `${"a".repeat(32)}.png`;
  const B = `${"b".repeat(32)}.jpg`;
  const C = `${"c".repeat(32)}.webp`;
  const small = (name: string) => `${name.slice(0, 32)}-small.webp`;
  const listName = (dump: string) => dump.replace(/\.dump$/, ".files");
  const realCp = spawnSync("sh", ["-c", "command -v cp"], { encoding: "utf8" }).stdout.trim();

  const stub = (tool: string, body: string) => {
    writeFileSync(join(dir, "bin", tool), `#!/bin/sh\n${body}\n`);
    chmodSync(join(dir, "bin", tool), 0o755);
  };

  /** The SHA-256 of some bytes, and of a file in the app's directory as it is now. */
  const sha256 = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const sumOf = (name: string) => sha256(readFileSync(join(files, name)));
  /** The same, or null where there is no such file to read (it is gone, or a test broke it). */
  const sumIfThere = (name: string) => {
    try {
      return sumOf(name);
    } catch {
      return null;
    }
  };
  /**
   * A row: a file's name, with the size the file has on the disk unless another is given, and
   * the SHA-256 of the picture and of its small copy as the app recorded them. Unless a test
   * says otherwise those are what the files in the app's directory hold when the row is
   * written; null is a row with none.
   */
  type Row =
    | string
    | [string, number]
    | { name: string; bytes?: number; sha?: string | null; smallSha?: string | null };
  /**
   * The table of files as the database holds it now, in the words pg_restore prints for it.
   * The stand-in for pg_dump copies it into the dump, and the stand-in for pg_restore prints
   * it back out of the dump it is handed: so what a dump names is what the table held when the
   * dump was taken, as with the real tools (which deploy/test/backup-e2e.sh runs).
   * `rowsBefore` writes the table as it was before the two columns for the SHA-256.
   */
  const rows = (...entries: Row[]) => writeTable(entries, true);
  const rowsBefore = (...entries: Row[]) => writeTable(entries, false);
  function writeTable(entries: Row[], hashes: boolean) {
    const lines = entries.map((entry, i) => {
      const row = typeof entry === "string" ? { name: entry } : entry;
      const given = Array.isArray(row) ? { name: row[0], bytes: row[1] } : row;
      const name = given.name;
      const bytes = given.bytes ?? statSync(join(files, name)).size;
      const sha = given.sha === undefined ? sumIfThere(name) : given.sha;
      const smallSha = given.smallSha === undefined ? sumIfThere(small(name)) : given.smallSha;
      return [
        `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
        "11111111-1111-4111-8111-111111111111",
        "images",
        "png",
        String(bytes),
        "10",
        "10",
        // What someone wrote: the name of a file, and a tab, a line end and "\." as COPY writes them.
        `Shows ${C} 5 \\t and \\n more \\\\.`,
        name,
        "\\N",
        "2027-03-01 10:00:00+00",
        String(i + 1),
        ...(hashes ? [sha ?? "\\N", smallSha ?? "\\N"] : []),
      ].join("\t");
    });
    writeFileSync(
      table,
      [
        "--",
        "-- PostgreSQL database dump",
        "--",
        "",
        "SET statement_timeout = 0;",
        "",
        `COPY public.submission_files (id, submission_id, field_key, kind, bytes, width, height, description, storage_name, added_by_person_id, added_at, seq${hashes ? ", sha256, small_sha256" : ""}) FROM stdin;`,
        ...lines,
        "\\.",
        "",
        "-- PostgreSQL database dump complete",
        "",
      ].join("\n"),
    );
  }

  /**
   * Rows of the pictures of the conferences' own pages (spec 06, §1.4), added to the table
   * `rows` last wrote, in the words pg_restore prints for that table: a second block of the
   * same dump. Each row carries the SHA-256 of its files as they are on the disk now.
   */
  function pageRows(...names: string[]) {
    const lines = names.map((name, i) =>
      [
        `00000000-0000-4000-9000-${String(i).padStart(12, "0")}`,
        "22222222-2222-4222-8222-222222222222",
        "png",
        String(statSync(join(files, name)).size),
        "10",
        "10",
        `Shows ${A} 7 \\t and \\n more \\\\.`,
        name,
        "\\N",
        "2027-03-01 10:00:00+00",
        String(i + 1),
        sumIfThere(name) ?? "\\N",
        sumIfThere(small(name)) ?? "\\N",
      ].join("\t"),
    );
    appendFileSync(
      table,
      [
        "COPY public.page_images (id, conference_id, kind, bytes, width, height, description, storage_name, added_by_person_id, added_at, seq, sha256, small_sha256) FROM stdin;",
        ...lines,
        "\\.",
        "",
      ].join("\n"),
    );
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "elochair-backup-files-test-"));
    backups = join(dir, "backups");
    files = join(dir, "files");
    table = join(dir, "table");
    mkdirSync(backups);
    mkdirSync(files);
    mkdirSync(join(dir, "bin"));
    stub(
      "pg_dump",
      [
        'for a in "$@"; do case "$a" in --file=*) out=$(printf "%s" "$a" | cut -d= -f2-) ;; esac; done',
        `cat "${table}" > "$out"`,
      ].join("\n"),
    );
    stub(
      "pg_restore",
      [
        'data=""; for a in "$@"; do case "$a" in --data-only) data=1 ;; esac; file=$a; done',
        '[ -n "$data" ] || exit 0',
        '[ -z "$STUB_NAMES_FAIL" ] || exit 1',
        'cat "$file"',
      ].join("\n"),
    );
    rows();
  });
  afterEach(() => {
    for (const name of readdirSync(files)) {
      // A test may have made a file unreadable, or a link of it.
      try {
        chmodSync(join(files, name), 0o644);
      } catch {}
    }
    rmSync(dir, { recursive: true, force: true });
  });

  const envOf = (env: Record<string, string>, when: number) => ({
    PATH: `${join(dir, "bin")}:${PATH}`,
    BACKUP_DIR: backups,
    FILES_DIR: files,
    BACKUP_TEST_NOW: String(when),
    ...keepEnv({ ...OFF, hourly: 1 }),
    ...env,
  });
  function backup(args: string[], env: Record<string, string> = {}, when = NOW) {
    const r = spawnSync("bash", [BACKUP, ...args], {
      env: envOf(env, when),
      encoding: "utf8",
      timeout: 20_000,
    });
    if (r.error) throw r.error;
    return { status: r.status, out: r.stdout, err: r.stderr };
  }
  const put = (name: string, content = name) => writeFileSync(join(files, name), content);
  /** A picture in the app's directory, and its small copy beside it. */
  const picture = (name: string, content = `picture ${name}`) => {
    put(name, content);
    put(small(name), `small ${name}`);
  };
  const copies = () =>
    existsSync(join(backups, "files")) ? readdirSync(join(backups, "files")).sort() : [];
  const dumps = () =>
    readdirSync(backups)
      .filter((n) => n.endsWith(".dump"))
      .sort()
      .reverse();
  const listOf = (t: number) => join(backups, listName(at(t)));
  const named = (t: number) => readFileSync(listOf(t), "utf8").split("\n").filter(Boolean).sort();
  /** A list's line for a file: its name and its size, as it always was. */
  const line = (name: string) => `${name} ${statSync(join(files, name)).size}`;
  /** The companion's line for a file, as every checksum tool writes one. */
  const sumLine = (name: string) => `${sumOf(name)}  files/${name}`;
  const sumsPath = (t: number) => join(backups, at(t).replace(/\.dump$/, ".sha256"));
  /** What a backup's companion holds, or nothing where the backup has none. */
  const sumsOf = (t: number) =>
    existsSync(sumsPath(t))
      ? readFileSync(sumsPath(t), "utf8").split("\n").filter(Boolean).sort()
      : [];
  /** What is on record as wrong among the copies: the names. */
  const onRecord = () =>
    existsSync(join(backups, "damaged"))
      ? readFileSync(join(backups, "damaged"), "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => l.split(" ")[0])
      : [];

  it("reads a dump by the names the real tables have: each of the two tables that name files (a proposal's pictures, and the pictures of a conference's page), the column of a file's name on the disk, the column of its size, and the two of the SHA-256 of the picture and of its small copy", () => {
    const read = ["storage_name", "bytes", "sha256", "small_sha256"];
    const script = readFileSync(BACKUP, "utf8");
    for (const [drizzle, name] of [
      [submissionFiles, "submission_files"],
      [pageImages, "page_images"],
    ] as const) {
      const table = getTableConfig(drizzle);
      expect(table.name).toBe(name);
      const columns = table.columns.map((c) => c.name);
      for (const column of read) expect(columns, name).toContain(column);
      expect(script).toContain(`--table=${name}`);
      expect(script).toMatch(new RegExp(`COPY public\\[\\.\\]\\(.*\\b${name}\\b.*\\)`));
    }
    for (const column of read) expect(script).toContain(`== "${column}"`);
    // A file of either table has a name of the one form the scripts know: each table holds
    // its rows to it by a check of that name.
    for (const drizzle of [submissionFiles, pageImages]) {
      const { name, checks } = getTableConfig(drizzle);
      expect(checks.map((c) => c.name)).toContain(`${name}_storage_name_check`);
    }
  });

  it("copies the pictures of a conference's page that the dump names exactly as it copies a proposal's: in the same list, with the same companion, and it fails where one is not there", () => {
    picture(A);
    picture(B);
    put(C, "a logo, which has no small copy");
    rows(A);
    pageRows(B, C);
    const r = backup(["now"]);
    expect(r).toMatchObject({ status: 0 });
    expect(copies()).toEqual([A, small(A), B, small(B), C].sort());
    expect(named(NOW)).toEqual([line(A), line(small(A)), line(B), line(small(B)), line(C)].sort());
    expect(sumsOf(NOW)).toEqual(
      [sumLine(A), sumLine(small(A)), sumLine(B), sumLine(small(B)), sumLine(C)].sort(),
    );
    expect(r.out).toContain("with its files (3 files, 5 newly copied");
    expect(backup(["healthy"])).toMatchObject({ status: 0 });
    // A dump whose only files are a page's names them all the same.
    rows();
    pageRows(B);
    expect(backup(["now"], {}, NOW + 3600)).toMatchObject({ status: 0 });
    expect(named(NOW + 3600)).toEqual([line(B), line(small(B))].sort());
    // A page's picture that the dump names and the directory lacks fails the backup, as a
    // proposal's does: a backup whose files are not all there is not a backup.
    rmSync(join(files, B));
    rmSync(join(backups, "files", B));
    const lacking = backup(["now"], {}, NOW + 7200);
    expect(lacking.status).not.toBe(0);
    expect(lacking.out).toContain(B);
    expect(existsSync(join(backups, at(NOW + 7200)))).toBe(false);
  });

  it("copies the pictures the dump names, each with its small copy, and writes the list of them beside the dump as it always was (a name and a size on each line), with the SHA-256 of each in a companion that any checksum tool reads", () => {
    picture(A);
    put(B, "picture b, which has no small copy");
    rows(A, B);
    const r = backup(["now"]);
    expect(r).toMatchObject({ status: 0 });
    expect(copies()).toEqual([A, small(A), B].sort());
    // The list is what it was before the SHA-256, to the letter: a name and a size on each
    // line, which every version of the scripts reads (RC-…-002).
    expect(named(NOW)).toEqual([line(A), line(small(A)), line(B)].sort());
    expect(readFileSync(listOf(NOW), "utf8")).toMatch(
      /^([0-9a-f]{32}(\.(jpg|png|webp)|-small\.webp) \d+\n){3}$/,
    );
    // Its companion: the SHA-256 the row has, two spaces, files/ and the name.
    expect(sumsOf(NOW)).toEqual([sumLine(A), sumLine(small(A)), sumLine(B)].sort());
    expect(sumsOf(NOW)).toContain(`${sha256(`picture ${A}`)}  files/${A}`);
    expect(readFileSync(sumsPath(NOW), "utf8")).toMatch(
      /^([0-9a-f]{64} {2}files\/[0-9a-f]{32}(\.(jpg|png|webp)|-small\.webp)\n){3}$/,
    );
    // So a stock tool checks the backup from inside the directory, without these scripts.
    if (realSha256sum) {
      const stock = spawnSync(realSha256sum, ["-c", at(NOW).replace(/\.dump$/, ".sha256")], {
        cwd: backups,
        encoding: "utf8",
      });
      expect(stock.status).toBe(0);
      expect(stock.stdout.split("\n").filter(Boolean).sort()).toEqual(
        [A, small(A), B].map((n) => `files/${n}: OK`).sort(),
      );
    }
    expect(readFileSync(join(backups, "files", A), "utf8")).toBe(`picture ${A}`);
    expect(readFileSync(join(backups, "files", small(A)), "utf8")).toBe(`small ${A}`);
    // Private to the owner, as the dumps are; and nothing half-written is left.
    expect(statSync(join(backups, "files")).mode & 0o777).toBe(0o700);
    expect(statSync(join(backups, "files", A)).mode & 0o777).toBe(0o600);
    expect(statSync(listOf(NOW)).mode & 0o777).toBe(0o600);
    expect(statSync(sumsPath(NOW)).mode & 0o777).toBe(0o600);
    expect(readdirSync(backups).filter((n) => n.endsWith(".partial"))).toEqual([]);
    expect(r.out).toContain(
      "with its files (2 files, 3 newly copied, 3 read and held to their SHA-256)",
    );
    // The dump is listed with how many files it names, and is healthy with them; both say
    // that a SHA-256 is beside its list for each.
    expect(backup(["list"]).out.trim()).toMatch(
      /\.dump {2}\d+ bytes {2}2 files, each with its SHA-256$/,
    );
    expect(backup(["healthy"])).toMatchObject({
      status: 0,
      out: expect.stringContaining("with the 2 files it names, each with its SHA-256"),
    });
  });

  it.skipIf(!hasOldScripts)(
    "a backup this version takes is put back whole by the scripts of the version before the SHA-256 (8e8dfdf): its list is theirs, and the companion is a file they pass over",
    () => {
      picture(A);
      picture(B);
      rows(A, B);
      expect(backup(["now"])).toMatchObject({ status: 0 });
      expect(sumsOf(NOW)).toHaveLength(4);
      // The older scripts, as they were, beside each other.
      const old = join(dir, "old");
      mkdirSync(old);
      for (const script of ["backup.sh", "backup-files.sh", "backup-retention.sh"]) {
        const text = spawnSync("git", ["show", `${BEFORE_HASHES}:deploy/${script}`], {
          cwd: REPO,
          encoding: "utf8",
        }).stdout;
        expect(text.length).toBeGreaterThan(100);
        writeFileSync(join(old, script), text);
      }
      const older = (args: string[]) => {
        const run = spawnSync("bash", [join(old, "backup.sh"), ...args], {
          env: envOf({}, NOW),
          encoding: "utf8",
        });
        return { status: run.status, out: run.stdout };
      };
      // They call it whole and healthy, and put every file back.
      expect(older(["healthy"])).toMatchObject({
        status: 0,
        out: expect.stringContaining("with the 2 files it names"),
      });
      for (const name of [A, small(A), B, small(B)]) rmSync(join(files, name));
      const back = older(["restore-files", "latest"]);
      expect(back).toMatchObject({ status: 0 });
      expect(back.out).toContain("put back 4 files");
      expect(back.out).toContain("0 could not be put back");
      expect(readdirSync(files).sort()).toEqual([A, small(A), B, small(B)].sort());
      expect(readFileSync(join(files, A), "utf8")).toBe(`picture ${A}`);
      // And their own next backup stands beside this version's; when they prune a dump of
      // this version's they leave its companion, which this version clears away.
      expect(older(["now"])).toMatchObject({ status: 0 });
      const later = spawnSync("bash", [join(old, "backup.sh"), "now"], {
        env: envOf({}, NOW + 3600),
        encoding: "utf8",
      });
      expect(later.status).toBe(0);
      expect(dumps()).toEqual([at(NOW + 3600)]);
      expect(existsSync(sumsPath(NOW))).toBe(true);
      expect(backup(["now"], {}, NOW + 7200)).toMatchObject({ status: 0 });
      expect(existsSync(sumsPath(NOW))).toBe(false);
      expect(existsSync(sumsPath(NOW + 7200))).toBe(true);
    },
  );

  describe.skipIf(!realSha256sum)("each file once, and held to its SHA-256", () => {
    /** How often a file was read to be hashed, since the last time this was asked. */
    let counted = 0;
    const count = () => join(dir, "hashed");
    const reads = () => {
      const all = existsSync(count()) ? readFileSync(count(), "utf8").length : 0;
      const since = all - counted;
      counted = all;
      return since;
    };
    const keep = keepEnv({ ...OFF, hourly: 4 });
    const DAY = 86_400;
    /** The same length, and another file. */
    const damaged = (content: string) => content.replace(/^./, "X");

    beforeEach(() => {
      counted = 0;
      // The real tool, which leaves a mark each time it reads a file.
      stub("sha256sum", [`printf x >> "${count()}"`, `exec "${realSha256sum}" "$@"`].join("\n"));
    });

    it("a copy is read when it is made, and once a day by the service's own check of every copy: never by an hourly backup, the health check, the list or a prune", () => {
      picture(A);
      rows(A);
      const first = backup(["now"], keep);
      expect(first.out).toContain("(1 files, 2 newly copied, 2 read and held to their SHA-256)");
      expect(reads()).toBe(2);
      // An hour later there is one picture more: it is read, and the one from before is not.
      picture(B);
      rows(A, B);
      const second = backup(["now"], keep, NOW + 3600);
      expect(second.out).toContain("(2 files, 2 newly copied, 2 read and held to their SHA-256)");
      expect(reads()).toBe(2);
      expect(named(NOW + 3600)).toEqual([line(A), line(small(A)), line(B), line(small(B))].sort());
      expect(sumsOf(NOW + 3600)).toEqual(
        [sumLine(A), sumLine(small(A)), sumLine(B), sumLine(small(B))].sort(),
      );
      // And an hour after that nothing is new, and nothing is read: the companions that have
      // their names say that each copy was held to its SHA-256.
      const third = backup(["now"], keep, NOW + 7200);
      expect(third.out).toContain("(2 files, 0 newly copied, 0 read and held to their SHA-256)");
      expect(reads()).toBe(0);
      for (const cheap of [["healthy"], ["list"], ["prune"], ["prune", "--dry-run"]]) {
        expect(backup(cheap, keep, NOW + 7200).status).toBe(0);
      }
      expect(reads()).toBe(0);
      // The service's next round: no backup is due, and no check of every copy was made yet.
      // It makes the day's: each copy is read once, though three lists name the first.
      const round = backup(["tick"], keep, NOW + 7230);
      expect(round).toMatchObject({ status: 0 });
      expect(round.out).toContain("the day's check: reading every copy the backups name");
      expect(round.out).toContain("verified: every copy named above is there");
      expect(round.out).not.toContain(": whole: ");
      expect(reads()).toBe(4);
      expect(readFileSync(join(backups, "last-verify"), "utf8").trim()).toBe(String(NOW + 7230));
      expect(dumps()).toHaveLength(3);
      // For a day from then its rounds read nothing, with or without a backup of their own.
      expect(backup(["tick"], keep, NOW + 7260)).toMatchObject({ status: 0, out: "" });
      const hourly = backup(["tick"], keep, NOW + 7200 + 3600);
      expect(hourly.out).toContain("(2 files, 0 newly copied, 0 read and held to their SHA-256)");
      expect(hourly.out).not.toContain("the day's check");
      expect(backup(["tick"], keep, NOW + 7230 + DAY - 1).out).not.toContain("the day's check");
      expect(reads()).toBe(0);
      // A day after the last one began, the next round makes the check again.
      const nextDay = backup(["tick"], keep, NOW + 7230 + DAY);
      expect(nextDay).toMatchObject({ status: 0 });
      expect(nextDay.out).toContain("the day's check");
      expect(reads()).toBe(4);
      // `verify` by hand reads them all too, and the day counts from it.
      const verified = backup(["verify"], keep, NOW + 7230 + DAY + 600);
      expect(verified).toMatchObject({ status: 0 });
      expect(reads()).toBe(4);
      expect(verified.out).toContain(
        `${listName(at(NOW + 7230 + DAY - 1))}: whole: 4 copies, 4 checked by SHA-256, 0 by size only, 0 wrong`,
      );
      expect(verified.out).toContain("verified: every copy named above is there");
      expect(backup(["tick"], keep, NOW + 7230 + DAY + 660).out).toBe("");
      // One backup alone, by its name or as the latest: only its own copies are read, and
      // the day's check stays due when it was.
      const one = at(NOW + 7230 + DAY - 1);
      expect(backup(["verify", one], keep, NOW + 7230 + DAY + 700)).toMatchObject({ status: 0 });
      expect(backup(["verify", "latest"], keep, NOW + 7230 + DAY + 700)).toMatchObject({
        status: 0,
      });
      expect(reads()).toBe(8);
      expect(readFileSync(join(backups, "last-verify"), "utf8").trim()).toBe(
        String(NOW + 7230 + DAY + 600),
      );
      // Where the directory cannot be written to, neither what a check found nor when it
      // was made could be kept: none is made, or every round would read every copy.
      if (process.getuid?.() !== 0) {
        rmSync(join(backups, "last-verify"));
        chmodSync(backups, 0o555);
        const readOnly = backup(["tick"], keep, NOW + 7230 + DAY + 720);
        chmodSync(backups, 0o700);
        expect(readOnly).toMatchObject({ status: 0, out: "" });
        expect(reads()).toBe(0);
        expect(backup(["tick"], keep, NOW + 7230 + DAY + 750).out).toContain("the day's check");
        expect(reads()).toBe(4);
      }
    });

    it("files from before the SHA-256 was recorded are known by size, and every command says so; such a backup has no companion, and the first dump that has a SHA-256 for a copy reads it, once", () => {
      picture(A);
      picture(B);
      // The table as it was before the two columns: a list, and no companion.
      rowsBefore(A);
      const before = backup(["now"], keep);
      expect(before.out).toContain(
        "(1 files, 2 newly copied, 0 read and held to their SHA-256, 2 known by size only)",
      );
      expect(named(NOW)).toEqual([line(A), line(small(A))].sort());
      expect(existsSync(sumsPath(NOW))).toBe(false);
      expect(reads()).toBe(0);
      expect(backup(["healthy"], keep)).toMatchObject({
        status: 0,
        out: expect.stringContaining(
          "with the 1 files it names, 2 of its 2 copies known by size only",
        ),
      });
      expect(backup(["list"], keep).out.trim()).toMatch(
        /\.dump {2}\d+ bytes {2}1 files, 2 of its 2 copies known by size only$/,
      );
      const bySize = backup(["verify"], keep);
      expect(bySize).toMatchObject({ status: 0 });
      expect(bySize.out).toContain(
        "whole: 2 copies, 0 checked by SHA-256, 2 by size only, 0 wrong",
      );
      expect(reads()).toBe(0);
      // The columns are there, and the app has recorded A's SHA-256 since; B's row has none
      // yet (its picture was stored by a version from before, and the app has not started).
      rows(A, { name: B, sha: null, smallSha: null });
      const first = backup(["now"], keep, NOW + 3600);
      expect(first.out).toContain(
        "(2 files, 2 newly copied, 2 read and held to their SHA-256, 2 known by size only)",
      );
      // A's copies were there: they are not copied again, and are read this once.
      expect(reads()).toBe(2);
      expect(named(NOW + 3600)).toEqual([line(A), line(small(A)), line(B), line(small(B))].sort());
      // The companion names the files that have a SHA-256, and the list names them all.
      expect(sumsOf(NOW + 3600)).toEqual([sumLine(A), sumLine(small(A))].sort());
      expect(backup(["healthy"], keep, NOW + 3600).out).toContain(
        "with the 2 files it names, 2 of its 4 copies known by size only",
      );
      // The next start records B's; its copies are read once, and A's not again.
      rows(A, B);
      const second = backup(["now"], keep, NOW + 7200);
      expect(second.out).toContain("(2 files, 0 newly copied, 2 read and held to their SHA-256)");
      expect(reads()).toBe(2);
      expect(backup(["now"], keep, NOW + 10_800).status).toBe(0);
      expect(reads()).toBe(0);
      expect(backup(["healthy"], keep, NOW + 10_800).out).toContain(
        "with the 2 files it names, each with its SHA-256",
      );
      // The backup from before is still a whole backup, and still puts its files back.
      const old = backup(["verify", at(NOW)], keep, NOW + 10_800);
      expect(old).toMatchObject({ status: 0 });
      expect(old.out).toContain("whole: 2 copies, 0 checked by SHA-256, 2 by size only, 0 wrong");
      rmSync(join(files, A));
      const back = backup(["restore-files", at(NOW)], keep, NOW + 10_800);
      expect(back).toMatchObject({ status: 0 });
      expect(back.out).toContain("put back 1 files");
      expect(back.out).toContain("(0 held to their SHA-256, 1 known by size only)");
    });

    it("a copy that is there is never replaced by a backup, whatever is wrong with it: the backup fails, names it, writes it down and leaves it; a copy is made only where none is", () => {
      picture(A, "as it was stored");
      rowsBefore(A);
      expect(backup(["now"], keep).status).toBe(0);
      const copy = join(backups, "files", A);
      const before = dumps();
      /** A round of the service's that meets the copy as it is: it fails, and says `said`. */
      const refused = (when: number, said: string) => {
        const r = backup(["tick"], keep, when);
        expect(r.status).not.toBe(0);
        expect(r.out).toContain(`FAILED: the copy of ${A} that is in`);
        expect(r.out).toContain(said);
        expect(r.out).toContain("a copy that exists is never replaced");
        expect(r.out).toContain("no older backup was touched");
        // Nothing was pruned, nothing is half-written, and it is on record.
        expect(dumps()).toEqual(before);
        expect(copies()).toEqual([A, small(A)].sort());
        expect(onRecord()).toEqual([A]);
        expect(readFileSync(join(files, A), "utf8")).toBe("as it was stored");
        const health = backup(["healthy"], keep, when);
        expect(health.status).toBe(1);
        expect(health.out).toContain("the last backup failed");
        expect(health.out).toContain(A);
      };
      // Another file at the same size: the copy went bad on the backup's disk, and the app
      // then recorded the SHA-256 of the file it has. Every round says the same.
      writeFileSync(copy, damaged("as it was stored"));
      rows(A);
      for (const round of [1, 2]) {
        refused(NOW + round * 3600, "its SHA-256 is not the one recorded for it");
        expect(readFileSync(copy, "utf8")).toBe(damaged("as it was stored"));
      }
      // Another size (RC-…-004): it is not copied over either.
      writeFileSync(copy, "cut short");
      refused(NOW + 3 * 3600, `is 9 bytes, and its row says ${"as it was stored".length}`);
      expect(readFileSync(copy, "utf8")).toBe("cut short");
      // The operator finds that the app's file is the right one, and takes the copy away:
      // the next round makes one afresh, checks it, and nothing stands on record.
      rmSync(copy);
      const mended = backup(["tick"], keep, NOW + 4 * 3600);
      expect(mended).toMatchObject({ status: 0 });
      expect(readFileSync(copy, "utf8")).toBe("as it was stored");
      expect(onRecord()).toEqual([]);
      expect(backup(["healthy"], keep, NOW + 4 * 3600).status).toBe(0);
      expect(backup(["verify"], keep, NOW + 4 * 3600).status).toBe(0);
    });

    it("a copy that changes where it lies, at its size, is found within a day by the service's own check; from then on the health check fails and names it, no backup prunes anything, and only a check that reads the copy and finds it right clears that", () => {
      const two = keepEnv({ ...OFF, hourly: 2 });
      picture(A, "as it was stored");
      picture(B);
      rows(A, B);
      expect(backup(["now"], two).status).toBe(0);
      // The first round after it makes the day's check: every copy is as it should be.
      expect(backup(["tick"], two, NOW + 30).out).toContain("verified: every copy");
      // The copy changes in place, to other bytes of the same size.
      const copy = join(backups, "files", A);
      writeFileSync(copy, damaged("as it was stored"));
      reads();
      // Going by names and sizes, nothing sees it: the health check passes, and the hourly
      // backups pass, open no file, and prune as ever.
      expect(backup(["healthy"], two, NOW + 60).status).toBe(0);
      for (const hour of [1, 2]) {
        const hourly = backup(["now"], two, NOW + hour * 3600);
        expect(hourly).toMatchObject({ status: 0 });
        expect(hourly.out).toContain("0 newly copied, 0 read and held to their SHA-256");
      }
      expect(dumps()).toEqual([at(NOW + 7200), at(NOW + 3600)]);
      expect(reads()).toBe(0);
      // A day after its last check the service reads every copy again, and finds it.
      const found = backup(["tick"], two, NOW + 30 + DAY);
      expect(found.out).toContain("the day's check");
      expect(found.out).toContain(`${A} is not the file the list names: its SHA-256 differs`);
      expect(found.out).toContain("NOT VERIFIED");
      expect(found.out).not.toContain("verified: every copy");
      expect(onRecord()).toEqual([A]);
      expect(readFileSync(copy, "utf8")).toBe(damaged("as it was stored"));
      // From then on the health check fails, and names it.
      const health = backup(["healthy"], two, NOW + 60 + DAY);
      expect(health.status).toBe(1);
      expect(health.out).toContain("a copy among the backups is on record as wrong");
      expect(health.out).toContain(A);
      expect(health.out).toContain("Nothing is pruned while that stands");
      // A backup whose dump names it reads it again, and fails: nothing passes it unread.
      const kept = dumps();
      reads();
      const again = backup(["now"], two, NOW + DAY + 3600);
      expect(again.status).not.toBe(0);
      expect(again.out).toContain(`FAILED: the copy of ${A} that is in`);
      expect(again.out).toContain("is on record as wrong");
      expect(reads()).toBe(1);
      expect(dumps()).toEqual(kept);
      // Nothing is pruned, by hand or by a backup that works (the picture is off its form,
      // so the new dumps do not name it): the dumps pile up beyond the two the policy keeps.
      const byHand = backup(["prune"], two, NOW + DAY + 3600);
      expect(byHand.status).not.toBe(0);
      expect(byHand.out).toContain("nothing was pruned");
      expect(backup(["prune", "--dry-run"], two, NOW + DAY + 3600).out).not.toContain(
        "would delete",
      );
      rows(B);
      for (const hour of [2, 3, 4]) {
        const worked = backup(["now"], two, NOW + DAY + hour * 3600);
        expect(worked).toMatchObject({ status: 0 });
        expect(worked.out).toContain("nothing was pruned");
      }
      expect(dumps()).toHaveLength(kept.length + 3);
      expect(copies()).toEqual([A, small(A), B, small(B)].sort());
      expect(backup(["healthy"], two, NOW + DAY + 4 * 3600).status).toBe(1);
      // A check of one backup that does not name it, and the rounds of the day, clear nothing.
      expect(backup(["verify", "latest"], two, NOW + DAY + 4 * 3600)).toMatchObject({ status: 0 });
      expect(backup(["tick"], two, NOW + DAY + 4 * 3600 + 30)).toMatchObject({ status: 0 });
      expect(onRecord()).toEqual([A]);
      // The right bytes are put back where the copy lies (from the copy kept elsewhere). A
      // check of every copy reads it, finds it right, and takes it off the record.
      writeFileSync(copy, "as it was stored");
      expect(backup(["healthy"], two, NOW + DAY + 4 * 3600 + 60).status).toBe(1);
      const clean = backup(["verify"], two, NOW + DAY + 4 * 3600 + 60);
      expect(clean).toMatchObject({ status: 0 });
      expect(onRecord()).toEqual([]);
      expect(existsSync(join(backups, "damaged"))).toBe(false);
      expect(backup(["healthy"], two, NOW + DAY + 4 * 3600 + 60).status).toBe(0);
      // And the next backup prunes again, down to what the policy keeps.
      expect(backup(["now"], two, NOW + DAY + 5 * 3600)).toMatchObject({ status: 0 });
      expect(dumps()).toEqual([at(NOW + DAY + 5 * 3600), at(NOW + DAY + 4 * 3600)]);
    });

    it("a file damaged on the app's disk after it was backed up does not reach the backup; one damaged before it is first copied fails the backup and leaves no copy", () => {
      picture(A, "as it was stored");
      rows(A);
      expect(backup(["now"], keep).status).toBe(0);
      // The app's file goes bad, at its size. Its copy is there and was checked: it stays.
      put(A, damaged("as it was stored"));
      picture(B, "another, as stored");
      // What the app recorded when it stored them stands, whatever the files hold now.
      rows(
        { name: A, sha: sha256("as it was stored") },
        { name: B, sha: sha256("another, as stored") },
      );
      expect(backup(["now"], keep, NOW + 3600).status).toBe(0);
      expect(readFileSync(join(backups, "files", A), "utf8")).toBe("as it was stored");
      expect(backup(["verify"], keep, NOW + 3600).status).toBe(0);
      // A third picture is damaged before any backup copied it: no copy of it is kept.
      picture(C, "a third, as stored");
      rows(
        { name: A, sha: sha256("as it was stored") },
        { name: B, sha: sha256("another, as stored") },
        { name: C, sha: sha256("a third, as stored") },
      );
      put(C, damaged("a third, as stored"));
      const r = backup(["now"], keep, NOW + 7200);
      expect(r.status).not.toBe(0);
      expect(r.out).toContain(`FAILED: the copy just made of ${C} is not the file that was stored`);
      expect(copies()).toEqual([A, small(A), B, small(B)].sort());
      expect(dumps()).toEqual([at(NOW + 3600), at(NOW)]);
      expect(backup(["healthy"], keep, NOW + 7200).out).toContain(C);
      // No copy is there to be on record: what failed is the app's own file.
      expect(onRecord()).toEqual([]);
    });

    it("restore-files reads the whole backup before it puts anything back: with one copy that is not the file the backup names, nothing is put back; with every copy right, each is read once more where it is put", () => {
      picture(A, "as it was stored");
      picture(B);
      rows(A, B);
      expect(backup(["now"], keep).status).toBe(0);
      for (const name of [A, small(A), B, small(B)]) rmSync(join(files, name));
      const copy = join(backups, "files", A);
      writeFileSync(copy, damaged("as it was stored"));
      reads();
      const r = backup(["restore-files", "latest"], keep);
      expect(r.status).toBe(1);
      expect(r.out).toContain(`${A} is not the file the list names: its SHA-256 differs`);
      expect(r.out).toContain("NOTHING was put back");
      expect(r.out).not.toContain("put back 3 files");
      // Every copy was read, once; the app's directory is as it was: empty.
      expect(reads()).toBe(4);
      expect(readdirSync(files)).toEqual([]);
      expect(onRecord()).toEqual([A]);
      // With the copy put right (from the copy kept elsewhere, say) all of it is put back.
      writeFileSync(copy, "as it was stored");
      const again = backup(["restore-files", "latest"], keep);
      expect(again).toMatchObject({ status: 0 });
      expect(again.out).toContain("put back 4 files");
      expect(again.out).toContain("(4 held to their SHA-256, 0 known by size only)");
      expect(reads()).toBe(8);
      expect(readdirSync(files).sort()).toEqual([A, small(A), B, small(B)].sort());
      expect(readFileSync(join(files, A), "utf8")).toBe("as it was stored");
      // A second time there is nothing to do, and what is there is not read where it lies.
      const third = backup(["restore-files", "latest"], keep);
      expect(third.out).toContain("put back 0 files");
      expect(third.out).toContain("4 were there already, and were not read");
    });

    it("where nothing can compute a SHA-256, nothing is taken for checked: a backup that has one to hold a copy to fails, verify and restore-files refuse, and a backup with none to check is taken as before", () => {
      const without = {
        ...keep,
        PATH: `${join(dir, "bin")}:${toolsWithoutHashes(join(dir, "tools"))}`,
      };
      rmSync(join(dir, "bin", "sha256sum"));
      picture(A);
      rows(A);
      const r = backup(["now"], without);
      expect(r.status).not.toBe(0);
      expect(r.out).toContain(`FAILED: the copy just made of ${A} is not the file that was stored`);
      expect(r.out).toContain("neither sha256sum nor shasum is installed here");
      expect(dumps()).toEqual([]);
      expect(copies()).toEqual([]);
      expect(backup(["healthy"], without).status).toBe(1);
      // Rows with no SHA-256 ask for none: that backup is as backups were.
      rowsBefore(A);
      expect(backup(["now"], without)).toMatchObject({ status: 0 });
      const verify = backup(["verify"], without);
      expect(verify.status).toBe(69);
      expect(verify.err).toContain("neither sha256sum nor shasum is installed here");
      expect(verify.out).not.toContain("verified: every copy");
      // The day's check cannot be made either: the round says so and fails, and no day is
      // counted as checked.
      const round = backup(["tick"], without, NOW + 60);
      expect(round.status).not.toBe(0);
      expect(round.out).toContain("the copies could not be checked");
      expect(existsSync(join(backups, "last-verify"))).toBe(false);
      // With the tool back a backup with hashes is taken; without it, it is not restored from.
      rows(A);
      expect(backup(["now"], keep, NOW + 3600)).toMatchObject({ status: 0 });
      rmSync(join(files, A));
      const back = backup(["restore-files", "latest"], without, NOW + 3600);
      expect(back.status).toBe(1);
      expect(back.out).toContain("neither sha256sum nor shasum is installed here");
      expect(back.out).toContain("NOTHING was put back");
      expect(existsSync(join(files, A))).toBe(false);
    });
  });

  it("the list is what the dump itself names, and only that is copied: never another file in the directory, a name a description mentions, or anything that is not a file of the app's", () => {
    const secret = join(dir, "secret.txt");
    writeFileSync(secret, "outside");
    picture(A);
    // In the directory and named by no row: a picture taken off its form a moment ago (its row
    // went, its bytes stay a day), and the name the descriptions mention.
    picture(B);
    put(C);
    for (const other of [
      "notes.txt",
      `tmp-${"d".repeat(32)}`,
      `${"E".repeat(32)}.png`,
      `${"f".repeat(31)}.png`,
      `${"f".repeat(32)}.svg`,
      `${"f".repeat(32)}.png.partial`,
      `${"7".repeat(32)}-small.webp`,
      ".hidden.png",
    ]) {
      put(other);
    }
    symlinkSync(secret, join(files, `${"9".repeat(32)}.png`));
    mkdirSync(join(files, `${"8".repeat(32)}.jpg`));
    rows(A);
    expect(backup(["now"]).status).toBe(0);
    expect(copies()).toEqual([A, small(A)].sort());
    expect(named(NOW)).toEqual([line(A), line(small(A))].sort());
    // What the table says afterwards changes nothing about that dump: its list is its own.
    rows(A, B);
    expect(backup(["healthy"])).toMatchObject({
      status: 0,
      out: expect.stringContaining("with the 1 files it names"),
    });
    expect(copies()).toEqual([A, small(A)].sort());
  });

  it("a picture taken off its form is not carried by the next backup: its row is gone from that dump, though its bytes stay on the app's disk for a day", () => {
    picture(A);
    picture(B);
    rows(A, B);
    const keep = keepEnv({ ...OFF, hourly: 2 });
    expect(backup(["now"], keep).status).toBe(0);
    expect(copies()).toEqual([A, small(A), B, small(B)].sort());
    // The app removes B as it does: the row at once, the file a day later. And C is added
    // and removed between two backups: no dump ever names it.
    rows(A);
    picture(C);
    const second = backup(["now"], keep, NOW + 3600);
    expect(second.status).toBe(0);
    expect(named(NOW + 3600)).toEqual([line(A), line(small(A))].sort());
    expect(second.out).toContain("(1 files, 0 newly copied, 0 read and held to their SHA-256)");
    // B's copy stays for the one reason that the first dump names it. C was never copied.
    expect(copies()).toEqual([A, small(A), B, small(B)].sort());
    // When the last dump that names B goes, B's copy goes with it, small copy and all, while
    // its bytes are still on the app's disk.
    const third = backup(["now"], keep, NOW + 7200);
    expect(third.status).toBe(0);
    expect(dumps()).toEqual([at(NOW + 7200), at(NOW + 3600)]);
    expect(existsSync(listOf(NOW))).toBe(false);
    // The companion went with its dump and its list, and the two that stay have theirs.
    expect(
      readdirSync(backups)
        .filter((n) => n.endsWith(".sha256"))
        .sort(),
    ).toEqual([NOW + 3600, NOW + 7200].map((t) => at(t).replace(/\.dump$/, ".sha256")));
    expect(copies()).toEqual([A, small(A)].sort());
    expect(third.out).toContain(`pruned files/${B}`);
    expect(third.out).toContain(`pruned files/${small(B)}`);
    expect(existsSync(join(files, B))).toBe(true);
    // Whatever else is among the copies is somebody else's, and stays.
    writeFileSync(join(backups, "files", "notes.txt"), "kept");
    expect(backup(["now"], keep, NOW + 10_800).status).toBe(0);
    expect(copies()).toEqual([A, small(A), "notes.txt"].sort());
  });

  it("copies a file once; a copy that is cut short or gone makes the backup no longer whole, and one that is there is not copied over", () => {
    picture(A, "as it was written");
    rows(A);
    expect(backup(["now"]).status).toBe(0);
    // A name is given once and a file is never written again: the copy stays the copy.
    const copy = join(backups, "files", A);
    utimesSync(copy, 1000, 1000);
    picture(B);
    rows(A, B);
    const r = backup(["now"], {}, NOW + 3600);
    expect(r.out).toContain("(2 files, 2 newly copied, 2 read and held to their SHA-256)");
    expect(statSync(copy).mtimeMs).toBe(1_000_000);
    // A copy that was cut short makes the backup no longer whole: the health check names it,
    // and the next round does not wait for the hour. That round fails: the copy is there,
    // and a copy that is there is never replaced (RC-…-004). Nothing older goes.
    writeFileSync(copy, "as it");
    expect(backup(["healthy"], {}, NOW + 3600)).toMatchObject({
      status: 1,
      out: expect.stringContaining(`not whole: ${A}, which`),
    });
    const round = backup(["tick"], {}, NOW + 3660);
    expect(round.status).not.toBe(0);
    expect(round.out).toContain(`FAILED: the copy of ${A} that is in`);
    expect(round.out).toContain("is 5 bytes, and its row says 17");
    expect(round.out).toContain("a copy that exists is never replaced");
    expect(readFileSync(copy, "utf8")).toBe("as it");
    expect(dumps()).toEqual([at(NOW + 3600)]);
    expect(onRecord()).toEqual([A]);
    // Taken away, it is made afresh by the next round, and checked as it is made.
    rmSync(copy);
    expect(backup(["tick"], {}, NOW + 3720).status).toBe(0);
    expect(dumps()).toEqual([at(NOW + 3720)]);
    expect(readFileSync(copy, "utf8")).toBe("as it was written");
    expect(onRecord()).toEqual([]);
    expect(backup(["healthy"], {}, NOW + 3720).status).toBe(0);
    // And a copy that is gone altogether is named by the health check, the same.
    rmSync(join(backups, "files", small(B)));
    expect(backup(["healthy"], {}, NOW + 3720)).toMatchObject({
      status: 1,
      out: expect.stringContaining(`not whole: ${small(B)}, which`),
    });
  });

  describe("a backup whose files cannot all be copied and checked is no backup", () => {
    /** One way for the copy to fail: what is wrong, what the log says, and how it is mended. */
    type Point = {
      what: string;
      said: string;
      /** Break it; what is returned is the environment the failing backup runs in. */
      broken: () => Record<string, string>;
      mended?: () => void;
      skip?: boolean;
    };
    const points: Point[] = [
      {
        what: "a picture the backup cannot read",
        said: `could not copy ${B}`,
        broken: () => {
          chmodSync(join(files, B), 0o000);
          return {};
        },
        mended: () => chmodSync(join(files, B), 0o644),
        // Nothing is unreadable to root.
        skip: process.getuid?.() === 0,
      },
      {
        what: "the backup's disk full in the middle of a copy",
        said: "No space left on device",
        broken: () => {
          stub(
            "cp",
            [
              'for last in "$@"; do :; done',
              `case "$last" in "${join(backups, "files")}"/*) echo "half of it" > "$last"; echo "cp: error writing '$last': No space left on device" >&2; exit 1 ;; esac`,
              `exec "${realCp}" "$@"`,
            ].join("\n"),
          );
          return {};
        },
        mended: () => rmSync(join(dir, "bin", "cp")),
      },
      {
        what: "the files' volume not mounted",
        said: "is not a directory this can read (is its volume mounted?)",
        broken: () => ({ FILES_DIR: join(dir, "not-mounted") }),
      },
      {
        what: "another, empty volume mounted in its place",
        said: `2 of the 2 files the new dump names are not in FILES_DIR`,
        broken: () => {
          mkdirSync(join(dir, "empty"));
          return { FILES_DIR: join(dir, "empty") };
        },
      },
      {
        what: "a picture that is not the size its row says",
        said: "1 of the 2 files the new dump names are not in FILES_DIR",
        broken: () => {
          rows(A, [B, 5]);
          return {};
        },
        mended: () => rows(A, B),
      },
      {
        what: "a picture that is not the file that was stored, though it is the size its row says",
        said: `the copy just made of ${B} is not the file that was stored (its SHA-256 is not the one recorded for it)`,
        broken: () => {
          put(B, `PICTURE ${B}`);
          return {};
        },
        mended: () => put(B, `picture ${B}`),
        skip: !realSha256sum,
      },
      {
        what: "a small copy that is not the file that was stored",
        said: `the copy just made of ${small(B)} is not the file that was stored`,
        broken: () => {
          put(small(B), `SMALL ${B}`);
          return {};
        },
        mended: () => put(small(B), `small ${B}`),
        skip: !realSha256sum,
      },
      {
        what: "a row whose SHA-256 is not one",
        said: "could not be read out of it",
        broken: () => {
          rows(A, { name: B, sha: "0".repeat(63) });
          return {};
        },
        mended: () => rows(A, B),
      },
      {
        what: "a link where a picture should be",
        said: `${B} for one`,
        broken: () => {
          rmSync(join(files, B));
          symlinkSync(join(files, A), join(files, B));
          return {};
        },
        mended: () => {
          rmSync(join(files, B));
          put(B, `picture ${B}`);
        },
      },
      {
        what: "no FILES_DIR at all while the dump names files",
        said: "FILES_DIR is not set, so they cannot be copied",
        broken: () => ({ FILES_DIR: "" }),
      },
      {
        what: "a dump whose table of files cannot be read",
        said: "could not be read out of it",
        broken: () => ({ STUB_NAMES_FAIL: "1" }),
      },
      {
        what: "a row that names what is no file of the app's",
        said: "could not be read out of it",
        broken: () => {
          rows(A, ["../../etc/passwd", 5]);
          return {};
        },
        mended: () => rows(A, B),
      },
    ];

    it.each(points.filter((p) => !p.skip))(
      "$what: nothing older is pruned, nothing of the attempt is left, the health check says no at once, and the next round makes it good",
      ({ said, broken, mended }) => {
        // A whole backup an hour old, which the policy (one dump) gives up for the next one.
        picture(A);
        rows(A);
        expect(backup(["now"], {}, NOW - 3600).status).toBe(0);
        picture(B);
        rows(A, B);
        const before = readdirSync(backups).sort();
        const copied = copies();

        const env = broken();
        const r = backup(["now"], env);
        expect(r.status).not.toBe(0);
        expect(r.out).toContain("FAILED");
        expect(r.out).toContain(said);
        expect(r.out).toContain("no older backup was touched");
        // The last whole pair is still there, whole: its dump, its list, its copies.
        expect(readdirSync(backups).sort()).toEqual([...before, "last-failure"].sort());
        expect(dumps()).toEqual([at(NOW - 3600)]);
        expect(readFileSync(join(backups, "files", A), "utf8")).toBe(`picture ${A}`);
        // Whatever was copied before the failure may stay; nothing half-written does.
        expect(
          copies().filter((n) => !copied.includes(n) && !n.startsWith(B.slice(0, 32))),
        ).toEqual([]);
        expect(copies().filter((n) => n.endsWith(".partial"))).toEqual([]);
        // Unhealthy at once, with the reason, although the newest dump is an hour old only.
        const health = backup(["healthy"]);
        expect(health.status).toBe(1);
        expect(health.out).toContain("the last backup failed");
        expect(health.out).toContain(said);
        // The older backup still restores, files and all.
        rmSync(join(files, A));
        expect(backup(["restore-files", "latest"])).toMatchObject({ status: 0 });
        expect(readFileSync(join(files, A), "utf8")).toBe(`picture ${A}`);

        // Put right, the next round makes a whole backup without waiting for the hour, and
        // only then does the older one go.
        mended?.();
        expect(backup(["tick"])).toMatchObject({ status: 0 });
        expect(dumps()).toEqual([at(NOW)]);
        expect(named(NOW)).toEqual([line(A), line(small(A)), line(B), line(small(B))].sort());
        expect(existsSync(join(backups, "last-failure"))).toBe(false);
        expect(backup(["healthy"]).status).toBe(0);
      },
    );
  });

  describe.skipIf(!hasFlock)("a backup that is interrupted is a failed backup", () => {
    /** Every half-written file there is: beside the dumps, and among the copies. */
    const partials = () =>
      [...readdirSync(backups), ...copies()].filter((n) => n.endsWith(".partial")).sort();
    /**
     * A backup started now that stops at `reached` (a stand-in for a tool blocks there) and
     * stays there until it is killed: the run and everything it started, as when a container
     * is stopped or a machine goes down.
     */
    async function startedAndHeld(reached: string, env: Record<string, string>, when: number) {
      const run = spawn("bash", [BACKUP, "now"], {
        env: envOf(env, when),
        detached: true,
        stdio: "ignore",
      });
      const gone = new Promise<void>((resolve) => run.on("exit", () => resolve()));
      const since = Date.now();
      while (!existsSync(reached)) {
        if (Date.now() - since > 15_000) throw new Error("the backup never got that far");
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return async (signal: NodeJS.Signals) => {
        process.kill(-(run.pid as number), signal);
        await gone;
      };
    }
    /** Where a run can be cut off, each by a stand-in that says it got there and then waits. */
    const points: { what: string; left: string[]; hold: (reached: string) => string }[] = [
      {
        what: "during the dump itself",
        left: ["dump"],
        hold: (reached) => {
          stub(
            "pg_dump",
            [
              'for a in "$@"; do case "$a" in --file=*) out=$(printf "%s" "$a" | cut -d= -f2-) ;; esac; done',
              `echo "half a dump" > "$out"; touch "${reached}"; exec sleep 60`,
            ].join("\n"),
          );
          return "pg_dump";
        },
      },
      {
        what: "during the copy of its files",
        left: ["dump", "files", "sums", B],
        hold: (reached) => {
          stub(
            "cp",
            [
              'for last in "$@"; do :; done',
              `case "$last" in "${join(backups, "files")}"/*) echo "half of it" > "$last"; touch "${reached}"; exec sleep 60 ;; esac`,
              `exec "${realCp}" "$@"`,
            ].join("\n"),
          );
          return "cp";
        },
      },
      {
        what: "between the copy and the names",
        left: ["dump", "files", "sums"],
        hold: (reached) => {
          stub(
            "sync",
            `case "$1" in *.dump.partial) touch "${reached}"; exec sleep 60 ;; esac; exit 0`,
          );
          return "sync";
        },
      },
    ];
    const cases = points.flatMap((point) =>
      (["SIGTERM", "SIGKILL"] as const).map((signal) => ({ ...point, signal })),
    );

    it.each(cases)(
      "stopped by $signal $what: the health check says no at once, the next round takes a new backup without waiting, what was half-written is cleared away then, and the backup before it is untouched",
      async ({ signal, left, hold }) => {
        // A whole backup ten minutes old; the policy keeps two hours.
        const keep = keepEnv({ ...OFF, hourly: 2 });
        picture(A);
        rows(A);
        expect(backup(["now"], keep, NOW - 600).status).toBe(0);
        const before = [at(NOW - 600), listName(at(NOW - 600))].map((n) =>
          readFileSync(join(backups, n), "utf8"),
        );
        picture(B);
        rows(A, B);

        const reached = join(dir, "reached");
        const tool = hold(reached);
        const kill = await startedAndHeld(reached, keep, NOW);
        // While it is at work, it is not taken for one that was cut off, and the loop does not
        // start a second beside it.
        expect(backup(["healthy"], keep, NOW)).toMatchObject({
          status: 0,
          out: expect.stringContaining("is at work now"),
        });
        expect(backup(["tick"], keep, NOW)).toMatchObject({ status: 0, out: "" });
        await kill(signal);
        rmSync(join(dir, "bin", tool));
        if (tool === "pg_dump") {
          stub(
            "pg_dump",
            [
              'for a in "$@"; do case "$a" in --file=*) out=$(printf "%s" "$a" | cut -d= -f2-) ;; esac; done',
              `cat "${table}" > "$out"`,
            ].join("\n"),
          );
        }

        // What it left: the word that it had started, and its half-written files. Never a
        // dump or a list with a name.
        expect(readFileSync(join(backups, "last-failure"), "utf8")).toMatch(/^started \d{4}-/);
        expect(partials()).toEqual(
          left
            .map((n) =>
              n === "dump"
                ? `${at(NOW)}.partial`
                : n === "files"
                  ? `${listName(at(NOW))}.partial`
                  : n === "sums"
                    ? `${at(NOW).replace(/\.dump$/, ".sha256")}.partial`
                    : `${n}.partial`,
            )
            .sort(),
        );
        expect(dumps()).toEqual([at(NOW - 600)]);
        // Unhealthy at once, with the reason, although the backup before it is ten minutes old.
        const health = backup(["healthy"], keep, NOW + 5);
        expect(health.status).toBe(1);
        expect(health.out).toContain("the last backup was interrupted");
        expect(health.out).toContain("Nothing needs doing by hand");
        // A half-written file is no backup: not listed, not the latest, not restored from or
        // set aside, even when it is named outright.
        expect(backup(["list"], keep, NOW + 5).out).not.toContain("partial");
        for (const command of ["restore-files", "restore", "set-aside"]) {
          const args =
            command === "set-aside"
              ? [command, "kept", `${at(NOW)}.partial`]
              : [command, `${at(NOW)}.partial`];
          const refused = backup(args, { ...keep, PGDATABASE: "elochair" }, NOW + 5);
          expect([command, refused.status]).toEqual([command, 1]);
          expect(refused.out).toContain("is a half-written file");
        }
        rmSync(join(files, A));
        expect(backup(["restore-files", "latest"], keep, NOW + 5)).toMatchObject({ status: 0 });
        expect(readFileSync(join(files, A), "utf8")).toBe(`picture ${A}`);
        // The backup before it is as it was.
        expect(
          [at(NOW - 600), listName(at(NOW - 600))].map((n) =>
            readFileSync(join(backups, n), "utf8"),
          ),
        ).toEqual(before);
        expect(readFileSync(join(backups, "files", A), "utf8")).toBe(`picture ${A}`);

        // The next round does not wait for the hour. It clears away what was half-written,
        // says why it runs, and makes a whole backup; the one before it stays.
        const retry = backup(["tick"], keep, NOW + 30);
        expect(retry.status).toBe(0);
        expect(retry.out).toContain("did not finish: it was interrupted");
        expect(partials()).toEqual([]);
        expect(dumps()).toEqual([at(NOW + 30), at(NOW - 600)]);
        expect(named(NOW + 30)).toEqual([line(A), line(small(A)), line(B), line(small(B))].sort());
        expect(existsSync(join(backups, "last-failure"))).toBe(false);
        expect(backup(["healthy"], keep, NOW + 30).status).toBe(0);
        // And the round after that has nothing to do.
        expect(backup(["tick"], keep, NOW + 60)).toMatchObject({ status: 0, out: "" });
      },
      30_000,
    );

    it("half-written files with no word beside them are an interrupted backup too; a file that is not this script's is left alone", () => {
      picture(A);
      rows(A);
      expect(backup(["now"], {}, NOW - 600).status).toBe(0);
      // As a version from before the word was written left them, or with the word deleted.
      const dump = `${at(NOW - 300)}.partial`;
      writeFileSync(join(backups, dump), "half a dump");
      const foreign = ["elochair-20260231T120000Z.dump.partial", "notes.partial"];
      for (const name of foreign) writeFileSync(join(backups, name), "somebody else's");
      writeFileSync(join(backups, "files", "notes.txt.partial"), "somebody else's");
      utimesSync(join(backups, "files", "notes.txt.partial"), NOW, NOW);
      const health = backup(["healthy"]);
      expect(health.status).toBe(1);
      expect(health.out).toContain(`${dump} is half-written`);
      expect(backup(["tick"]).status).toBe(0);
      expect(dumps()).toEqual([at(NOW)]);
      expect(
        readdirSync(backups)
          .filter((n) => n.endsWith(".partial"))
          .sort(),
      ).toEqual(foreign.sort());
      expect(copies()).toContain("notes.txt.partial");
      expect(backup(["healthy"]).status).toBe(0);
    });
  });

  it("a backup that is not whole never counts as the newest good one: it pushes no whole backup out, and goes itself as dumps always did", () => {
    // Three dumps from before files were backed up, a whole backup, and a newer one that has
    // lost a copy since.
    const old = [5, 4, 3].map((h) => at(NOW - h * 3600));
    for (const dump of old) writeFileSync(join(backups, dump), "x");
    const all = keepEnv({ ...OFF, hourly: 9 });
    picture(A);
    rows(A);
    expect(backup(["now"], all, NOW - 7200).status).toBe(0);
    picture(B);
    rows(A, B);
    expect(backup(["now"], all, NOW - 3600).status).toBe(0);
    rmSync(join(backups, "files", B));
    const [good, broken] = [at(NOW - 7200), at(NOW - 3600)];
    expect(dumps()).toEqual([broken, good, ...old.slice().reverse()]);

    // The policy keeps one dump. Counted by names alone it would be the newest, which is not
    // whole, and the last whole backup would go. It stays: among the whole ones it is the
    // newest. The others are counted with everything, as they always were.
    const dry = backup(["prune", "--dry-run"]);
    for (const dump of old) expect(dry.out).toContain(`would delete ${join(backups, dump)}`);
    expect(dry.out).not.toContain(good);
    expect(dry.out).not.toContain(broken);
    expect(backup(["prune"]).status).toBe(0);
    expect(dumps()).toEqual([broken, good]);
    expect(backup(["healthy"])).toMatchObject({
      status: 1,
      out: expect.stringContaining("not whole"),
    });
    // A new whole backup takes the place of both.
    expect(backup(["now"]).status).toBe(0);
    expect(dumps()).toEqual([at(NOW)]);
    expect(copies()).toEqual([A, small(A), B, small(B)].sort());
    expect(backup(["healthy"]).status).toBe(0);
  });

  it("a prune run by hand takes a dump's list with it, a list whose dump is gone and the copies nothing names any more, and says so in a dry run", () => {
    picture(A);
    rows(A);
    expect(backup(["now"]).status).toBe(0);
    rows();
    expect(backup(["now"], keepEnv({ ...OFF, hourly: 5 }), NOW + 3600).status).toBe(0);
    // A list left without its dump (the dump was deleted by hand).
    writeFileSync(listOf(NOW - 86_400), `${C} 5\n`);
    const dry = backup(["prune", "--dry-run"], {}, NOW + 3600);
    expect(dry.out).toContain(`would delete ${join(backups, at(NOW))}`);
    expect(dry.out).toContain(`would delete ${listOf(NOW - 86_400)}`);
    expect(existsSync(listOf(NOW))).toBe(true);
    expect(copies()).toEqual([A, small(A)].sort());
    expect(backup(["prune"], {}, NOW + 3600).status).toBe(0);
    expect(readdirSync(backups).sort()).toEqual(
      [at(NOW + 3600), listName(at(NOW + 3600)), "files"].sort(),
    );
    expect(copies()).toEqual([]);
  });

  it("setting a backup aside keeps its files: the dump and its list are copied together, and the copies stay for as long as that list does", () => {
    picture(A);
    rows(A);
    expect(backup(["now"]).status).toBe(0);
    const aside = backup(["set-aside", "before-the-deadline"]);
    expect(aside).toMatchObject({ status: 0 });
    expect(aside.out).toContain("with before-the-deadline.files and before-the-deadline.sha256");
    const [dump, list, sums] = ["dump", "files", "sha256"].map((end) =>
      join(backups, `before-the-deadline.${end}`),
    ) as [string, string, string];
    expect(readFileSync(dump, "utf8")).toBe(readFileSync(join(backups, at(NOW)), "utf8"));
    expect(readFileSync(list, "utf8")).toBe(readFileSync(listOf(NOW), "utf8"));
    // The companion goes with the list: the backup set aside is checked by SHA-256 too.
    expect(readFileSync(sums, "utf8")).toBe(readFileSync(sumsPath(NOW), "utf8"));
    expect(statSync(sums).mode & 0o777).toBe(0o600);
    expect(statSync(dump).mode & 0o777).toBe(0o600);
    // The picture is taken off its form, and the scheduled backup that named it ages out.
    rows();
    for (const hours of [1, 2, 3]) {
      expect(backup(["now"], {}, NOW + hours * 3600).status).toBe(0);
    }
    expect(dumps()).toEqual(["before-the-deadline.dump", at(NOW + 3 * 3600)].sort().reverse());
    // The copies are still there: a list that is present names them, whatever its dump is
    // called.
    expect(copies()).toEqual([A, small(A)].sort());
    expect(backup(["list"], {}, NOW + 3 * 3600).out).toMatch(
      /before-the-deadline\.dump {2}\d+ bytes {2}1 files, each with its SHA-256 {2}\(set aside\)/,
    );
    // And with the app's volume lost, the backup that was set aside puts its picture back.
    rmSync(join(files, A));
    rmSync(join(files, small(A)));
    const back = backup(["restore-files", "before-the-deadline.dump"]);
    expect(back).toMatchObject({ status: 0 });
    expect(back.out).toContain("put back 2 files");
    expect(readFileSync(join(files, A), "utf8")).toBe(`picture ${A}`);
    // Deleted together when it is no longer wanted, its files go with the next prune.
    rmSync(dump);
    rmSync(list);
    rmSync(sums);
    expect(backup(["prune"], {}, NOW + 3 * 3600).status).toBe(0);
    expect(copies()).toEqual([]);
  });

  it("a dump copied to another name without its list is a database-only backup, and every command that meets it says so", () => {
    picture(A);
    rows(A);
    expect(backup(["now"]).status).toBe(0);
    copyFileSync(join(backups, at(NOW)), join(backups, "by-hand.dump"));
    expect(backup(["healthy"])).toMatchObject({
      status: 0,
      out: expect.stringContaining("note: by-hand.dump is a database-only backup"),
    });
    expect(backup(["list"]).out).toMatch(
      /by-hand\.dump {2}\d+ bytes {2}database only {2}\(set aside\)/,
    );
    const r = backup(["restore-files", "by-hand.dump"]);
    expect(r.status).toBe(1);
    expect(r.out).toContain("by-hand.dump is a database-only backup");
    // It keeps no file: once the scheduled backup that names the picture is gone, so is the copy.
    rows();
    expect(backup(["now"], {}, NOW + 3600).status).toBe(0);
    expect(copies()).toEqual([]);
  });

  it("sets nothing aside under a name that is a scheduled backup's, a path, or taken; nor a backup that is not whole", () => {
    picture(A);
    rows(A);
    expect(backup(["now"]).status).toBe(0);
    const held = readdirSync(backups).sort();
    for (const name of ["elochair-mine", "../outside", "a/b", ".hidden", "two words", ""]) {
      expect([name, backup(["set-aside", name]).status]).toEqual([name, 64]);
    }
    expect(backup(["set-aside"]).status).toBe(64);
    expect(readdirSync(backups).sort()).toEqual(held);
    expect(readdirSync(dir).sort()).toEqual(["backups", "bin", "files", "table"]);

    expect(backup(["set-aside", "kept.dump", at(NOW)]).status).toBe(0);
    expect(backup(["set-aside", "kept"])).toMatchObject({
      status: 1,
      out: expect.stringContaining("is there already"),
    });
    rmSync(join(backups, "files", A));
    expect(backup(["set-aside", "broken"])).toMatchObject({
      status: 1,
      out: expect.stringContaining("is not whole"),
    });
    expect(readdirSync(backups).sort()).toEqual(
      [...held, "kept.dump", "kept.files", "kept.sha256"].sort(),
    );
    // A database-only dump may be set aside, and is said to be one.
    writeFileSync(join(backups, at(NOW - 86_400)), "x");
    expect(backup(["set-aside", "last-year", at(NOW - 86_400)])).toMatchObject({
      status: 0,
      out: expect.stringContaining("It is a database-only backup"),
    });
    expect(existsSync(join(backups, "last-year.dump"))).toBe(true);
    expect(existsSync(join(backups, "last-year.files"))).toBe(false);
  });

  it("a database that holds no file, and one from before files, are backed up whole: the list is there and names nothing", () => {
    put(A);
    for (const noFiles of [
      () => rows(),
      () => writeFileSync(table, "-- a dump of a database with no table of files\n"),
    ]) {
      noFiles();
      // With or without anywhere to read files from: there are none to read.
      const without: Record<string, string>[] = [
        {},
        { FILES_DIR: "" },
        { FILES_DIR: join(dir, "not-mounted") },
      ];
      for (const env of without) {
        rmSync(backups, { recursive: true });
        mkdirSync(backups);
        expect(backup(["now"], env)).toMatchObject({ status: 0 });
        expect(readdirSync(backups).sort()).toEqual([at(NOW), listName(at(NOW))]);
        expect(readFileSync(listOf(NOW), "utf8")).toBe("");
        expect(backup(["healthy"], env)).toMatchObject({
          status: 0,
          out: expect.stringContaining("with the 0 files it names"),
        });
      }
    }
  });

  it("puts back the files a dump names that the app's directory lacks, and nothing else", () => {
    picture(A, "picture a");
    put(B, "picture b");
    rows(A, B);
    expect(backup(["now"]).status).toBe(0);
    // The volume is lost in part: B and A's small copy are gone, A is there, and C was added
    // since the dump.
    rmSync(join(files, B));
    rmSync(join(files, small(A)));
    put(C, "added since");
    const r = backup(["restore-files", "latest"]);
    expect(r).toMatchObject({ status: 0 });
    expect(r.out).toContain("put back 2 files");
    expect(r.out).toContain("1 were there already");
    expect(readFileSync(join(files, B), "utf8")).toBe("picture b");
    expect(readFileSync(join(files, small(A)), "utf8")).toBe(`small ${A}`);
    expect(statSync(join(files, B)).mode & 0o777).toBe(0o644);
    expect(readFileSync(join(files, C), "utf8")).toBe("added since");
    expect(readdirSync(files).sort()).toEqual([A, small(A), B, C].sort());
    // By the dump's name too; and a second time there is nothing to do.
    expect(backup(["restore-files", at(NOW)]).out).toContain("put back 0 files");
  });

  describe("restore-files puts back a backup that is right from end to end, and nothing of any other", () => {
    const outside = () => join(dir, "outside.txt");
    const D = `${"d".repeat(32)}.png`;
    /** A backup of A and B with their copies, and both gone from the app's directory. */
    function lost() {
      put(A);
      put(B);
      rows(A, B);
      expect(backup(["now"]).status).toBe(0);
      rmSync(join(files, A));
      rmSync(join(files, B));
      writeFileSync(outside(), "outside");
    }
    const good = () => readFileSync(listOf(NOW), "utf8");
    /** What can be wrong with a list, or with the copies it names: each stops the restore. */
    const wrongs: { what: string; list: () => string; said: string; broken?: () => void }[] = [
      {
        what: "a line with a word too many (a size, a SHA-256 and more)",
        list: () => good().replace(`${A} ${A.length}\n`, `${A} ${A.length} ${sha256(A)} extra\n`),
        said: `a line that cannot be read: ${A} ${A.length} ${sha256(A)} extra`,
      },
      {
        what: "a line cut short, with no size",
        list: () => good().replace(`${A} ${A.length}\n`, `${A}\n`),
        said: `a line that cannot be read: ${A}`,
      },
      {
        what: "a name with a slash in it",
        list: () => `${good()}../outside.txt 7\n`,
        said: "a line that cannot be read: ../outside.txt 7",
      },
      {
        what: "a name that is not the app's",
        list: () => `${good()}notes.txt 7\n`,
        said: "a line that cannot be read: notes.txt 7",
      },
      {
        what: "a blank line at its end",
        list: () => `${good()}\n`,
        said: "a line that cannot be read: (an empty line)",
      },
      {
        what: "a file the backup lacks",
        list: () => `${good()}${D} 70\n`,
        said: `${D} is missing`,
      },
      {
        what: "a copy that is a link",
        list: good,
        said: `${B} is missing`,
        broken: () => {
          rmSync(join(backups, "files", B));
          symlinkSync(outside(), join(backups, "files", B));
        },
      },
      {
        what: "a copy that is cut short",
        list: good,
        said: `${B} is 9 bytes, and the list says ${B.length}`,
        broken: () => writeFileSync(join(backups, "files", B), "cut short"),
      },
      {
        what: "a companion whose line cannot be read",
        list: good,
        said: "a line of its .sha256 that cannot be read",
        broken: () => writeFileSync(sumsPath(NOW), `${sha256(A)} files/${A}\n`),
      },
      {
        what: "a companion that names a file the list does not",
        list: good,
        said: `its .sha256 names ${D}, which the list does not`,
        broken: () => writeFileSync(sumsPath(NOW), `${sha256(D)}  files/${D}\n`),
      },
    ];

    it.each(wrongs)(
      "$what: every such thing is said, the command fails, and nothing at all was put back",
      ({ list, said, broken }) => {
        lost();
        writeFileSync(listOf(NOW), list());
        broken?.();
        const r = backup(["restore-files", "latest"]);
        expect(r.status).toBe(1);
        expect(r.out).toContain(said);
        expect(r.out).toContain("NOTHING was put back");
        expect(r.out).not.toMatch(/put back \d+ files/);
        // Not the file that is right either: the app's directory is as it was.
        expect(readdirSync(files)).toEqual([]);
        expect(readFileSync(outside(), "utf8")).toBe("outside");
        expect(readdirSync(dir).sort()).toEqual([
          "backups",
          "bin",
          "files",
          "outside.txt",
          "table",
        ]);
      },
    );

    it("the same backup as it was taken is put back whole; and a backup of no file at all is a backup, with nothing to put back", () => {
      lost();
      const r = backup(["restore-files", "latest"]);
      expect(r).toMatchObject({ status: 0 });
      expect(r.out).toContain("put back 2 files");
      expect(readdirSync(files).sort()).toEqual([A, B].sort());
      // An empty list: the database held no file.
      rows();
      expect(backup(["now"], {}, NOW + 3600)).toMatchObject({ status: 0 });
      expect(readFileSync(listOf(NOW + 3600), "utf8")).toBe("");
      const none = backup(["restore-files", "latest"], {}, NOW + 3600);
      expect(none).toMatchObject({ status: 0 });
      expect(none.out).toContain("put back 0 files");
      expect(readdirSync(files).sort()).toEqual([A, B].sort());
    });
  });

  it("says plainly when it has nowhere to put files, or the dump is a database-only backup", () => {
    put(A);
    rows(A);
    expect(backup(["now"]).status).toBe(0);
    const nowhere = backup(["restore-files", "latest"], { FILES_DIR: "" });
    expect(nowhere.status).toBe(1);
    expect(nowhere.out).toContain("run --rm restore-files latest");
    rmSync(listOf(NOW));
    const unlisted = backup(["restore-files", "latest"]);
    expect(unlisted.status).toBe(1);
    expect(unlisted.out).toContain("is a database-only backup: no list of files is beside it");
    expect(backup(["restore-files"]).status).toBe(64);
  });
});

describe.skipIf(!posix)(
  "deploy/backup-files.sh: which backups are whole, and which copies are no longer needed",
  () => {
    let dir: string;
    const A = `${"a".repeat(32)}.png`;
    const B = `${"b".repeat(32)}.jpg`;
    const C = `${"c".repeat(32)}.webp`;
    const SMALL = `${"a".repeat(32)}-small.webp`;
    /** A list: each file by its name, at the size its copy has here unless another is given. */
    const list = (name: string, names: (string | [string, number])[]) =>
      writeFileSync(
        join(dir, `${name}.files`),
        names
          .map((n) => (typeof n === "string" ? `${n} ${n.length}\n` : `${n[0]} ${n[1]}\n`))
          .join(""),
      );
    /** Every copy holds its own name: this is the SHA-256 of the copy of that name. */
    const sha = (name: string) => createHash("sha256").update(name).digest("hex");
    /**
     * A list's companion: for each of these copies the SHA-256 it has here, unless another is
     * given, as a checksum tool writes it.
     */
    const sums = (name: string, names: (string | [string, string])[]) =>
      writeFileSync(
        join(dir, `${name}.sha256`),
        names
          .map((n) =>
            typeof n === "string" ? `${sha(n)}  files/${n}\n` : `${n[1]}  files/${n[0]}\n`,
          )
          .join(""),
      );
    const run = (args: string[], env: Record<string, string> = {}) => {
      const r = spawnSync("sh", [UNUSED, ...args], { env: { PATH, ...env }, encoding: "utf8" });
      return { status: r.status, out: r.stdout.split("\n").filter(Boolean).sort() };
    };

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "elochair-backup-unused-test-"));
      mkdirSync(join(dir, "files"));
      // Every copy holds its own name: its size is the length of its name.
      for (const n of [
        A,
        B,
        C,
        SMALL,
        "notes.txt",
        "two words.png",
        `${"d".repeat(32)}.png.partial`,
        `${"D".repeat(32)}.png`,
        `${"e".repeat(32)}-large.webp`,
      ]) {
        writeFileSync(join(dir, "files", n), n);
      }
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it("names the copies that no list names, and never a file that is not the app's", () => {
      list("elochair-20270310T110000Z", [A, SMALL]);
      list("elochair-20270310T120000Z", [A, B]);
      expect(run(["unused", dir])).toEqual({ status: 0, out: [C] });
      list("elochair-20270310T130000Z", [C]);
      expect(run(["unused", dir])).toEqual({ status: 0, out: [] });
    });

    it("every list in the directory keeps its files, whatever it is called: a backup set aside under a name of the operator's own", () => {
      list("before-the-deadline", [A, SMALL]);
      expect(run(["unused", dir])).toEqual({ status: 0, out: [B, C].sort() });
      // A dump of that name without a list keeps nothing.
      rmSync(join(dir, "before-the-deadline.files"));
      writeFileSync(join(dir, "before-the-deadline.dump"), "x");
      list("elochair-20270310T120000Z", []);
      expect(run(["unused", dir])).toEqual({ status: 0, out: [A, SMALL, B, C].sort() });
    });

    it("names nothing while there is no list at all, or no directory of copies", () => {
      expect(run(["unused", dir])).toEqual({ status: 0, out: [] });
      rmSync(join(dir, "files"), { recursive: true });
      list("elochair-20270310T120000Z", [A]);
      expect(run(["unused", dir])).toEqual({ status: 0, out: [] });
    });

    it("an empty list is a list: a dump of a server that held no file keeps none", () => {
      list("elochair-20270310T120000Z", []);
      expect(run(["unused", dir])).toEqual({ status: 0, out: [A, SMALL, B, C].sort() });
    });

    it("says which files a list names that are not among the copies at their size: a backup is whole when there are none", () => {
      const D = `${"d".repeat(32)}.png`;
      const linked = `${"9".repeat(32)}.png`;
      symlinkSync(join(dir, "files", A), join(dir, "files", linked));
      list("whole", [A, SMALL, B]);
      list("empty", []);
      list("lacking", [A, D]);
      list("short", [A, [B, B.length + 1]]);
      list("linked", [[linked, A.length]]);
      list("foreign", [A, ["notes.txt", 9], ["../files/notes.txt", 9]]);
      writeFileSync(join(dir, "unsized.files"), `${A}\n`);
      writeFileSync(join(dir, "wordy.files"), `${A} ${A.length} more\n`);
      const missing = (name: string) => run(["missing", dir, join(dir, `${name}.files`)]);
      expect(missing("whole")).toEqual({ status: 0, out: [] });
      expect(missing("empty")).toEqual({ status: 0, out: [] });
      expect(missing("lacking")).toEqual({ status: 0, out: [D] });
      expect(missing("short")).toEqual({ status: 0, out: [B] });
      expect(missing("linked")).toEqual({ status: 0, out: [linked] });
      expect(missing("foreign")).toEqual({
        status: 0,
        out: ["../files/notes.txt", "notes.txt"],
      });
      expect(missing("unsized")).toEqual({ status: 0, out: [A] });
      expect(missing("wordy")).toEqual({ status: 0, out: [A] });
      expect(missing("no-such-list").status).toBe(66);
      // The list is a name and a size, as it always was: a line that ends with a SHA-256 is
      // no line of a list (RC-…-002), and the SHA-256 is beside the list, in its companion.
      writeFileSync(join(dir, "three-words.files"), `${A} ${A.length} ${sha(A)}\n`);
      expect(missing("three-words")).toEqual({ status: 0, out: [A] });
      list("hashed", [A, SMALL]);
      sums("hashed", [A, SMALL]);
      list("mixed", [A, B]);
      sums("mixed", [A]);
      expect(missing("hashed")).toEqual({ status: 0, out: [] });
      expect(missing("mixed")).toEqual({ status: 0, out: [] });
      // A companion is a SHA-256, two spaces, files/ and a name of its own list, once on a
      // line: with anything else its backup is not whole.
      const unread = "(a line of its .sha256 that cannot be read)";
      for (const [name, text, said] of [
        ["one-space", `${sha(A)} files/${A}\n`, unread],
        ["starred", `${sha(A)} *files/${A}\n`, unread],
        ["short-hash", `${sha(A).slice(1)}  files/${A}\n`, unread],
        ["long-hash", `${sha(A)}0  files/${A}\n`, unread],
        ["capital-hash", `${sha(A).toUpperCase()}  files/${A}\n`, unread],
        ["no-folder", `${sha(A)}  ${A}\n`, unread],
        ["elsewhere", `${sha(A)}  files/../files/${A}\n`, unread],
        ["wordier", `${sha(A)}  files/${A} more\n`, unread],
        ["twice", `${sha(A)}  files/${A}\n${sha(A)}  files/${A}\n`, unread],
        ["blank", `${sha(A)}  files/${A}\n\n`, unread],
        ["another", `${sha(A)}  files/${A}\n${sha(C)}  files/${C}\n`, C],
      ] as const) {
        list(name, [A]);
        writeFileSync(join(dir, `${name}.sha256`), text);
        expect([name, missing(name)]).toEqual([name, { status: 0, out: [said] }]);
      }
      // And the lists that are whole, by name. It goes by size and opens no file, and says
      // so; and for how many of a list's files a SHA-256 is on record beside it.
      expect(run(["complete", dir])).toEqual({
        status: 0,
        out: [
          "empty.files by-size sha256:0/0",
          "hashed.files by-size sha256:2/2",
          "mixed.files by-size sha256:1/2",
          "whole.files by-size sha256:0/3",
        ],
      });
      // Going by names and sizes, these read no file: a copy that went bad at its size is
      // still "there". That is what `verify` is for.
      writeFileSync(join(dir, "files", A), A.replace(/^./, "X"));
      expect(missing("hashed")).toEqual({ status: 0, out: [] });
      expect(run(["complete", dir]).out).toContain("hashed.files by-size sha256:2/2");
      rmSync(join(dir, "files"), { recursive: true });
      expect(run(["complete", dir])).toEqual({
        status: 0,
        out: ["empty.files by-size sha256:0/0"],
      });
    });

    describe.skipIf(!realSha256sum)("reading the copies", () => {
      const stamp = (hour: number) => `elochair-20270310T${hour}0000Z`;
      const verify = (...more: string[]) => {
        const r = spawnSync("sh", [UNUSED, "verify", dir, ...more], {
          env: { PATH },
          encoding: "utf8",
        });
        return { status: r.status, out: r.stdout.split("\n").filter(Boolean), err: r.stderr };
      };
      /** A stock checksum tool, run from inside the directory on one companion. */
      const stock = (name: string) =>
        spawnSync(realSha256sum, ["-c", `${name}.sha256`], { cwd: dir, encoding: "utf8" });

      it("verify reads every copy the lists name and holds it to its size and to the SHA-256 beside its list: it prints what is wrong, says which copies it could check by size only, and fails; a stock tool says the same of a companion", () => {
        const D = `${"d".repeat(32)}.png`;
        // With no list at all nothing says what should be there: that is not a pass.
        expect(verify()).toMatchObject({
          status: 1,
          out: [expect.stringContaining("there is no list of files here")],
        });
        list(stamp(10), [A, SMALL, B]);
        sums(stamp(10), [A, SMALL, B]);
        list(stamp(11), [A, C]);
        sums(stamp(11), [A]);
        list("empty", []);
        expect(verify()).toEqual({
          status: 0,
          out: [
            `${stamp(10)}.files: whole: 3 copies, 3 checked by SHA-256, 0 by size only, 0 wrong`,
            `${stamp(11)}.files: whole: 2 copies, 1 checked by SHA-256, 1 by size only, 0 wrong`,
            "empty.files: whole: 0 copies, 0 checked by SHA-256, 0 by size only, 0 wrong",
          ],
          err: "",
        });
        expect(stock(stamp(10))).toMatchObject({
          status: 0,
          stdout: [A, SMALL, B].map((n) => `files/${n}: OK\n`).join(""),
        });
        // One list alone.
        expect(verify(join(dir, `${stamp(11)}.files`)).out).toEqual([
          `${stamp(11)}.files: whole: 2 copies, 1 checked by SHA-256, 1 by size only, 0 wrong`,
        ]);
        expect(verify(join(dir, "no-such.files")).status).toBe(66);
        // A copy that went bad at its size: only a SHA-256 can tell, and where no companion
        // has one for it (C), nothing can.
        writeFileSync(join(dir, "files", A), A.replace(/^./, "X"));
        writeFileSync(join(dir, "files", C), C.replace(/^./, "X"));
        expect(verify()).toMatchObject({
          status: 1,
          out: [
            `${stamp(10)}.files: ${A} is not the file the list names: its SHA-256 differs`,
            `${stamp(10)}.files: NOT WHOLE: 3 copies, 2 checked by SHA-256, 0 by size only, 1 wrong`,
            `${stamp(11)}.files: ${A} is not the file the list names: its SHA-256 differs`,
            `${stamp(11)}.files: NOT WHOLE: 2 copies, 0 checked by SHA-256, 1 by size only, 1 wrong`,
            "empty.files: whole: 0 copies, 0 checked by SHA-256, 0 by size only, 0 wrong",
          ],
        });
        expect(stock(stamp(10)).status).not.toBe(0);
        expect(stock(stamp(10)).stdout).toContain(`files/${A}: FAILED`);
        writeFileSync(join(dir, "files", A), A);
        rmSync(join(dir, "damaged"));
        // Everything else that can be wrong with a list, a companion or a copy, each in its
        // own words: a copy that is gone, cut short or a link; a name that is not the app's;
        // a line with a word too many, one cut short, and an empty one.
        const linked = `${"9".repeat(32)}.png`;
        symlinkSync(join(dir, "files", A), join(dir, "files", linked));
        writeFileSync(
          join(dir, "wrong.files"),
          [
            `${D} ${D.length}`,
            `${B} ${B.length + 1}`,
            `${linked} ${A.length}`,
            "notes.txt 9",
            `${A} ${A.length} ${sha(A)}`,
            A,
            "",
            "",
          ].join("\n"),
        );
        sums("wrong", [D, B, [C, sha(C)]]);
        writeFileSync(
          join(dir, "wrong.sha256"),
          `${readFileSync(join(dir, "wrong.sha256"), "utf8")}${sha(A)} files/${A}\n`,
        );
        expect(verify(join(dir, "wrong.files"))).toMatchObject({
          status: 1,
          out: [
            `wrong.files: a line of its .sha256 that cannot be read: ${sha(A)} files/${A}`,
            `wrong.files: ${D} is missing`,
            `wrong.files: ${B} is ${B.length} bytes, and the list says ${B.length + 1}`,
            `wrong.files: ${linked} is missing`,
            "wrong.files: a line that cannot be read: notes.txt 9",
            `wrong.files: a line that cannot be read: ${A} ${A.length} ${sha(A)}`,
            `wrong.files: a line that cannot be read: ${A}`,
            "wrong.files: a line that cannot be read: (an empty line)",
            `wrong.files: its .sha256 names ${C}, which the list does not`,
            "wrong.files: NOT WHOLE: 7 copies, 0 checked by SHA-256, 0 by size only, 7 wrong",
          ],
        });
        if (process.getuid?.() !== 0) {
          chmodSync(join(dir, "files", B), 0o000);
          expect(verify(join(dir, `${stamp(10)}.files`)).out).toContain(
            `${stamp(10)}.files: ${B} could not be read`,
          );
          chmodSync(join(dir, "files", B), 0o644);
        }
        // A SHA-256 is held to another as the word it is, never as a number: two that hold
        // digits only, and differ in the last, are two (as numbers awk takes them for one).
        const digits = join(dir, "digits");
        mkdirSync(digits);
        writeFileSync(
          join(digits, "sha256sum"),
          `#!/bin/sh\ncat >/dev/null\necho "${"1".repeat(64)}  -"\n`,
        );
        chmodSync(join(digits, "sha256sum"), 0o755);
        const withDigits = (last: string) => {
          list("digits", [A]);
          sums("digits", [[A, `${"1".repeat(63)}${last}`]]);
          return spawnSync("sh", [UNUSED, "verify", dir, join(dir, "digits.files")], {
            env: { PATH: `${digits}:${PATH}` },
            encoding: "utf8",
          });
        };
        expect(withDigits("1")).toMatchObject({ status: 0 });
        const other = withDigits("2");
        expect(other.status).toBe(1);
        expect(other.stdout).toContain(`${A} is not the file the list names`);
        // The SHA-256 of one file, as verify computes it.
        const one = spawnSync("sh", [UNUSED, "sha256", join(dir, "files", A)], {
          env: { PATH },
          encoding: "utf8",
        });
        expect(one).toMatchObject({ status: 0, stdout: `${sha(A)}\n` });
        expect(
          spawnSync("sh", [UNUSED, "sha256", join(dir, "files", "none")], { env: { PATH } }).status,
        ).toBe(66);
      });

      it("what a check finds wrong with a copy that is there is written down, and nothing may be pruned while it stands: only a check of every list that reads the copy and finds it right clears it, or taking the copy away", () => {
        const one = { ...keepEnv({ ...OFF, hourly: 1 }), BACKUP_RETENTION_SCRIPT: RETENTION };
        const prune = () => {
          const r = spawnSync("sh", [UNUSED, "prune", dir], {
            env: { PATH, ...one },
            encoding: "utf8",
          });
          return { status: r.status, out: r.stdout, err: r.stderr };
        };
        const record = () =>
          existsSync(join(dir, "damaged")) ? readFileSync(join(dir, "damaged"), "utf8") : "";
        for (const hour of [10, 11, 12]) writeFileSync(join(dir, `${stamp(hour)}.dump`), "x");
        // An older backup that does not name A; two that do, the newer with C by size only.
        list(stamp(10), [B]);
        list(stamp(11), [A, B]);
        sums(stamp(11), [A, B]);
        list(stamp(12), [A, B, C]);
        sums(stamp(12), [A, B]);
        const byPolicy = `${stamp(11)}.dump\n${stamp(10)}.dump\n`;
        expect(verify().status).toBe(0);
        expect(record()).toBe("");
        expect(prune()).toEqual({ status: 0, out: byPolicy, err: "" });
        // A changes where it lies, to other bytes of its size. By names and sizes nothing
        // has: every list is still "complete", and the policy would let the older ones go.
        writeFileSync(join(dir, "files", A), A.replace(/^./, "X"));
        expect(run(["complete", dir]).out).toHaveLength(3);
        expect(prune()).toEqual({ status: 0, out: byPolicy, err: "" });
        // A check reads it, and writes it down.
        expect(verify().status).toBe(1);
        const ofA = `${A} sha256: is not the file ${stamp(11)}.files names\n`;
        expect(record()).toBe(ofA);
        expect(run(["damaged", dir])).toEqual({ status: 0, out: [ofA.trim()] });
        // From then on nothing may be pruned: the backups that hold it are no good ones.
        const refused = prune();
        expect(refused).toMatchObject({ status: 75, out: "" });
        expect(refused.err).toContain("nothing may be pruned");
        expect(refused.err).toContain(A);
        // A check of one list clears nothing, whether it does not name the copy or does; and
        // what one finds is added. C is cut short: its backup has no SHA-256 for it.
        expect(verify(join(dir, `${stamp(10)}.files`)).status).toBe(0);
        expect(record()).toBe(ofA);
        writeFileSync(join(dir, "files", C), "cut");
        expect(verify(join(dir, `${stamp(12)}.files`)).status).toBe(1);
        const ofC = `${C} size: is 3 bytes, and ${stamp(12)}.files says ${C.length}\n`;
        expect(record()).toBe(ofA + ofC);
        // Both are put right where they lie. A check of every list reads A, finds it the
        // file its lists name, and clears it; C is the size its list says again, which is
        // all that was wrong with it and all there is to hold it to.
        writeFileSync(join(dir, "files", A), A);
        writeFileSync(join(dir, "files", C), C);
        expect(prune().status).toBe(75);
        expect(verify(join(dir, `${stamp(11)}.files`)).status).toBe(0);
        expect(record()).toBe(ofA + ofC);
        expect(verify()).toMatchObject({ status: 0, err: "" });
        expect(record()).toBe("");
        expect(existsSync(join(dir, "damaged"))).toBe(false);
        expect(prune()).toEqual({ status: 0, out: byPolicy, err: "" });
        // A copy on record for its SHA-256 is not cleared by a list that knows it by size
        // only: nothing read it. It is, once it is taken away.
        writeFileSync(join(dir, "damaged"), `${C} sha256: is not the file its row names\n`);
        expect(verify().status).toBe(0);
        expect(record()).toBe(`${C} sha256: is not the file its row names\n`);
        expect(prune().status).toBe(75);
        rmSync(join(dir, "files", C));
        expect(run(["damaged", dir])).toEqual({ status: 0, out: [] });
        // (Its backup is then not whole, and the policy holds to the newest that is.)
        expect(prune()).toEqual({ status: 0, out: `${stamp(10)}.dump\n`, err: "" });
        expect(verify().status).toBe(1);
        expect(record()).toBe("");
      });

      it.skipIf(process.getuid?.() === 0)(
        "where the directory cannot be written to, verify fails as it would have and says that nothing was recorded",
        () => {
          list(stamp(10), [A]);
          sums(stamp(10), [A]);
          writeFileSync(join(dir, "files", A), A.replace(/^./, "X"));
          chmodSync(dir, 0o555);
          try {
            const r = verify();
            expect(r.status).toBe(1);
            expect(r.out[0]).toContain(`${A} is not the file the list names`);
            expect(r.err).toContain("was NOT recorded");
            expect(existsSync(join(dir, "damaged"))).toBe(false);
          } finally {
            chmodSync(dir, 0o755);
          }
        },
      );
    });

    it("where neither sha256sum nor shasum is installed, verify says so and fails: nothing is taken for checked, with or without a SHA-256 beside the lists", () => {
      const tools = toolsWithoutHashes(join(dir, "tools"));
      list("elochair-20270310T100000Z", [A]);
      sums("elochair-20270310T100000Z", [A]);
      list("elochair-20270310T110000Z", [B]);
      for (const args of [
        ["verify", dir],
        ["verify", dir, join(dir, "elochair-20270310T110000Z.files")],
        ["sha256", join(dir, "files", A)],
      ]) {
        const r = spawnSync("sh", [UNUSED, ...args], { env: { PATH: tools }, encoding: "utf8" });
        expect(r.status).toBe(69);
        expect(r.stdout).toBe("");
        expect(r.stderr).toContain("neither sha256sum nor shasum is installed here");
      }
      expect(existsSync(join(dir, "damaged"))).toBe(false);
      // What reads no file goes on as it did.
      expect(run(["complete", dir], { PATH: tools })).toEqual({
        status: 0,
        out: [
          "elochair-20270310T100000Z.files by-size sha256:1/1",
          "elochair-20270310T110000Z.files by-size sha256:0/1",
        ],
      });
    });

    it("lets the policy take a whole backup only for a newer whole one, and the other dumps as they always went", () => {
      const stamp = (hour: number) => `elochair-20270310T${String(hour).padStart(2, "0")}0000Z`;
      const dump = (hour: number) => writeFileSync(join(dir, `${stamp(hour)}.dump`), "x");
      const one = { ...keepEnv({ ...OFF, hourly: 1 }) };
      const prune = (env = one) =>
        run(["prune", dir], { ...env, BACKUP_RETENTION_SCRIPT: RETENTION });
      // 8 and 9 o'clock: database only. 10: whole. 11: lacks a copy. 12: database only.
      for (const hour of [8, 9, 10, 11, 12]) dump(hour);
      list(stamp(10), [A, SMALL]);
      list(stamp(11), [A, `${"d".repeat(32)}.png`]);
      // By names alone the policy would keep 12 and let 10 go. Here 10 stays: it is the
      // newest whole backup. 12 stays as the newest of all; the rest go as dumps always did.
      expect(prune()).toEqual({ status: 0, out: [8, 9, 11].map((h) => `${stamp(h)}.dump`) });
      // A newer whole backup, and 10 may go.
      dump(13);
      list(stamp(13), [B]);
      expect(prune()).toEqual({
        status: 0,
        out: [8, 9, 10, 11, 12].map((h) => `${stamp(h)}.dump`),
      });
      // A list without its dump is no backup, and a dump under another name is never printed.
      list(stamp(14), []);
      writeFileSync(join(dir, "before-the-deadline.dump"), "x");
      expect(prune().out).toEqual([8, 9, 10, 11, 12].map((h) => `${stamp(h)}.dump`));
      // On a setting it cannot read it prints nothing and fails: nothing may be deleted.
      expect(prune({ BACKUP_KEEP_DAILY: "lots" })).toEqual({ status: 65, out: [] });
      // With every dump whole it is the policy and nothing else.
      for (const hour of [8, 9, 11, 12]) list(stamp(hour), []);
      list(stamp(11), [A]);
      const names = [8, 9, 10, 11, 12, 13].map((h) => `${stamp(h)}.dump`);
      const two = keepEnv({ ...OFF, hourly: 2 });
      expect(prune(two).out).toEqual(retention("prune", names, { ...OFF, hourly: 2 }).out.sort());
    });

    it("prints nothing and fails when it is not told what to do", () => {
      for (const args of [
        [],
        ["unused"],
        ["delete", dir],
        ["unused", dir, "more"],
        ["missing", dir],
        ["complete"],
        ["prune", dir, "more"],
        ["verify"],
        ["verify", dir, "a", "b"],
        ["damaged"],
        ["damaged", dir, "more"],
        ["sha256"],
        ["sha256", dir, "more"],
      ]) {
        expect(run(args)).toEqual({ status: 64, out: [] });
      }
    });
  },
);

describe.skipIf(!posix)('deploy/README.md: the commands under "Off the server"', () => {
  let dir: string;
  let server: string;
  let copy: string;
  const NOW = seconds("2027-02-14T23:00:00Z");
  /** Sixty hourly dumps, as the server holds them, and what else is in its directory. */
  const dumps = Array.from({ length: 60 }, (_, i) => at(NOW - i * 3600));
  const pinned = "before-the-deadline.dump";
  const others = [pinned, `${at(NOW + 1800)}.partial`, ".gitignore", "last-failure"];
  const listOf = (dump: string) => dump.replace(/\.dump$/, ".files");

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "elochair-offserver-test-"));
    server = join(dir, "server");
    copy = join(dir, "copy");
    mkdirSync(server);
    mkdirSync(copy);
    for (const n of [...dumps, ...others]) writeFileSync(join(server, n), n);
    // The two things the operator puts in the copy's directory by hand.
    copyFileSync(RETENTION, join(copy, "backup-retention.sh"));
    copyFileSync(UNUSED, join(copy, "backup-files.sh"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** The one command of that section that starts with `start`, exactly as it is written there. */
  function documented(start: string): string {
    const section =
      readFileSync(README, "utf8").split("\n### Off the server\n")[1]?.split("\n### ")[0] ?? "";
    const lines = section.split("\n").filter((line) => line.startsWith(start));
    expect(lines).toHaveLength(1);
    return lines[0] ?? "";
  }
  const inCopy = (command: string, env: Record<string, string> = {}) =>
    spawnSync("sh", ["-c", command], { cwd: copy, env: { PATH, ...env }, encoding: "utf8" });
  const held = () => readdirSync(copy).sort();
  const withScript = (names: string[]) =>
    [...names, "backup-files.sh", "backup-retention.sh"].sort();

  it("keeps a copy of the dumps to the policy's rolling set, by their names alone where they are database-only", () => {
    const prune = documented("sh ./backup-files.sh prune");
    for (const n of [...dumps, pinned, "notes.txt"]) writeFileSync(join(copy, n), n);

    // A setting that is not a whole number deletes nothing.
    inCopy(prune, { BACKUP_KEEP_DAILY: "lots" });
    expect(held()).toEqual(withScript([...dumps, pinned, "notes.txt"]));

    expect(inCopy(prune).status).toBe(0);
    const stay = expectedToStay(dumps, DEFAULTS);
    expect(stay.length).toBeLessThan(dumps.length);
    expect(held()).toEqual(withScript([...stay, pinned, "notes.txt"]));
  });

  it.skipIf(!hasRsync)(
    "copies every finished dump and nothing else, deletes nothing on the server, and settles",
    () => {
      const written = documented("rsync -a ");
      const pull = written.replace("<user>@<server>:/srv/elochair/deploy/backups/", `"${server}/"`);
      expect(pull).not.toBe(written);
      const prune = documented("sh ./backup-files.sh prune");
      const stay = expectedToStay(dumps, DEFAULTS);

      expect(inCopy(pull).status).toBe(0);
      expect(held()).toEqual(withScript([...dumps, pinned]));
      expect(inCopy(prune).status).toBe(0);
      expect(held()).toEqual(withScript([...stay, pinned]));

      // The next round fetches again what the server still has, and ends with the same set.
      expect(inCopy(pull).status).toBe(0);
      expect(inCopy(prune).status).toBe(0);
      expect(held()).toEqual(withScript([...stay, pinned]));
      expect(readdirSync(server).sort()).toEqual([...dumps, ...others].sort());
    },
  );

  it.skipIf(!hasRsync)(
    "copies the files with the dumps that name them, keeps each copy as long as a list that names it, and never lets a backup that has not all arrived push a whole one out",
    () => {
      const pull = documented("rsync -a ").replace(
        "<user>@<server>:/srv/elochair/deploy/backups/",
        `"${server}/"`,
      );
      const prune = documented("sh ./backup-files.sh prune");
      const sweep = documented("sh ./backup-files.sh unused");
      const verify = documented("sh ./backup-files.sh verify");
      const stay = expectedToStay(dumps, DEFAULTS);
      const gone = dumps.filter((d) => !stay.includes(d));
      const [old, kept, both, aside] = ["1", "2", "3", "5"].map((d) => `${d.repeat(32)}.png`) as [
        string,
        string,
        string,
        string,
      ];
      const small = `${"2".repeat(32)}-small.webp`;
      // A list's line as the server writes one, a name and a size, and the line of its
      // companion for the same file (every file here holds its own name).
      const entry = (name: string) => `${name} ${name.length}\n`;
      const sumEntry = (name: string) =>
        `${createHash("sha256").update(name).digest("hex")}  files/${name}\n`;
      const sumsOf = (dump: string) => dump.replace(/\.dump$/, ".sha256");
      // On the server: a file only a dump the policy drops names, one a dump it keeps names
      // (with its small copy), one both name, and one that only a backup set aside names; a
      // copy still being written, and a file that is nobody's.
      mkdirSync(join(server, "files"));
      for (const n of [
        old,
        kept,
        small,
        both,
        aside,
        `${"4".repeat(32)}.png.partial`,
        "notes.txt",
      ]) {
        writeFileSync(join(server, "files", n), n);
      }
      for (const d of dumps) writeFileSync(join(server, listOf(d)), "");
      writeFileSync(join(server, listOf(gone[0] ?? "")), entry(old) + entry(both));
      writeFileSync(join(server, listOf(stay[0] ?? "")), entry(kept) + entry(small) + entry(both));
      writeFileSync(join(server, listOf(pinned)), entry(aside));
      // Each of the two has its companion; the backup set aside is from before the SHA-256.
      writeFileSync(join(server, sumsOf(gone[0] ?? "")), sumEntry(old) + sumEntry(both));
      writeFileSync(
        join(server, sumsOf(stay[0] ?? "")),
        sumEntry(kept) + sumEntry(small) + sumEntry(both),
      );

      expect(inCopy(pull).status).toBe(0);
      // Every list came with its dump, and the files; never the unfinished copy or what is
      // not a file of the app's.
      expect(readdirSync(join(copy, "files")).sort()).toEqual(
        [old, kept, small, both, aside].sort(),
      );
      expect(held().filter((n) => n.endsWith(".files"))).toHaveLength(dumps.length + 1);
      expect(
        held()
          .filter((n) => n.endsWith(".sha256"))
          .sort(),
      ).toEqual([sumsOf(gone[0] ?? ""), sumsOf(stay[0] ?? "")].sort());
      // Before any list is dropped, nothing is unused.
      expect(inCopy(sweep).status).toBe(0);
      expect(readdirSync(join(copy, "files"))).toHaveLength(5);

      expect(inCopy(prune).status).toBe(0);
      expect(inCopy(sweep).status).toBe(0);
      // A list goes with its dump, and the copy only that dump named goes with the list. The
      // backup that was set aside keeps its list and its file, whatever it is called.
      expect(
        held()
          .filter((n) => n.endsWith(".files"))
          .sort(),
      ).toEqual([...stay, pinned].map(listOf).sort());
      expect(readdirSync(join(copy, "files")).sort()).toEqual([kept, small, both, aside].sort());
      // And a companion goes with its dump and its list.
      expect(held().filter((n) => n.endsWith(".sha256"))).toEqual([sumsOf(stay[0] ?? "")]);
      // Nothing was deleted on the server.
      expect(readdirSync(join(server, "files"))).toHaveLength(7);

      // The line before the pruning reads what arrived and holds it to each list: every
      // backup in the copy is whole, its files checked by their SHA-256, or by size where a
      // backup has no companion.
      if (realSha256sum) {
        const read = inCopy(verify);
        expect(read).toMatchObject({ status: 0, stderr: "" });
        expect(read.stdout).toContain(
          `${listOf(stay[0] ?? "")}: whole: 3 copies, 3 checked by SHA-256, 0 by size only, 0 wrong`,
        );
        expect(read.stdout).toContain(
          `${listOf(pinned)}: whole: 1 copies, 0 checked by SHA-256, 1 by size only, 0 wrong`,
        );
        expect(read.stdout).not.toContain("NOT WHOLE");
        // A stock tool says the same of one backup, from inside the copy.
        expect(spawnSync(realSha256sum, ["-c", sumsOf(stay[0] ?? "")], { cwd: copy }).status).toBe(
          0,
        );
        // A file that arrived damaged, at its size. This line names the file and the
        // backup, says so, and writes it down; and while that stands the line after it
        // deletes nothing, however few dumps the policy would keep.
        writeFileSync(join(copy, "files", both), both.replace(/^./, "X"));
        const bad = inCopy(verify);
        expect(bad.stdout).toContain(
          `${listOf(stay[0] ?? "")}: ${both} is not the file the list names: its SHA-256 differs`,
        );
        expect(bad.stdout).toContain(
          "NOT WHOLE: 3 copies, 2 checked by SHA-256, 0 by size only, 1 wrong",
        );
        expect(bad.stderr).toContain("is not what its list says");
        expect(readFileSync(join(copy, "damaged"), "utf8")).toContain(`${both} sha256:`);
        const before = held();
        const blocked = inCopy(prune, keepEnv({ ...OFF, hourly: 1 }));
        expect(blocked.stderr).toContain("nothing may be pruned");
        expect(blocked.stderr).toContain(both);
        expect(held()).toEqual(before);
        // Put right as the README says: the file is deleted here, the next pull brings it
        // again, and the check reads it and clears the record.
        rmSync(join(copy, "files", both));
        expect(inCopy(pull).status).toBe(0);
        expect(inCopy(verify)).toMatchObject({ status: 0, stderr: "" });
        expect(existsSync(join(copy, "damaged"))).toBe(false);
        expect(inCopy(prune)).toMatchObject({ status: 0, stderr: "" });
      }

      // A pull that was cut short: the newest dump and its list are here, one of its files is
      // not. With a policy of one dump, the newest whole backup stays beside it.
      rmSync(join(copy, "files", kept));
      const one = keepEnv({ ...OFF, hourly: 1 });
      expect(inCopy(prune, one).status).toBe(0);
      expect(held().filter((n) => n.endsWith(".dump"))).toEqual([stay[0], stay[1], pinned].sort());
      // The next pull brings the file, the backup is whole, and the older one may go.
      expect(inCopy(pull).status).toBe(0);
      expect(inCopy(prune, one).status).toBe(0);
      expect(
        held()
          .filter((n) => n.endsWith(".dump"))
          .filter((n) => n !== pinned),
      ).toEqual(expect.arrayContaining([stay[0]]));
      expect(held()).not.toContain(stay[1]);
      // With no list at all in the copy, the last line removes nothing.
      for (const n of held().filter((x) => x.endsWith(".files"))) rmSync(join(copy, n));
      expect(inCopy(sweep).status).toBe(0);
      expect(readdirSync(join(copy, "files")).length).toBeGreaterThan(0);
    },
  );
});
