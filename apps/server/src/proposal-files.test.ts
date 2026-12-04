import { createHash } from "node:crypto";
import {
  existsSync,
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
import { findLeaks } from "@elochair/policy/testing";
import { type ConferenceConfigInput, FILES, MEGABYTE } from "@elochair/schema";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { and, eq, like, sql } from "drizzle-orm";
import type { Hono } from "hono";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCli } from "./cli";
import type { AppEnv } from "./context";
import { assignments, auditLog, conferences, submissionFiles, submissions } from "./db/schema";
import { loadEnv } from "./env";
import { filesFormats, fixtureCall } from "./fixtures";
import { Budget, RateLimiter } from "./ratelimit";
import { createApiToken, grantRole, saveConference } from "./repo";
import {
  type FileStore,
  FilesDirError,
  isStoredName,
  openFileStore,
  smallNameOf,
} from "./services/fileStore";
import {
  checkFiles,
  readUpload,
  recordMissingHashes,
  UPLOAD_PACE,
  UploadDesk,
  uploadMs,
} from "./services/files";
import {
  cleanImage,
  ImageFailed,
  ImageRefused,
  isAnimatedPng,
  isWholePng,
  smallCopy,
  sniffKind,
  whyNotWritten,
} from "./services/images";
import { resetTestData } from "./services/testPeople";
import {
  animatedPng,
  animatedWebp,
  HIDDEN,
  jpegStarts,
  jpegWithHiddenDetails,
  otherKind,
  plainPicture,
  pngChunk,
  pngClaiming,
  pngWithText,
  scriptedSvg,
  scriptTail,
} from "./test-images";
import { call, makeTestApp, ORIGIN, personId, signIn, type TestApp } from "./testkit";

/*
 * Files on a form (spec 05, §1.5, step 3): what happens to a picture on arrival, who may add,
 * remove and read one by each route, what is kept and where, and when a file leaves the disk.
 * Each rule of the spec has a test here that fails without it.
 *
 * The conference is the made-up call with two formats of its own, which no real conference
 * has: a work reviewed anonymized ("blind_work") and one whose reviewers are shown names
 * ("shown_work"). Each asks for pictures twice: "images", which says nothing about anonymity
 * and so is identifying, and "diagram", required, which the chairs said may be shown.
 *
 * Every picture is made by code (test-images.ts): a few pixels, and never a photograph.
 */

const NOW = new Date("2027-02-01T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const K = "files-call";
const AGREEMENTS = fixtureCall.agreements?.map((a) => ({ key: a.key, version: a.version })) ?? [];

function theCall(slug: string): ConferenceConfigInput {
  const config = structuredClone(fixtureCall);
  config.slug = slug;
  config.submissionTypes = [...config.submissionTypes, ...structuredClone(filesFormats)];
  return config;
}

let t: TestApp;
let store: FileStore;
let dir: string;
let conferenceId: string;
type Who = "owner" | "co" | "invitee" | "stranger" | "chair" | "reviewer" | "other";
const WHO: Who[] = ["owner", "co", "invitee", "stranger", "chair", "reviewer", "other"];
const cookies = {} as Record<Who, string>;
const ids = {} as Record<Who, string>;
const address = (who: string) => `pf-${who}@example.org`;

type FileView = {
  id: string;
  fieldKey: string;
  kind: string;
  bytes: number;
  width: number;
  height: number;
  description: string;
};
type Sub = {
  id: string;
  version: number;
  view: string;
  status: string;
  files?: FileView[];
  fileCounts?: Record<string, number>;
};

type Asker = { cookie?: string; token?: string; internal?: boolean };
type UploadOpts = {
  /** What the picture shows. `null` sends no description at all. */
  description?: string | null;
  /** The header's value as it is sent, where a test writes it itself. */
  rawDescription?: string;
  version?: number | string;
  query?: string;
  contentType?: string | null;
  origin?: string | null;
  headers?: Record<string, string>;
};

/** Send a file as the page does: the bytes as the body, the description in a header. */
async function upload(
  who: Asker,
  s: { id: string; version: number },
  field: string,
  body: Uint8Array | ReadableStream<Uint8Array>,
  opts: UploadOpts = {},
) {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  if (who.cookie) headers.cookie = who.cookie;
  if (who.token) headers.authorization = `Bearer ${who.token}`;
  if (opts.contentType !== null) {
    headers["content-type"] = opts.contentType ?? "application/octet-stream";
  }
  if (opts.rawDescription !== undefined) headers["x-file-description"] = opts.rawDescription;
  else if (opts.description !== null) {
    headers["x-file-description"] = encodeURIComponent(opts.description ?? "A made-up picture");
  }
  const query = opts.query ?? `version=${opts.version ?? s.version}`;
  const request = new Request(
    `http://local/api/submissions/${s.id}/fields/${field}/files?${query}`,
    { method: "POST", headers, body: body as never, duplex: "half" } as RequestInit,
  );
  const res = await (who.internal ? t.internal : t.public).request(request);
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  // biome-ignore lint/suspicious/noExplicitAny: tests assert on loosely typed JSON responses
  return { status: res.status, json: json as any, headers: res.headers };
}

/** Ask for a file as a page's picture does, and take what comes back as it is. */
async function fetchFile(
  who: Asker,
  submissionId: string,
  fileId: string,
  opts: { headers?: Record<string, string>; method?: string; size?: string; query?: string } = {},
) {
  const headers: Record<string, string> = { ...opts.headers };
  if (who.cookie) headers.cookie = who.cookie;
  if (who.token) headers.authorization = `Bearer ${who.token}`;
  const res = await (who.internal ? t.internal : t.public).request(
    `/api/submissions/${submissionId}/files/${fileId}${opts.query ?? (opts.size === undefined ? "" : `?size=${opts.size}`)}`,
    { method: opts.method ?? "GET", headers },
  );
  return {
    status: res.status,
    headers: res.headers,
    bytes: Buffer.from(await res.arrayBuffer()),
  };
}

const get = (who: Asker, id: string) =>
  call(who.internal ? t.internal : t.public, "GET", `/api/submissions/${id}`, who);
const read = async (cookie: string, id: string) => (await get({ cookie }, id)).json as Sub;

async function draft(cookie: string, typeKey = "blind_work"): Promise<Sub> {
  const res = await call(t.public, "POST", `/api/conferences/${K}/submissions`, {
    cookie,
    body: { typeKey, language: "en", participationMode: "in_person" },
  });
  expect(res.status, JSON.stringify(res.json)).toBe(201);
  return res.json;
}
async function filled(cookie: string, s: Sub): Promise<Sub> {
  const res = await call(t.public, "PATCH", `/api/submissions/${s.id}`, {
    cookie,
    body: { version: s.version, title: "A work with pictures", abstract: "A work, described." },
  });
  expect(res.status, JSON.stringify(res.json)).toBe(200);
  return res.json;
}
async function submit(cookie: string, s: Sub): Promise<Sub> {
  const res = await call(t.public, "POST", `/api/submissions/${s.id}/submit`, {
    cookie,
    body: { version: s.version, acceptedAgreements: AGREEMENTS },
  });
  expect(res.status, JSON.stringify(res.json)).toBe(200);
  return res.json.submission;
}
/** Add a picture as the owner, and say it went through. */
async function add(
  s: Sub,
  field: string,
  bytes: Uint8Array,
  description = "A made-up picture",
  cookie = cookies.owner,
): Promise<Sub> {
  const res = await upload({ cookie }, s, field, bytes, { description });
  expect(res.status, JSON.stringify(res.json)).toBe(201);
  return res.json;
}
const remove = (who: Asker, s: { id: string; version: number }, fileId: string) =>
  call(t.public, "DELETE", `/api/submissions/${s.id}/files/${fileId}`, {
    ...who,
    body: { version: s.version },
  });

const png = (colour = "#224466", size = { width: 12, height: 8 }) =>
  plainPicture("png", size, colour);
const jpeg = (colour = "#884422", size = { width: 12, height: 8 }) =>
  plainPicture("jpeg", size, colour);
const webp = (colour = "#448822", size = { width: 12, height: 8 }) =>
  plainPicture("webp", size, colour);

const rowsOf = (submissionId: string) =>
  t.db.select().from(submissionFiles).where(eq(submissionFiles.submissionId, submissionId));
const onDisk = () => readdirSync(dir).sort();
const setPhase = (phase: string) =>
  t.db.update(conferences).set({ phase }).where(eq(conferences.id, conferenceId));
const auditOf = (submissionId: string, action: string) =>
  t.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.targetId, submissionId), like(auditLog.action, action)));
/** Limits that never bind: each test that is about a limit puts its own in place. */
function openLimits() {
  t.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
  t.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
  t.deps.limits.uploadsPerPerson = new RateLimiter(100_000, 60_000);
  t.deps.limits.uploadsPerProposal = new RateLimiter(100_000, 60_000);
  t.deps.limits.uploadBytesPerPerson = new Budget(1e12, 60_000);
  t.deps.limits.uploadBytesPerProposal = new Budget(1e12, 60_000);
  t.deps.limits.storedBytesPerPerson = new Budget(1e12, 60_000);
  t.deps.uploads = new UploadDesk(2, 100, 100);
}

/**
 * A submitted proposal with a diagram and two pictures, a confirmed co-author and someone
 * still invited, assigned to the reviewer: what the tests of reading are about.
 */
async function reviewed(
  typeKey: string,
): Promise<{ s: Sub; images: FileView[]; diagram: FileView }> {
  let s = await filled(cookies.owner, await draft(cookies.owner, typeKey));
  for (const who of ["co", "invitee"] as const) {
    const res = await call(t.public, "POST", `/api/submissions/${s.id}/contributors`, {
      cookie: cookies.owner,
      body: { version: s.version, email: address(who), role: "coauthor", lang: "en", name: who },
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    s = res.json;
  }
  const confirmed = await call(t.public, "POST", `/api/me/invitations/${s.id}/answer`, {
    cookie: cookies.co,
    body: { answer: "confirm", acceptedAgreements: AGREEMENTS },
  });
  expect(confirmed.status, JSON.stringify(confirmed.json)).toBe(200);
  s = await read(cookies.owner, s.id);
  s = await add(s, "diagram", await png(), `DIAGRAM-SAYS-${typeKey}`);
  s = await add(s, "images", await jpeg(), `IMAGE-ONE-SAYS-${typeKey}`);
  s = await add(s, "images", await webp(), `IMAGE-TWO-SAYS-${typeKey}`);
  s = await submit(cookies.owner, s);
  await t.db
    .insert(assignments)
    .values({ conferenceId, reviewerId: ids.reviewer, submissionId: s.id });
  const files = s.files ?? [];
  const diagram = files.find((f) => f.fieldKey === "diagram");
  if (!diagram) throw new Error("no diagram");
  return { s, images: files.filter((f) => f.fieldKey === "images"), diagram };
}

/** A real MCP client whose HTTP requests go straight into the in-process app. */
async function connect(app: Hono<AppEnv>, token: string): Promise<Client> {
  const client = new Client({ name: "test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("http://local/api/mcp"), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: async (input, init) => app.request(String(input), init as RequestInit),
  });
  await client.connect(transport);
  return client;
}

beforeAll(async () => {
  t = await makeTestApp();
  dir = mkdtempSync(join(tmpdir(), "elochair-files-test-"));
  store = openFileStore(dir, { minFreeMegabytes: 0 }).store;
  t.deps.files = store;
  openLimits();
  t.setNow(NOW);
  conferenceId = (await saveConference(t.db, theCall(K), "cfp_open")).id;
  for (const who of WHO) {
    cookies[who] = await signIn(t, address(who));
    ids[who] = await personId(t, address(who));
    const saved = await call(t.public, "PUT", "/api/me/profile", {
      cookie: cookies[who],
      body: {
        displayName: `Person ${who}`,
        affiliation: null,
        country: null,
        languages: ["en"],
        pronouns: null,
        orcid: null,
        bios: {},
      },
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  }
  await grantRole(t.db, { conferenceId, personId: ids.chair, role: "chair" });
  await grantRole(t.db, {
    conferenceId,
    personId: ids.reviewer,
    role: "reviewer",
    scope: ["scientific", "artistic"],
  });
}, 120_000);

afterAll(async () => {
  await t.close();
});

describe("a picture on arrival", () => {
  it("a JPEG, a PNG and a WebP are taken, each as the kind it is found to be, with its size in pixels and a name of the app's own", async () => {
    let s = await draft(cookies.owner);
    const before = onDisk();
    s = await add(s, "images", await jpeg("#aa0000", { width: 20, height: 10 }), "A red picture");
    s = await add(s, "images", await webp("#00aa00", { width: 9, height: 18 }), "A green picture");
    s = await add(s, "diagram", await png("#0000aa", { width: 30, height: 30 }), "A blue plan");
    // In the order they were added, each with what it was said to show.
    expect(s.files?.map((f) => [f.fieldKey, f.kind, f.width, f.height, f.description])).toEqual([
      ["images", "jpeg", 20, 10, "A red picture"],
      ["images", "webp", 9, 18, "A green picture"],
      ["diagram", "png", 30, 30, "A blue plan"],
    ]);
    const rows = await rowsOf(s.id);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      // Thirty-two random hexadecimal digits and the ending of the kind that was found.
      expect(isStoredName(row.storageName)).toBe(true);
      expect(row.storageName.endsWith(row.kind === "jpeg" ? ".jpg" : `.${row.kind}`)).toBe(true);
      expect(row.addedByPersonId).toBe(ids.owner);
      expect(row.addedAt.toISOString()).toBe(NOW.toISOString());
      // The file is on the disk, complete, and is what the row says it is.
      const stored = readFileSync(join(dir, row.storageName));
      expect(stored.byteLength).toBe(row.bytes);
      expect(sniffKind(stored)).toBe(row.kind);
      const meta = await sharp(stored).metadata();
      expect([meta.format, meta.width, meta.height]).toEqual([row.kind, row.width, row.height]);
      // Readable by the backup service, which is another user; written by nobody else.
      expect(statSync(join(dir, row.storageName)).mode & 0o777).toBe(0o644);
    }
    // Three pictures more in the directory, each with its small copy, and nothing else: no
    // temporary file is left.
    expect(
      onDisk()
        .filter((n) => !before.includes(n))
        .sort(),
    ).toEqual(rows.flatMap((r) => [r.storageName, smallNameOf(r.storageName)]).sort());
    // The names are told to nobody: not in the proposal, not in the audit log.
    const names = rows.map((r) => r.storageName.slice(0, 32));
    expect(findLeaks(s, names)).toEqual([]);
    expect(findLeaks(await auditOf(s.id, "file.%"), names)).toEqual([]);
  });

  it("what a file is, is found by reading it: what the upload says it is decides nothing, and neither does any name sent with it", async () => {
    const s = await draft(cookies.owner);
    // Text under a picture's name and type: refused, in the words for what is no picture.
    const text = Buffer.from("This is no picture at all, whatever it is called.\n".repeat(20));
    const lying = await upload({ cookie: cookies.owner }, s, "images", text, {
      headers: {
        "content-disposition": 'attachment; filename="holiday.jpg"',
        "x-file-name": "holiday.jpg",
        "x-content-type": "image/jpeg",
      },
    });
    expect([lying.status, lying.json.error]).toEqual([422, "not_an_image"]);
    // The request's own type is never a picture's: a true PNG sent as one is not read at all.
    for (const contentType of ["image/png", "image/jpeg", "multipart/form-data", "text/plain"]) {
      const res = await upload({ cookie: cookies.owner }, s, "images", await png(), {
        contentType,
      });
      expect([contentType, res.status, res.json.error]).toEqual([
        contentType,
        415,
        "octet_stream_required",
      ]);
    }
    const none = await upload({ cookie: cookies.owner }, s, "images", await png(), {
      contentType: null,
    });
    expect([none.status, none.json.error]).toEqual([415, "octet_stream_required"]);
    // And a PNG is a PNG whatever it was sent with: taken, and stored as what it is.
    const honest = await upload({ cookie: cookies.owner }, s, "images", await png(), {
      headers: { "x-file-name": "really-a.webp", "x-content-type": "image/webp" },
    });
    expect(honest.status, JSON.stringify(honest.json)).toBe(201);
    expect(honest.json.files.map((f: FileView) => f.kind)).toEqual(["png"]);
    expect(await rowsOf(s.id)).toHaveLength(1);
  });

  it("a name with path separators and control characters goes nowhere: no part of any name a person sends is a path, a row or a header", async () => {
    const s = await draft(cookies.owner);
    const outside = readdirSync(join(dir, ".."));
    const hostile = "../../../../tmp/evil\u0001\u007f/..\\..\\passwd.png";
    // In the address, a name is refused with every other thing the address does not take.
    const named = await upload({ cookie: cookies.owner }, s, "images", await png(), {
      query: `version=${s.version}&name=${encodeURIComponent(hostile)}`,
    });
    expect(named.status).toBe(400);
    const asPath = await upload({ cookie: cookies.owner }, s, "images", await png(), {
      query: `version=${s.version}&filename=${encodeURIComponent("../../x.png")}`,
    });
    expect(asPath.status).toBe(400);
    // In headers, where a browser or a script might put one, it is not read.
    const res = await upload({ cookie: cookies.owner }, s, "images", await png(), {
      description: "A plan",
      headers: {
        "content-disposition": `attachment; filename="${hostile}"`,
        "x-file-name": hostile,
        "x-filename": "..%2F..%2F..%2Fetc%2Fpasswd",
      },
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const [row] = await rowsOf(s.id);
    expect(isStoredName(row?.storageName ?? "")).toBe(true);
    // Nothing was written beside the directory, and nothing in it but that one file's name.
    expect(readdirSync(join(dir, ".."))).toEqual(outside);
    expect(
      onDisk().every((name) => /^[0-9a-f]{32}(\.(jpg|png|webp)|-small\.webp)$/.test(name)),
    ).toBe(true);
    for (const trace of ["evil", "passwd", "..", "tmp/"]) {
      expect(JSON.stringify(row)).not.toContain(trace);
      expect(JSON.stringify(res.json.files)).not.toContain(trace);
      expect(JSON.stringify(await auditOf(s.id, "file.%"))).not.toContain(trace);
    }
    // Handed out again, it is offered under a name the app makes from the row's own id.
    const file = res.json.files[0] as FileView;
    const sent = await fetchFile({ cookie: cookies.owner }, s.id, file.id);
    expect(sent.headers.get("content-disposition")).toBe(
      `attachment; filename="picture-${file.id.slice(0, 8)}.png"`,
    );
    // The field in the address is a key of the format and nothing else.
    for (const field of ["..%2F..%2Fetc", "images%2F..", "Images", "images%00"]) {
      const odd = await upload({ cookie: cookies.owner }, res.json, field, await png());
      expect([field, odd.status]).toEqual([field, 404]);
    }
  });

  it("what a camera hides in a picture is gone from what is stored: the maker, the place, the thumbnail, XMP, IPTC and the comment; and the picture is upright", async () => {
    const hidden = await jpegWithHiddenDetails({ width: 8, height: 4 }, 6);
    // What goes in really holds all of it, as the image library itself reads it.
    const said = await sharp(hidden).metadata();
    expect([said.width, said.height, said.orientation]).toEqual([8, 4, 6]);
    expect(said.exif && said.xmp && said.iptc).toBeTruthy();
    for (const marker of [HIDDEN.maker, HIDDEN.xmp, HIDDEN.iptc, HIDDEN.comment]) {
      expect(hidden.includes(marker)).toBe(true);
    }
    expect(jpegStarts(hidden)).toBe(2);

    const s = await add(await draft(cookies.owner), "images", hidden, "A picture from a phone");
    const [row] = await rowsOf(s.id);
    const stored = readFileSync(join(dir, row?.storageName ?? ""));
    for (const marker of [HIDDEN.maker, HIDDEN.xmp, HIDDEN.iptc, HIDDEN.comment]) {
      expect(stored.includes(marker), marker).toBe(false);
    }
    // No EXIF, XMP or IPTC block at all, no colour profile, and no second picture inside it.
    for (const block of ["Exif\0\0", "http://ns.adobe.com/xap", "Photoshop 3.0", "ICC_PROFILE"]) {
      expect(stored.includes(block), block).toBe(false);
    }
    expect(jpegStarts(stored)).toBe(1);
    const kept = await sharp(stored).metadata();
    expect([kept.exif, kept.xmp, kept.iptc, kept.icc, kept.orientation]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    // Turned as the orientation said before that was dropped: 8 by 4 on its side is 4 by 8.
    expect([kept.width, kept.height, row?.width, row?.height]).toEqual([4, 8, 4, 8]);
    // What is sent to a reader is that stored picture, byte for byte.
    const file = s.files?.[0] as FileView;
    const sent = await fetchFile({ cookie: cookies.owner }, s.id, file.id);
    expect(sent.bytes.equals(stored)).toBe(true);
  });

  it("text hidden in a PNG, and whatever follows the end of a picture, are not in what is stored", async () => {
    let s = await draft(cookies.owner);
    // An editor's note inside the PNG, and a page of script after its end: a polyglot.
    const noted = Buffer.concat([await pngWithText("HIDDEN-PNG-NOTE"), scriptTail("PNGTAIL")]);
    expect(noted.includes("HIDDEN-PNG-NOTE") && noted.includes("<script>")).toBe(true);
    s = await add(s, "images", noted, "A PNG with a note in it");
    const tailed = Buffer.concat([await jpeg(), scriptTail("JPEGTAIL")]);
    s = await add(s, "images", tailed, "A JPEG with a page after it");
    const tailedWebp = Buffer.concat([await webp(), scriptTail("WEBPTAIL")]);
    s = await add(s, "images", tailedWebp, "A WebP with a page after it");
    for (const row of await rowsOf(s.id)) {
      const stored = readFileSync(join(dir, row.storageName));
      for (const trace of ["HIDDEN-PNG-NOTE", "TAIL", "<script", "<html", "onerror", "tEXt"]) {
        expect(stored.includes(trace), `${row.kind}: ${trace}`).toBe(false);
      }
      expect(sniffKind(stored)).toBe(row.kind);
    }
  });

  it("a file that is no JPEG, PNG or WebP is refused whatever it is: SVG, GIF, TIFF, AVIF, HEIC, PDF, a page, nothing at all", async () => {
    const s = await draft(cookies.owner);
    const before = onDisk();
    const heic = Buffer.concat([
      Buffer.from([0, 0, 0, 0x18]),
      Buffer.from("ftypheic\0\0\0\0mif1heic", "latin1"),
      Buffer.alloc(64),
    ]);
    const refused: [string, Uint8Array][] = [
      ["an SVG with a script", scriptedSvg("SVGRUNS")],
      ["a GIF", await otherKind("gif")],
      ["a GIF that is also a script", Buffer.from("GIF89a/*\u0001\u0001*/=1;alert('GIFJS');")],
      ["a TIFF", await otherKind("tiff")],
      ["an AVIF", await otherKind("avif")],
      ["an HEIC by its first bytes", heic],
      ["a PDF", Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n")],
      ["a page", Buffer.from("<!doctype html><script>alert(1)</script>")],
      ["a BMP", Buffer.concat([Buffer.from("BM"), Buffer.alloc(60)])],
      ["one byte", Buffer.from([0xff])],
      ["a JPEG's first three bytes and nothing else", Buffer.from([0xff, 0xd8, 0xff])],
      ["a PNG's first eight bytes and nothing else", (await png()).subarray(0, 8)],
      ["a WebP header around nothing", Buffer.from("RIFF\u0010\0\0\0WEBPVP8 ", "latin1")],
    ];
    for (const [what, bytes] of refused) {
      const res = await upload({ cookie: cookies.owner }, s, "images", bytes);
      expect([what, res.status, res.json.error]).toEqual([what, 422, "not_an_image"]);
    }
    const empty = await upload({ cookie: cookies.owner }, s, "images", new Uint8Array(0));
    expect([empty.status, empty.json.error]).toEqual([400, "empty_file"]);
    // Nothing of any of them is kept: no row, no file, and the proposal is as it was.
    expect(await rowsOf(s.id)).toEqual([]);
    expect(onDisk()).toEqual(before);
    expect((await read(cookies.owner, s.id)).version).toBe(s.version);
  });

  it("a picture that is cut short is refused, wherever it is cut", async () => {
    const s = await draft(cookies.owner);
    const before = onDisk();
    const noise = Buffer.alloc(300 * 200 * 3);
    for (let i = 0; i < noise.length; i++) noise[i] = (i * 7919) % 251;
    const raw = { raw: { width: 300, height: 200, channels: 3 as const } };
    const whole = {
      jpeg: await sharp(noise, raw).jpeg().toBuffer(),
      png: await sharp(noise, raw).png().toBuffer(),
      webp: await sharp(noise, raw).webp().toBuffer(),
    };
    for (const [kind, bytes] of Object.entries(whole)) {
      for (const part of [0.1, 0.5, 0.9]) {
        const cut = bytes.subarray(0, Math.floor(bytes.length * part));
        const res = await upload({ cookie: cookies.owner }, s, "images", cut);
        expect([kind, part, res.status, res.json.error]).toEqual([kind, part, 422, "not_an_image"]);
      }
    }
    expect(await rowsOf(s.id)).toEqual([]);
    expect(onDisk()).toEqual(before);
  });

  it("a small file that claims an enormous size is refused before a pixel of it is decoded; a large picture that is within the limit is made smaller", async () => {
    let s = await draft(cookies.owner);
    // Seventy bytes that say 30,000 by 30,000 pixels.
    const claim = pngClaiming(30_000, 30_000);
    expect(claim.byteLength).toBeLessThan(200);
    const started = Date.now();
    const bomb = await upload({ cookie: cookies.owner }, s, "images", claim);
    expect([bomb.status, bomb.json.error]).toEqual([422, "too_many_pixels"]);
    expect(bomb.json.maxPixels).toBe(FILES.maxPixels);
    expect(Date.now() - started).toBeLessThan(2000);
    // One pixel over the limit, by its header alone.
    const over = await upload(
      { cookie: cookies.owner },
      s,
      "images",
      pngClaiming(FILES.maxPixels / 1000 + 1, 1000),
    );
    expect([over.status, over.json.error]).toEqual([422, "too_many_pixels"]);
    // A true picture of 48 million pixels, of one colour, which is a small file.
    const flat = (width: number, height: number) =>
      sharp({ create: { width, height, channels: 3, background: "#335577" } })
        .png({ compressionLevel: 9 })
        .toBuffer();
    const large = await flat(8000, 6000);
    expect(large.byteLength).toBeLessThan(MEGABYTE);
    const tooMany = await upload({ cookie: cookies.owner }, s, "images", large);
    expect([tooMany.status, tooMany.json.error]).toEqual([422, "too_many_pixels"]);
    expect(await rowsOf(s.id)).toEqual([]);
    // Twenty-four million pixels are within it: taken, and stored no larger than the app keeps.
    s = await add(s, "images", await flat(6000, 4000), "A large flat picture");
    const [file] = s.files ?? [];
    expect([file?.width, file?.height]).toEqual([
      FILES.maxEdge,
      Math.round((FILES.maxEdge * 2) / 3),
    ]);
    // A small picture is not made larger.
    s = await add(s, "images", await png("#123456", { width: 3, height: 5 }), "A tiny picture");
    expect([s.files?.[1]?.width, s.files?.[1]?.height]).toEqual([3, 5]);
  }, 60_000);

  it("a PNG that is cut short, even by its last byte, is refused; what follows a complete one is neither read nor kept", async () => {
    const whole = await png("#123456", { width: 80, height: 80 });
    expect(isWholePng(whole)).toBe(true);
    const s = await draft(cookies.owner);
    const refused = async (what: string, bytes: Uint8Array) => {
      expect([what, isWholePng(bytes)]).toEqual([what, false]);
      await expect(cleanImage(bytes, ["png"]), what).rejects.toEqual(
        new ImageRefused("not_an_image"),
      );
      const res = await upload({ cookie: cookies.owner }, s, "images", bytes);
      expect([what, res.status, res.json.error]).toEqual([what, 422, "not_an_image"]);
    };
    // The library itself takes each of these without a word: that is why it is looked for.
    for (const cut of [1, 2, 10]) {
      const short = whole.subarray(0, whole.length - cut);
      expect((await sharp(short, { failOn: "error" }).png().toBuffer()).byteLength).toBeGreaterThan(
        0,
      );
      await refused(`${cut} bytes short`, short);
    }
    // The whole last chunk gone, and a cut inside the picture's data.
    await refused("without its last chunk", whole.subarray(0, whole.length - 12));
    const data = whole.indexOf("IDAT");
    expect(data).toBeGreaterThan(0);
    await refused("cut inside its data", whole.subarray(0, data + 10));
    // A chunk that says it is longer than what is left of the file: by one byte, and by all
    // a length can say. The walk stops there.
    const longer = Buffer.from(whole);
    longer.writeUInt32BE(longer.readUInt32BE(data - 4) + 13, data - 4);
    await refused("a chunk one chunk too long", longer);
    const endless = Buffer.from(whole);
    endless.writeUInt32BE(0xffffffff, data - 4);
    await refused("a chunk of four gigabytes", endless);
    // A last chunk that holds something, and one whose checksum is not a last chunk's.
    const end = whole.length - 12;
    const filled = Buffer.concat([whole.subarray(0, end), pngChunk("IEND", Buffer.from("more"))]);
    await refused("a last chunk with data in it", filled);
    const unsummed = Buffer.from(whole);
    unsummed.writeUInt8(unsummed.readUInt8(unsummed.length - 1) ^ 0xff, unsummed.length - 1);
    await refused("a last chunk with another checksum", unsummed);
    await refused("its first eight bytes and no chunk", whole.subarray(0, 8));
    expect(await rowsOf(s.id)).toEqual([]);
    // Whatever follows a complete last chunk is not the picture's, and is not looked at:
    // the picture is taken, and nothing of what followed is in what is stored.
    const tailed = Buffer.concat([whole, scriptTail("AFTERTHEEND")]);
    expect(isWholePng(tailed)).toBe(true);
    const kept = await cleanImage(tailed, ["png"]);
    expect([kept.width, kept.height]).toEqual([80, 80]);
    expect(kept.data.includes("AFTERTHEEND") || kept.small.includes("AFTERTHEEND")).toBe(false);
    expect(isWholePng(kept.data)).toBe(true);
  });

  it("an animated picture is refused, in its own words", async () => {
    const s = await draft(cookies.owner);
    for (const [what, bytes] of [
      ["an animated WebP", await animatedWebp()],
      ["an animated PNG", await animatedPng()],
    ] as const) {
      const res = await upload({ cookie: cookies.owner }, s, "images", bytes);
      expect([what, res.status, res.json.error]).toEqual([what, 422, "animated"]);
    }
    expect(isAnimatedPng(await animatedPng())).toBe(true);
    expect(isAnimatedPng(await png())).toBe(false);
    expect(await rowsOf(s.id)).toEqual([]);
  });

  it("a field takes the kinds it names and no other", async () => {
    let s = await draft(cookies.owner);
    // The diagram takes a PNG or a JPEG.
    const res = await upload({ cookie: cookies.owner }, s, "diagram", await webp());
    expect([res.status, res.json.error, res.json.accept]).toEqual([
      422,
      "kind_not_accepted",
      ["png", "jpeg"],
    ]);
    s = await add(s, "diagram", await jpeg(), "A plan");
    expect(s.files?.map((f) => f.kind)).toEqual(["jpeg"]);
  });

  it("the library reads the three kinds and nothing else, also when it is asked directly", async () => {
    // Behind the first bytes: every other loader the library has is switched off for the
    // whole process, so a file that got past the first check would still not be read.
    for (const kind of ["gif", "tiff", "avif"] as const) {
      await expect(sharp(await otherKind(kind)).metadata()).rejects.toThrow(/unsupported/i);
    }
    await expect(sharp(scriptedSvg("X")).metadata()).rejects.toThrow(/unsupported/i);
    await expect(cleanImage(scriptedSvg("X"), ["jpeg", "png", "webp"])).rejects.toEqual(
      new ImageRefused("not_an_image"),
    );
    // And a file whose first bytes say one kind and whose content is another is refused.
    const mixed = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), await png()]);
    await expect(cleanImage(mixed, ["jpeg", "png", "webp"])).rejects.toBeInstanceOf(ImageRefused);
  });

  it("which loaders are open is found by trying them, in this very process: a GIF, a TIFF, an SVG, an AVIF, an HEIC and a PDF are read by none, with or without the first bytes of a JPEG, a PNG or a WebP in front", async () => {
    const heic = Buffer.concat([
      Buffer.from([0, 0, 0, 0x18]),
      Buffer.from("ftypheic\0\0\0\0mif1heic", "latin1"),
      Buffer.alloc(64),
    ]);
    const foreign: [string, Buffer][] = [
      ["a GIF", await otherKind("gif")],
      ["a TIFF", await otherKind("tiff")],
      ["an SVG", Buffer.from(scriptedSvg("LOADED"))],
      ["an AVIF", await otherKind("avif")],
      ["an HEIC", heic],
      ["a PDF", Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n")],
    ];
    const riff = (rest: Buffer) => {
      const size = Buffer.alloc(4);
      size.writeUInt32LE(rest.length + 4);
      return Buffer.concat([Buffer.from("RIFF"), size, Buffer.from("WEBP"), rest]);
    };
    const fronts: [string, (rest: Buffer) => Buffer][] = [
      ["as it is", (rest) => rest],
      ["a JPEG's", (rest) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), rest])],
      [
        "a PNG's",
        (rest) =>
          Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), rest]),
      ],
      ["a WebP's", riff],
    ];
    for (const [what, bytes] of foreign) {
      for (const [front, glue] of fronts) {
        const file = glue(bytes);
        // The library itself, asked directly, with every safeguard of the app's left out.
        await expect(sharp(file).toBuffer(), `${what}, ${front}`).rejects.toThrow();
        await expect(sharp(file).metadata(), `${what}, ${front}`).rejects.toThrow();
        // And the app, which never keeps any of it.
        await expect(
          cleanImage(file, ["jpeg", "png", "webp"]),
          `${what}, ${front}`,
        ).rejects.toEqual(new ImageRefused("not_an_image"));
      }
    }
    // The three it does read, it reads: the check above is no check of a library that reads nothing.
    for (const picture of [await jpeg(), await png(), await webp()]) {
      expect((await sharp(picture).metadata()).width).toBe(12);
    }
  });

  it("neither the stored picture nor its small copy holds EXIF, XMP, IPTC, a colour profile, a comment or a text chunk, whichever of the three kinds it is", async () => {
    const MARK = "HIDDEN-COPYRIGHT-MARK";
    const base = sharp({ create: { width: 900, height: 600, channels: 3, background: "#336699" } })
      .withMetadata({ exif: { IFD0: { Copyright: MARK, Artist: MARK } }, icc: "p3" })
      .withXmp(
        `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:rights>${MARK}</dc:rights></rdf:Description></rdf:RDF></x:xmpmeta>`,
      );
    const inputs: [string, Buffer][] = [
      ["jpeg", await jpegWithHiddenDetails({ width: 900, height: 600 }, 1)],
      ["jpeg", await base.clone().jpeg().toBuffer()],
      ["png", await base.clone().png().toBuffer()],
      ["png", await pngWithText(MARK)],
      ["webp", await base.clone().webp().toBuffer()],
    ];
    // Names of the blocks and chunks that carry such things, in each kind of file.
    const blocks = [
      "Exif\0\0",
      "http://ns.adobe.com/xap",
      "Photoshop 3.0",
      "ICC_PROFILE",
      "eXIf",
      "iCCP",
      "tEXt",
      "iTXt",
      "zTXt",
      "sRGB",
      "gAMA",
      "cHRM",
      "tIME",
      "EXIF",
      "ICCP",
      "XMP ",
    ];
    const marks = [MARK, HIDDEN.maker, HIDDEN.xmp, HIDDEN.iptc, HIDDEN.comment];
    let s = await draft(cookies.owner);
    const hadSomething: string[] = [];
    for (const [kind, input] of inputs) {
      const before = await sharp(input).metadata();
      if (before.exif || before.icc || before.xmp || before.iptc) hadSomething.push(kind);
      expect(
        marks.some((mark) => input.includes(mark)),
        kind,
      ).toBe(true);
      s = await add(
        await read(cookies.owner, s.id),
        "images",
        input,
        `A ${kind} with things in it`,
      );
      const file = s.files?.at(-1) as FileView;
      const [row] = (await rowsOf(s.id)).filter((r) => r.id === file.id);
      const stored = readFileSync(join(dir, row?.storageName ?? ""));
      const small = readFileSync(join(dir, smallNameOf(row?.storageName ?? "")));
      expect([sniffKind(stored), sniffKind(small)]).toEqual([kind, "webp"]);
      for (const [which, bytes] of [
        ["stored", stored],
        ["small", small],
      ] as const) {
        const meta = await sharp(bytes).metadata();
        expect(
          [meta.exif, meta.xmp, meta.iptc, meta.icc, meta.comments],
          `${kind}, ${which}`,
        ).toEqual([undefined, undefined, undefined, undefined, undefined]);
        for (const trace of [...marks, ...blocks]) {
          expect([kind, which, trace, bytes.includes(trace)]).toEqual([kind, which, trace, false]);
        }
      }
      s = (await remove({ cookie: cookies.owner }, s, file.id)).json;
    }
    // The inputs really carried what is looked for: each kind had metadata the library reads.
    expect(new Set(hadSomething)).toEqual(new Set(["jpeg", "png", "webp"]));
  });

  it('a picture that reads and is not written again in time is told so, and is not called "no picture"; a failure of the machine is the site\'s own, and both are on record without a word of the picture', async () => {
    // What the library says in each case. The first is what it said when the time was made
    // to run out by hand (a forty-million-pixel PNG, one second, a busy processor).
    const timeout = new Error(
      'timeout: 6% complete\nVipsImage: killed for image "temp-38"\nvips2png: unable to write to target target',
    );
    expect(whyNotWritten(timeout)).toBe("too_slow");
    expect(whyNotWritten(new Error("Input image exceeds pixel limit"))).toBe("too_many_pixels");
    expect(whyNotWritten(new Error("vips_tracked: out of memory -- size == 480MB"))).toBe("failed");
    expect(whyNotWritten(new Error("VipsJpeg: premature end of JPEG image"))).toBe("not_an_image");
    // And what a file that is cut short really makes it say is still the file's own fault.
    const cut = (await png("#123456", { width: 300, height: 200 })).subarray(0, 200);
    await expect(cleanImage(cut, ["png"])).rejects.toEqual(new ImageRefused("not_an_image"));

    // Through the route: its own refusal for the one, the site's fault for the other.
    const s = await draft(cookies.owner);
    const work = t.deps.uploads.work.bind(t.deps.uploads);
    const lines: string[] = [];
    const error = console.error;
    console.error = (...said: unknown[]) => void lines.push(said.map(String).join(" "));
    try {
      t.deps.uploads.work = async () => {
        throw new ImageRefused("too_slow");
      };
      const slow = await upload({ cookie: cookies.owner }, s, "images", await png());
      expect([slow.status, slow.json.error]).toEqual([422, "too_slow"]);
      t.deps.uploads.work = async () => {
        throw new ImageFailed(
          "files: no memory to write a PNG of 12 × 8 pixels again: out of memory",
        );
      };
      const failed = await upload({ cookie: cookies.owner }, s, "images", await png());
      expect([failed.status, failed.json]).toEqual([500, { error: "internal" }]);
    } finally {
      t.deps.uploads.work = work;
      console.error = error;
    }
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("files: no memory to write a PNG of 12 × 8 pixels again");
    expect(await rowsOf(s.id)).toEqual([]);
    expect(t.deps.uploads.busy).toBe(0);
  });
});

describe("how much of an upload is read", () => {
  /** A body that never ends, in pieces of 64 KB, which counts what was taken from it. */
  function endless() {
    const state = { pulled: 0, cancelled: false };
    const piece = new Uint8Array(64 * 1024).fill(0x41);
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          state.pulled += piece.byteLength;
          controller.enqueue(piece);
        },
        cancel() {
          state.cancelled = true;
        },
      },
      { highWaterMark: 0 },
    );
    return { stream, state };
  }

  it("a body that never ends is read up to the field's limit and no further", async () => {
    const s = await draft(cookies.owner);
    // The diagram takes one megabyte.
    const { stream, state } = endless();
    const res = await upload({ cookie: cookies.owner }, s, "diagram", stream);
    expect([res.status, res.json.error, res.json.maxMegabytes]).toEqual([413, "too_large", 1]);
    expect(state.cancelled).toBe(true);
    // The megabyte, and the piece that went over it: never the megabytes that followed.
    expect(state.pulled).toBeGreaterThan(MEGABYTE);
    expect(state.pulled).toBeLessThanOrEqual(MEGABYTE + 3 * 64 * 1024);
    expect(await rowsOf(s.id)).toEqual([]);
  });

  it("a length that is stated is not believed: over the limit it is refused unread, and under it the bytes are counted all the same", async () => {
    const s = await draft(cookies.owner);
    // It says twenty megabytes: refused before any of it is taken.
    const honest = endless();
    const big = await upload({ cookie: cookies.owner }, s, "diagram", honest.stream, {
      headers: { "content-length": String(20 * MEGABYTE) },
    });
    expect([big.status, big.json.error]).toEqual([413, "too_large"]);
    expect(honest.state.pulled).toBe(0);
    // It says a hundred bytes, and goes on for ever: counted, and stopped at the limit.
    const lying = endless();
    const res = await upload({ cookie: cookies.owner }, s, "diagram", lying.stream, {
      headers: { "content-length": "100" },
    });
    expect([res.status, res.json.error]).toEqual([413, "too_large"]);
    expect(lying.state.pulled).toBeLessThanOrEqual(MEGABYTE + 3 * 64 * 1024);
    // "images" takes the app's own ceiling, and no more than that.
    const most = endless();
    const atCeiling = await upload({ cookie: cookies.owner }, s, "images", most.stream);
    expect([atCeiling.status, atCeiling.json.maxMegabytes]).toEqual([413, FILES.maxMegabytes]);
    expect(most.state.pulled).toBeLessThanOrEqual(FILES.maxMegabytes * MEGABYTE + 3 * 64 * 1024);
  });

  it("nothing of a body is read for someone who may not add a file, or for a proposal that has moved on", async () => {
    const s = await draft(cookies.owner);
    const refusals: [string, Asker, UploadOpts, number][] = [
      ["nobody signed in", {}, {}, 401],
      ["a stranger", { cookie: cookies.stranger }, {}, 404],
      ["another site", { cookie: cookies.owner }, { origin: "https://elsewhere.example" }, 403],
      ["a picture's type", { cookie: cookies.owner }, { contentType: "image/png" }, 415],
      ["no description", { cookie: cookies.owner }, { description: null }, 400],
      ["an older version", { cookie: cookies.owner }, { version: s.version + 5 }, 409],
    ];
    for (const [what, who, opts, status] of refusals) {
      const { stream, state } = endless();
      const res = await upload(who, s, "images", stream, opts);
      expect([what, res.status, state.pulled]).toEqual([what, status, 0]);
    }
    // A field that is no files field, and one the format does not have.
    for (const field of ["notes", "nothing_here"]) {
      const { stream, state } = endless();
      const res = await upload({ cookie: cookies.owner }, s, field, stream);
      expect([field, res.status, state.pulled]).toEqual([field, 404, 0]);
    }
  });

  it("a body that stops arriving is given up on", async () => {
    const stalled = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
      },
    });
    const request = new Request("http://local/", {
      method: "POST",
      body: stalled,
      duplex: "half",
    } as RequestInit);
    await expect(readUpload(request, MEGABYTE, 50)).rejects.toMatchObject({
      status: 408,
      code: "upload_timeout",
    });
  });

  /** A body that sends `bytes` every `everyMs`, `times` times, and then ends or goes quiet. */
  const paced = (bytes: number, everyMs: number, times: number, then: "ends" | "stalls") => {
    let sent = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const more = () => {
          if (sent >= times) {
            if (then === "ends") controller.close();
            return;
          }
          sent += 1;
          controller.enqueue(new Uint8Array(bytes));
          timer = setTimeout(more, everyMs);
        };
        more();
      },
      cancel() {
        clearTimeout(timer);
      },
    });
    return new Request("http://local/", { method: "POST", body, duplex: "half" } as RequestInit);
  };

  it("a body has to keep arriving: one that trickles is given up on at the end of the first stretch it does not fill, long before the whole time is up", async () => {
    // A thousand bytes at least in every 100 milliseconds; the whole may take ten seconds.
    const pace = { everyMs: 100, bytes: 1000 };
    // Ten bytes every ten milliseconds, for as long as anyone listens: a hundred in a stretch.
    const began = Date.now();
    await expect(
      readUpload(paced(10, 10, 1e6, "stalls"), MEGABYTE, 10_000, pace),
    ).rejects.toMatchObject({ status: 408, code: "upload_timeout" });
    expect(Date.now() - began).toBeLessThan(1000);
    // A good start does not buy a slow rest: plenty at once, and then a trickle.
    const front = Date.now();
    await expect(
      readUpload(paced(50_000, 10, 1, "stalls"), MEGABYTE, 10_000, pace),
    ).rejects.toMatchObject({ status: 408, code: "upload_timeout" });
    expect(Date.now() - front).toBeLessThan(1000);
    // One that keeps the pace arrives whole, however many stretches it takes; and one that
    // is complete before its first stretch ends is never held to it.
    const steady = await readUpload(paced(600, 20, 40, "ends"), MEGABYTE, 10_000, pace);
    expect(steady.byteLength).toBe(24_000);
    expect((await readUpload(paced(3, 0, 1, "ends"), MEGABYTE, 10_000, pace)).byteLength).toBe(3);
    // The whole time still ends an upload that keeps the pace and never finishes.
    await expect(readUpload(paced(2000, 20, 1e6, "stalls"), 1e9, 300, pace)).rejects.toMatchObject({
      status: 408,
      code: "upload_timeout",
    });
  });

  it("the time a whole upload may take follows what its field takes, and is never more than two minutes", () => {
    // At the slowest pace that is let through (128 KB in 5 seconds), and one stretch more.
    expect(uploadMs(MEGABYTE)).toBe(45_000);
    expect(uploadMs(3 * MEGABYTE)).toBe(120_000);
    expect(uploadMs(10 * MEGABYTE)).toBe(120_000);
    expect((FILES.minKilobytesPerStall * 1024 * 8) / FILES.stallSeconds).toBeCloseTo(209_715.2);
  });
});

describe("what an upload says beside the file", () => {
  it("every picture has a description, which is the uploader's own words in any script", async () => {
    let s = await draft(cookies.owner);
    const said = "Plano de la sala: 3 × 4 m, con una mesa. 部屋の図。 Ünïcödé — «ok»";
    s = await add(s, "images", await png(), said);
    expect(s.files?.[0]?.description).toBe(said);
    const refusals: [string, UploadOpts][] = [
      ["none", { description: null }],
      ["empty", { description: "" }],
      ["spaces", { description: "   " }],
      ["two lines", { description: "A plan\nof a room" }],
      ["no letter or digit", { description: "???" }],
      ["too long", { description: "x".repeat(FILES.descriptionChars + 1) }],
      ["a hidden character", { description: "A plan‮ of a room" }],
      ["a control character", { description: "A plan\u0007 of a room" }],
      // Sent percent-encoded in the header, as the page sends everything: what would break a
      // line, hide in it, or turn its direction is refused, never cleaned away in silence.
      ["a carriage return", { rawDescription: "A%20plan%0Dof%20a%20room" }],
      ["a carriage return and a line feed", { rawDescription: "A%20plan%0D%0Aof%20a%20room" }],
      ["a NUL", { rawDescription: "A%20plan%00of%20a%20room" }],
      ["a tab", { rawDescription: "A%20plan%09of%20a%20room" }],
      ["an escape", { rawDescription: "A%20plan%1B%5B31m" }],
      ["a line separator", { description: "A plan\u2028of a room" }],
      ["a paragraph separator", { description: "A plan\u2029of a room" }],
      ["a left-to-right override", { description: "A plan\u202d of a room" }],
      ["an embedding", { description: "A plan\u202b of a room" }],
      ["an isolate", { description: "A plan\u2066 of a room\u2069" }],
      ["a right-to-left mark", { description: "A plan\u200f of a room" }],
      ["a zero-width space", { description: "A plan\u200bof a room" }],
      ["a zero-width joiner between letters of Latin", { description: "A pl\u200dan of a room" }],
      ["a byte-order mark", { description: "A plan\ufeff of a room" }],
      ["a soft hyphen", { description: "A plan of a ro\u00adom" }],
      ["a word joiner", { description: "A plan\u2060of a room" }],
      ["half a character", { rawDescription: "A%20plan%ED%A0%80" }],
      ["not percent-encoded", { rawDescription: "%E0%A4%A" }],
      ["bytes that are no text", { rawDescription: "%FF%FE" }],
    ];
    for (const [what, opts] of refusals) {
      const res = await upload({ cookie: cookies.owner }, s, "images", await png(), opts);
      expect([what, res.status, res.json.error]).toEqual([what, 400, "invalid"]);
    }
    expect((await rowsOf(s.id)).map((r) => r.description)).toEqual([said]);
    // Spaces at the two ends are taken off, a byte-order mark there among them: nothing
    // else is ever cleaned away, only refused.
    s = await add(await read(cookies.owner, s.id), "images", await png(), "\ufeff  A plan \u00a0");
    expect(s.files?.at(-1)?.description).toBe("A plan");
    // What is text stays text: right-to-left writing as it is written, and an emoji whose
    // parts are joined.
    const written =
      "\u05ea\u05db\u05e0\u05d9\u05ea \u05d4\u05d7\u05d3\u05e8 \u{1f468}\u200d\u{1f3a8}";
    s = await add(await read(cookies.owner, s.id), "images", await png(), written);
    expect(s.files?.at(-1)?.description).toBe(written);
  });

  it("names the proposal's version, and nothing but the two", async () => {
    const s = await draft(cookies.owner);
    for (const query of [
      "",
      "version=0",
      "version=abc",
      `version=${s.version}&fieldKey=diagram`,
      `version=${s.version}&submissionId=${s.id}`,
      `version=${s.version}&description=in-the-address`,
    ]) {
      const res = await upload({ cookie: cookies.owner }, s, "images", await png(), { query });
      expect([query, res.status]).toEqual([query, 400]);
    }
    expect(await rowsOf(s.id)).toEqual([]);
  });
});

describe("who may add a picture, and when", () => {
  it("the owner, in person: not a co-author, someone invited, a chair, a reviewer, a stranger, the public or an agent of either tier", async () => {
    const { s } = await reviewed("shown_work");
    await setPhase("reviewing");
    const tokenM = (
      await createApiToken(t.db, { personId: ids.chair, conferenceId, tier: "M", name: "m" })
    ).token;
    const tokenC = (
      await createApiToken(t.db, { personId: ids.chair, conferenceId, tier: "C", name: "c" })
    ).token;
    try {
      const current = await read(cookies.owner, s.id);
      const askers: [string, Asker, number, string][] = [
        ["the public", {}, 401, "unauthenticated"],
        ["a stranger", { cookie: cookies.stranger }, 404, "not_found"],
        ["a confirmed co-author", { cookie: cookies.co }, 403, "forbidden"],
        ["someone invited", { cookie: cookies.invitee }, 403, "forbidden"],
        ["a chair", { cookie: cookies.chair }, 403, "forbidden"],
        ["its reviewer", { cookie: cookies.reviewer }, 403, "forbidden"],
        ["an agent of tier M", { token: tokenM }, 403, "agents_read_only"],
        ["an agent of tier C", { token: tokenC, internal: true }, 403, "agents_read_only"],
      ];
      for (const [what, who, status, error] of askers) {
        const res = await upload(who, current, "images", await png());
        expect([what, res.status, res.json.error]).toEqual([what, status, error]);
        const first = current.files?.[0] as FileView;
        const gone = await remove(who, current, first.id);
        expect([what, "remove", gone.status]).toEqual([what, "remove", status]);
      }
      expect((await read(cookies.owner, s.id)).version).toBe(current.version);
    } finally {
      await setPhase("cfp_open");
    }
  });

  it("in the call's window, on the proposal's version, and only while it can still be changed", async () => {
    let s = await draft(cookies.owner);
    s = await add(s, "diagram", await png(), "A plan");
    // On an older version: told so, with the version there is.
    const stale = await upload(
      { cookie: cookies.owner },
      { ...s, version: s.version - 1 },
      "images",
      await png(),
    );
    expect([stale.status, stale.json]).toEqual([409, { error: "stale", version: s.version }]);
    const first = s.files?.[0] as FileView;
    const staleRemove = await remove(
      { cookie: cookies.owner },
      { ...s, version: s.version - 1 },
      first.id,
    );
    expect([staleRemove.status, staleRemove.json.error]).toEqual([409, "stale"]);
    // After the call has closed: the conference has moved on to its review.
    await setPhase("reviewing");
    try {
      const late = await upload({ cookie: cookies.owner }, s, "images", await png());
      expect([late.status, late.json.error]).toEqual([409, "call_closed"]);
      const lateRemove = await remove({ cookie: cookies.owner }, s, first.id);
      expect([lateRemove.status, lateRemove.json.error]).toEqual([409, "call_closed"]);
    } finally {
      await setPhase("cfp_open");
    }
    // Withdrawn: it is nobody's to change.
    s = await submit(cookies.owner, await filled(cookies.owner, s));
    const withdrawn = await call(t.public, "POST", `/api/submissions/${s.id}/withdraw`, {
      cookie: cookies.owner,
      body: { version: s.version },
    });
    expect(withdrawn.status).toBe(200);
    const after = await upload({ cookie: cookies.owner }, withdrawn.json, "images", await png());
    expect([after.status, after.json.error]).toEqual([403, "forbidden"]);
    const afterRemove = await remove({ cookie: cookies.owner }, withdrawn.json, first.id);
    expect([afterRemove.status, afterRemove.json.error]).toEqual([403, "forbidden"]);
    expect(await rowsOf(s.id)).toHaveLength(1);
  });

  it("is audited as a change to the proposal: in numbers, never the file, its description or a name", async () => {
    let s = await draft(cookies.owner);
    s = await add(
      s,
      "images",
      await jpeg("#101010", { width: 16, height: 9 }),
      "AUDIT-SAYS-NOTHING-OF-THIS",
    );
    const file = s.files?.[0] as FileView;
    const [added] = await auditOf(s.id, "file.added");
    expect(added).toMatchObject({
      actorKind: "human",
      actorPersonId: ids.owner,
      conferenceId,
      targetType: "submission",
      details: {
        fileId: file.id,
        field: "images",
        kind: "jpeg",
        bytes: file.bytes,
        width: 16,
        height: 9,
      },
    });
    expect(Object.keys(added?.details as object).sort()).toEqual(
      ["bytes", "field", "fileId", "height", "kind", "width"].sort(),
    );
    const version = s.version;
    const removed = await remove({ cookie: cookies.owner }, s, file.id);
    expect(removed.status).toBe(200);
    expect(removed.json.version).toBe(version + 1);
    const [gone] = await auditOf(s.id, "file.removed");
    expect(gone?.details).toEqual({ fileId: file.id, field: "images" });
    const all = await auditOf(s.id, "file.%");
    const [row] = await t.db.select().from(submissionFiles).where(eq(submissionFiles.id, file.id));
    expect(row).toBeUndefined();
    expect(findLeaks(all, ["AUDIT-SAYS-NOTHING-OF-THIS"])).toEqual([]);
    // Each is a new version of the proposal, as any change is.
    expect((await read(cookies.owner, s.id)).version).toBe(version + 1);
  });

  it("a field takes as many files as it says, and a proposal as many as the app allows", async () => {
    let s = await draft(cookies.owner);
    s = await add(s, "diagram", await png(), "A plan");
    const second = await upload({ cookie: cookies.owner }, s, "diagram", await png());
    expect([second.status, second.json]).toEqual([422, { error: "field_full", max: 1 }]);
    for (const n of [1, 2, 3]) s = await add(s, "images", await png(), `Picture ${n}`);
    const fourth = await upload({ cookie: cookies.owner }, s, "images", await png());
    expect([fourth.status, fourth.json]).toEqual([422, { error: "field_full", max: 3 }]);
    expect(await rowsOf(s.id)).toHaveLength(4);
  });

  it("a proposal holds no more than the app's own total, in files and on the disk", async () => {
    // A format whose fields would take more than one proposal may hold.
    const slug = "files-total";
    const config = theCall(slug);
    const type = config.submissionTypes.find((x) => x.key === "blind_work");
    if (!type) throw new Error("no format");
    type.fields = ["a", "b", "c"].map((key) => ({
      key,
      label: { en: key },
      kind: "files" as const,
      maxFiles: 10,
    }));
    await saveConference(t.db, config, "cfp_open");
    const made = await call(t.public, "POST", `/api/conferences/${slug}/submissions`, {
      cookie: cookies.owner,
      body: { typeKey: "blind_work", language: "en", participationMode: "in_person" },
    });
    let s = made.json as Sub;
    const tiny = await png("#000000", { width: 2, height: 2 });
    for (let n = 0; n < FILES.maxFilesPerProposal; n++) {
      s = await add(s, n < 10 ? "a" : "b", tiny, `Picture ${n}`);
    }
    const more = await upload({ cookie: cookies.owner }, s, "c", tiny);
    expect([more.status, more.json]).toEqual([
      422,
      {
        error: "proposal_full",
        maxFiles: FILES.maxFilesPerProposal,
        maxMegabytes: FILES.maxProposalMegabytes,
      },
    ]);
    // And on the disk: with one file taken away, the number allows another, and the
    // megabytes its files take do not.
    const first = s.files?.[0] as FileView;
    s = (await remove({ cookie: cookies.owner }, s, first.id)).json;
    const [any] = await rowsOf(s.id);
    await t.db
      .update(submissionFiles)
      .set({ bytes: FILES.maxProposalMegabytes * MEGABYTE })
      .where(eq(submissionFiles.id, any?.id ?? ""));
    const heavy = await upload({ cookie: cookies.owner }, s, "c", tiny);
    expect([heavy.status, heavy.json.error]).toEqual([422, "proposal_full"]);
  }, 60_000);
});

describe("limits against abuse", () => {
  it("so many uploads from one person in a window, refused ones too; the first refusal is on record, with the limit's name alone", async () => {
    const s = await draft(cookies.owner);
    t.deps.limits.uploadsPerPerson = new RateLimiter(3, 15 * 60 * 1000);
    try {
      const text = Buffer.from("no picture");
      for (let n = 0; n < 3; n++) {
        const res = await upload({ cookie: cookies.owner }, s, "images", text);
        expect(res.status).toBe(422);
      }
      for (let n = 0; n < 3; n++) {
        const res = await upload({ cookie: cookies.owner }, s, "images", await png());
        expect([res.status, res.json.error]).toEqual([429, "rate_limited"]);
      }
      const rows = await auditOf(s.id, "file.upload_rate_limited");
      expect(rows.map((r) => r.details)).toEqual([{ limit: "uploads_per_person" }]);
      // Someone else is not held to it.
      const theirs = await draft(cookies.other);
      const res = await upload({ cookie: cookies.other }, theirs, "images", await png());
      expect(res.status).toBe(201);
    } finally {
      openLimits();
    }
  });

  it("so many for one proposal, and so many megabytes for a person and for a proposal", async () => {
    const s = await draft(cookies.owner);
    try {
      t.deps.limits.uploadsPerProposal = new RateLimiter(1, 15 * 60 * 1000);
      expect((await upload({ cookie: cookies.owner }, s, "images", Buffer.from("x"))).status).toBe(
        422,
      );
      const res = await upload({ cookie: cookies.owner }, s, "images", await png());
      expect([res.status, res.json.error]).toEqual([429, "rate_limited"]);
      openLimits();
      // A budget of bytes: what was read is counted, whether or not it was a picture, and
      // once it is over the budget nothing more is read in that window.
      for (const [limit, set] of [
        ["megabytes_per_person", "uploadBytesPerPerson"],
        ["megabytes_per_proposal", "uploadBytesPerProposal"],
      ] as const) {
        const fresh = await draft(cookies.owner);
        t.deps.limits[set] = new Budget(1000, 15 * 60 * 1000);
        const junk = Buffer.alloc(1200, 0x41);
        expect((await upload({ cookie: cookies.owner }, fresh, "images", junk)).status).toBe(422);
        const over = await upload({ cookie: cookies.owner }, fresh, "images", await png());
        expect([limit, over.status, over.json.error]).toEqual([limit, 429, "rate_limited"]);
        await upload({ cookie: cookies.owner }, fresh, "images", await png());
        const rows = await auditOf(fresh.id, "file.upload_rate_limited");
        expect(rows.map((r) => r.details)).toEqual([{ limit }]);
        openLimits();
      }
      const all = await auditOf(s.id, "file.upload_rate_limited");
      expect(all.map((r) => r.details)).toEqual([{ limit: "uploads_per_proposal" }]);
    } finally {
      openLimits();
    }
  });

  it("the budget of bytes lets a key go on until it is over, says the first refusal once, and starts again with the window", () => {
    let now = 0;
    const budget = new Budget(100, 1000, () => now);
    expect(budget.check("a")).toBe("allowed");
    budget.spend("a", 100);
    expect(budget.check("a")).toBe("allowed");
    budget.spend("a", 1);
    expect([budget.check("a"), budget.check("a"), budget.check("b")]).toEqual([
      "refused_first",
      "refused",
      "allowed",
    ]);
    now = 1000;
    expect(budget.check("a")).toBe("allowed");
  });

  it("only so many uploads are held at once, and only so many pictures worked on: one more is told to try again, unread", async () => {
    const s = await draft(cookies.owner);
    // One place in all, and it is taken.
    t.deps.uploads = new UploadDesk(1, 1, 1);
    const leave = t.deps.uploads.enter("someone-else");
    try {
      const res = await upload({ cookie: cookies.owner }, s, "images", await png());
      expect([res.status, res.json.error, res.headers.get("retry-after")]).toEqual([
        503,
        "busy",
        "10",
      ]);
      // Told to try again, however often, costs the person nothing of their own count: with
      // room for one upload in the window, the one that finds a place is still taken.
      t.deps.limits.uploadsPerPerson = new RateLimiter(1, 60_000);
      for (let again = 0; again < 5; again++) {
        const busy = await upload({ cookie: cookies.owner }, s, "images", await png());
        expect([again, busy.status, busy.json.error]).toEqual([again, 503, "busy"]);
      }
      leave?.();
      const next = await upload({ cookie: cookies.owner }, s, "images", await png());
      expect(next.status).toBe(201);
      // And that one was counted: the next is over the limit, and gives its place back.
      const over = await upload({ cookie: cookies.owner }, next.json, "images", await png());
      expect([over.status, over.json.error]).toEqual([429, "rate_limited"]);
      expect(t.deps.uploads.busy).toBe(0);
      // The place is given back when an upload ends, however it ends.
      expect(t.deps.uploads.busy).toBe(0);
      await upload({ cookie: cookies.owner }, next.json, "images", Buffer.from("no picture"));
      expect(t.deps.uploads.busy).toBe(0);
    } finally {
      openLimits();
    }
    // As the server has it: one person has one upload on its way at a time, and ten are held.
    const usual = new UploadDesk();
    const theirs = usual.enter("p");
    expect(usual.enter("p")).toBeNull();
    const others = Array.from({ length: FILES.atOnce + FILES.waiting - 1 }, (_, i) =>
      usual.enter(`other-${i}`),
    );
    expect(others.every((place) => place !== null)).toBe(true);
    expect(usual.enter("one-more")).toBeNull();
    theirs?.();
    expect(usual.enter("one-more")).not.toBeNull();
    // A desk may be told otherwise: here one person holds two places at most.
    const desk = new UploadDesk(2, 10, 2);
    const mine = [desk.enter("p"), desk.enter("p"), desk.enter("p")];
    expect(mine.map((x) => x !== null)).toEqual([true, true, false]);
    expect(desk.enter("q")).not.toBeNull();
    mine[0]?.();
    mine[0]?.();
    expect(desk.enter("p")).not.toBeNull();
    // Two pictures are worked on at once; a third waits for a turn.
    const turns = new UploadDesk(2, 10, 10);
    let running = 0;
    let most = 0;
    const work = () =>
      turns.work(async () => {
        running += 1;
        most = Math.max(most, running);
        await new Promise((r) => setTimeout(r, 10));
        running -= 1;
      });
    await Promise.all([work(), work(), work(), work(), work()]);
    expect(most).toBe(2);
  });

  it("no file is taken while the disk is nearly full, or where the server has nowhere to keep files", async () => {
    const s = await draft(cookies.owner);
    const { stream, state } = (() => {
      const st = { pulled: 0 };
      return {
        state: st,
        stream: new ReadableStream<Uint8Array>({
          pull(controller) {
            st.pulled += 1;
            controller.enqueue(new Uint8Array(1024));
          },
        }),
      };
    })();
    // A store that wants more room than any disk has.
    t.deps.files = openFileStore(dir, { minFreeMegabytes: 1e12 }).store;
    try {
      const full = await upload({ cookie: cookies.owner }, s, "images", stream);
      expect([full.status, full.json.error]).toEqual([503, "files_unavailable"]);
      expect(state.pulled).toBeLessThanOrEqual(1);
      // FILES_DIR is not set: the server runs, and says plainly that it keeps no files.
      t.deps.files = null;
      const none = await upload({ cookie: cookies.owner }, s, "images", await png());
      expect([none.status, none.json.error]).toEqual([503, "files_unavailable"]);
    } finally {
      t.deps.files = store;
    }
    expect(await store.freeMegabytes()).toBeGreaterThan(0);
  });

  it("a directory that was asked for and cannot be used is refused at the start, with the reason", async () => {
    const file = join(dir, "..", `not-a-directory-${Date.now()}`);
    writeFileSync(file, "x");
    expect(() => openFileStore(join(file, "files"))).toThrow(FilesDirError);
    expect(() => openFileStore(file)).toThrow(/FILES_DIR is set to .*not a directory/);
    const locked = mkdtempSync(join(tmpdir(), "elochair-files-locked-"));
    const { chmodSync } = await import("node:fs");
    chmodSync(locked, 0o555);
    try {
      await expect(openFileStore(locked).check()).rejects.toThrow(
        /FILES_DIR is set to .*cannot write a file there/,
      );
    } finally {
      chmodSync(locked, 0o755);
    }
    // The files are never where the web app is served from, where anyone could ask for them.
    const base = { NODE_ENV: "test", SECRET_KEY: "x".repeat(32) };
    for (const [files, web] of [
      ["/srv/web/dist", "/srv/web/dist"],
      ["/srv/web/dist/files", "/srv/web/dist"],
      ["/srv/web/dist/a/../uploads", "/srv/web/dist/"],
      ["/srv/data", "/srv/data/dist"],
    ]) {
      expect(() => loadEnv({ ...base, FILES_DIR: files, WEB_DIST: web })).toThrow(
        /FILES_DIR .* and WEB_DIST .* must not be the same directory or one inside the other/,
      );
    }
    expect(
      loadEnv({ ...base, FILES_DIR: "/data/files", WEB_DIST: "/app/apps/web/dist" }).FILES_DIR,
    ).toBe("/data/files");
    expect(
      loadEnv({ ...base, FILES_DIR: "/srv/web/dist-files", WEB_DIST: "/srv/web/dist" }).FILES_DIR,
    ).toBe("/srv/web/dist-files");
    // One that can be used is made if it is not there, and is left with nothing in it.
    const fresh = join(mkdtempSync(join(tmpdir(), "elochair-files-new-")), "a", "b");
    await openFileStore(fresh).check();
    expect(readdirSync(fresh)).toEqual([]);
  });
});

describe("who is sent a picture", () => {
  const HEADERS = {
    "content-security-policy":
      "default-src 'none'; sandbox; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-store",
    "cross-origin-resource-policy": "same-origin",
  };

  it("under anonymized review a reviewer is sent the diagram and nothing of the pictures; everyone else is sent what their page lists", async () => {
    const { s, images, diagram } = await reviewed("blind_work");
    const tokenM = (
      await createApiToken(t.db, { personId: ids.chair, conferenceId, tier: "M", name: "m" })
    ).token;
    const tokenC = (
      await createApiToken(t.db, { personId: ids.chair, conferenceId, tier: "C", name: "c" })
    ).token;
    await setPhase("reviewing");
    try {
      const [image] = images as [FileView, FileView];
      const askers: [string, Asker, number, number][] = [
        // who, as whom, the status for the diagram, the status for a picture
        ["the owner", { cookie: cookies.owner }, 200, 200],
        ["a confirmed co-author", { cookie: cookies.co }, 200, 200],
        ["someone invited", { cookie: cookies.invitee }, 200, 200],
        ["a chair", { cookie: cookies.chair }, 200, 200],
        ["its reviewer", { cookie: cookies.reviewer }, 200, 404],
        ["a stranger", { cookie: cookies.stranger }, 404, 404],
        ["the public", {}, 401, 401],
        ["an agent of tier M", { token: tokenM }, 403, 403],
        ["an agent of tier C", { token: tokenC, internal: true }, 403, 403],
      ];
      for (const [what, who, forDiagram, forImage] of askers) {
        const a = await fetchFile(who, s.id, diagram.id);
        const b = await fetchFile(who, s.id, image.id);
        expect([what, a.status, b.status]).toEqual([what, forDiagram, forImage]);
        // The small copy of each is answered by the same question: to the same people, and
        // to nobody else.
        const smallA = await fetchFile(who, s.id, diagram.id, { size: "small" });
        const smallB = await fetchFile(who, s.id, image.id, { size: "small" });
        expect([what, smallA.status, smallB.status]).toEqual([what, forDiagram, forImage]);
        for (const res of [a, b, smallA, smallB]) {
          // Every answer from this address says it is no page, a refusal too.
          for (const [name, value] of Object.entries(HEADERS)) {
            expect([what, name, res.headers.get(name)]).toEqual([what, name, value]);
          }
          // A refusal carries no picture: a few bytes of JSON, and never a file's.
          if (res.status !== 200) {
            expect(sniffKind(res.bytes)).toBeNull();
            expect(res.bytes.byteLength).toBeLessThan(100);
          }
        }
        // And the page of each lists exactly what it is sent: no id, description or number of
        // a picture for the reviewer, and none of anything for whoever is refused.
        const page = (await get(who, s.id)).json;
        const hidden = images.flatMap((f) => [f.id, f.description]);
        const shown = [diagram.id, diagram.description];
        if (what === "its reviewer") {
          expect(findLeaks(page, hidden)).toEqual([]);
          expect(findLeaks(page, shown)).toEqual(shown);
          expect(JSON.stringify(page)).not.toContain('"images"');
          expect(page.fileCounts).toBeUndefined();
        } else if (forImage === 200) {
          expect(findLeaks(page, [...hidden, ...shown]).sort()).toEqual(
            [...hidden, ...shown].sort(),
          );
        } else {
          expect(findLeaks(page, [...hidden, ...shown])).toEqual([]);
        }
      }
      // An agent is given numbers, and nothing else of a file: by either door.
      const m = (await get({ token: tokenM }, s.id)).json;
      expect([m.view, m.fileCounts, m.files]).toEqual([
        "metadata",
        { images: 2, diagram: 1 },
        undefined,
      ]);
      expect(m.filledFieldKeys).toEqual(["diagram", "images"]);
      const c = (await get({ token: tokenC, internal: true }, s.id)).json;
      expect([c.view, c.fileCounts, c.files]).toEqual([
        "chair",
        { images: 2, diagram: 1 },
        undefined,
      ]);
    } finally {
      await setPhase("cfp_open");
    }
  });

  it("where the committee is shown names, its reviewer is sent every picture; and nobody reads before review, after being released, or with a conflict", async () => {
    const { s, images, diagram } = await reviewed("shown_work");
    const [image] = images as [FileView, FileView];
    // Before the conference is in review an assigned reviewer is a stranger to it.
    for (const file of [diagram, image]) {
      expect((await fetchFile({ cookie: cookies.reviewer }, s.id, file.id)).status).toBe(404);
    }
    await setPhase("reviewing");
    try {
      for (const file of [diagram, image]) {
        const res = await fetchFile({ cookie: cookies.reviewer }, s.id, file.id);
        expect(res.status).toBe(200);
      }
      const page = (await get({ cookie: cookies.reviewer }, s.id)).json;
      expect(page.view).toBe("reviewer");
      expect(page.files.map((f: FileView) => f.id).sort()).toEqual(
        [diagram, ...images].map((f) => f.id).sort(),
      );
      // Released: a stranger again.
      await t.db.delete(assignments).where(eq(assignments.submissionId, s.id));
      for (const file of [diagram, image]) {
        expect((await fetchFile({ cookie: cookies.reviewer }, s.id, file.id)).status).toBe(404);
      }
      // A chair who is one of its people is its co-author, and a chair with a conflict is
      // given what the public is: nothing.
      const { conflicts } = await import("./db/schema");
      await t.db.insert(conflicts).values({
        conferenceId,
        personId: ids.chair,
        submissionId: s.id,
        kind: "declared",
        declaredBy: "chair",
      });
      expect((await fetchFile({ cookie: cookies.chair }, s.id, image.id)).status).toBe(404);
      await t.db.delete(conflicts).where(eq(conflicts.personId, ids.chair));
      expect((await fetchFile({ cookie: cookies.chair }, s.id, image.id)).status).toBe(200);
    } finally {
      await setPhase("cfp_open");
    }
  });

  it("a file is asked for by its own proposal and its own id: another proposal's address, another's id, a name on the disk and a path all find nothing", async () => {
    let mine = await draft(cookies.owner);
    mine = await add(mine, "images", await png(), "Mine");
    let theirs = await draft(cookies.other);
    theirs = await add(theirs, "images", await png(), "Theirs", cookies.other);
    const myFile = mine.files?.[0] as FileView;
    const theirFile = theirs.files?.[0] as FileView;
    // Their file under my proposal's address, and mine under theirs.
    expect((await fetchFile({ cookie: cookies.owner }, mine.id, theirFile.id)).status).toBe(404);
    expect((await fetchFile({ cookie: cookies.owner }, theirs.id, theirFile.id)).status).toBe(404);
    expect((await fetchFile({ cookie: cookies.owner }, theirs.id, myFile.id)).status).toBe(404);
    expect((await fetchFile({ cookie: cookies.owner }, mine.id, myFile.id)).status).toBe(200);
    // In capitals it is the same file, for the same person only.
    expect(
      (await fetchFile({ cookie: cookies.owner }, mine.id.toUpperCase(), myFile.id.toUpperCase()))
        .status,
    ).toBe(200);
    expect(
      (await fetchFile({ cookie: cookies.other }, mine.id.toUpperCase(), myFile.id.toUpperCase()))
        .status,
    ).toBe(404);
    // The name on the disk opens nothing, anywhere: not as an id, not as a path.
    const [row] = await rowsOf(mine.id);
    const name = row?.storageName ?? "";
    const paths = [
      `/api/submissions/${mine.id}/files/${name}`,
      `/api/submissions/${mine.id}/files/${name.slice(0, 32)}`,
      `/api/submissions/${mine.id}/files/..%2F${name}`,
      `/api/submissions/${mine.id}/files/${myFile.id}/..%2F..%2F${name}`,
      `/api/submissions/${mine.id}/files`,
      `/api/submissions/${mine.id}/files/`,
      `/api/files/${name}`,
      `/files/${name}`,
      `/${name}`,
      `/assets/${name}`,
      `/api/submissions/${mine.id}/fields/images/files`,
      `/api/submissions/${mine.id}/fields/images/files/${myFile.id}`,
    ];
    for (const path of paths) {
      const res = await t.public.request(path, { headers: { cookie: cookies.owner } });
      const body = Buffer.from(await res.arrayBuffer());
      expect([path, res.status === 200 && sniffKind(body) !== null]).toEqual([path, false]);
      expect([path, res.status]).toEqual([path, 404]);
    }
  });

  it('the whole file, every time, as what it was found to be: a part of it, or it "if changed", is answered like any other request, after the same question', async () => {
    let s = await draft(cookies.owner);
    s = await add(s, "images", await jpeg(), "A picture");
    s = await add(s, "images", await webp(), "Another");
    s = await add(s, "diagram", await png(), "A plan");
    for (const file of s.files ?? []) {
      const [row] = await t.db
        .select()
        .from(submissionFiles)
        .where(eq(submissionFiles.id, file.id));
      const stored = readFileSync(join(dir, row?.storageName ?? ""));
      const tricks: Record<string, string>[] = [
        {},
        { range: "bytes=0-9" },
        { range: "bytes=5-" },
        { "if-none-match": "*" },
        { "if-modified-since": "Wed, 01 Jan 2031 00:00:00 GMT" },
        { "if-range": '"x"', range: "bytes=0-0" },
        { accept: "text/html" },
      ];
      for (const headers of tricks) {
        const res = await fetchFile({ cookie: cookies.owner }, s.id, file.id, { headers });
        expect([JSON.stringify(headers), res.status]).toEqual([JSON.stringify(headers), 200]);
        expect(res.bytes.equals(stored)).toBe(true);
        expect(res.headers.get("content-type")).toBe(`image/${file.kind}`);
        expect(res.headers.get("content-length")).toBe(String(stored.byteLength));
        expect(res.headers.get("accept-ranges")).toBe("none");
        expect(res.headers.get("content-range")).toBeNull();
        expect(res.headers.get("etag")).toBeNull();
        expect(res.headers.get("last-modified")).toBeNull();
        expect(res.headers.get("content-disposition")).toMatch(
          /^attachment; filename="picture-[0-9a-f]{8}\.(jpg|png|webp)"$/,
        );
        for (const [name, value] of Object.entries(HEADERS)) {
          expect(res.headers.get(name)).toBe(value);
        }
      }
      // The same tricks from someone who may not read it get the same refusal.
      for (const headers of tricks) {
        const res = await fetchFile({ cookie: cookies.stranger }, s.id, file.id, { headers });
        expect(res.status).toBe(404);
        expect(res.bytes.byteLength).toBeLessThan(100);
      }
      // Asked for its headers alone: the same question, and no body.
      const head = await fetchFile({ cookie: cookies.owner }, s.id, file.id, { method: "HEAD" });
      expect([head.status, head.bytes.byteLength]).toEqual([200, 0]);
      expect(
        (await fetchFile({ cookie: cookies.stranger }, s.id, file.id, { method: "HEAD" })).status,
      ).toBe(404);
    }
    // A row whose file is gone from the disk is not found, and says nothing else.
    const [last] = await rowsOf(s.id);
    const { unlinkSync } = await import("node:fs");
    unlinkSync(join(dir, last?.storageName ?? ""));
    expect((await fetchFile({ cookie: cookies.owner }, s.id, last?.id ?? "")).status).toBe(404);
  });

  it("every list, export and tool that mentions a proposal says of its files what the reader may know, and no more", async () => {
    const { s, images, diagram } = await reviewed("blind_work");
    const marks = [...images, diagram].flatMap((f) => [f.id, f.description]);
    const hidden = images.flatMap((f) => [f.id, f.description]);
    const tokenM = (
      await createApiToken(t.db, { personId: ids.chair, conferenceId, tier: "M", name: "m" })
    ).token;
    const tokenC = (
      await createApiToken(t.db, { personId: ids.chair, conferenceId, tier: "C", name: "c" })
    ).token;
    await setPhase("reviewing");
    try {
      // The chairs' list and the owner's own list carry the files of each proposal they hold.
      const list = await call(t.public, "GET", `/api/conferences/${K}/submissions?limit=500`, {
        cookie: cookies.chair,
      });
      const listed = list.json.items.find((x: Sub) => x.id === s.id);
      expect(findLeaks(listed, marks).sort()).toEqual([...marks].sort());
      const own = await call(t.public, "GET", "/api/me/submissions", { cookie: cookies.owner });
      expect(findLeaks(own.json, marks).sort()).toEqual([...marks].sort());
      // A reviewer's list of what they review says nothing of any file.
      const mine = await call(t.public, "GET", "/api/me/reviews", { cookie: cookies.reviewer });
      expect(mine.status).toBe(200);
      expect(findLeaks(mine.json, marks)).toEqual([]);
      // The lists an agent reads: numbers, and never a file's id or what it is said to show.
      for (const who of [{ token: tokenM }, { token: tokenC, internal: true }] as Asker[]) {
        const res = await call(
          who.internal ? t.internal : t.public,
          "GET",
          `/api/conferences/${K}/submissions?limit=500`,
          who,
        );
        expect(res.status).toBe(200);
        expect(findLeaks(res.json, marks)).toEqual([]);
        const item = res.json.items.find((x: Sub) => x.id === s.id);
        expect(item.fileCounts).toEqual({ images: 2, diagram: 1 });
      }
      // The tools, through a real client: every answer, for both tiers.
      for (const [app, token] of [
        [t.public, tokenM],
        [t.internal, tokenC],
      ] as const) {
        const client = await connect(app, token);
        const tools = (await client.listTools()).tools.map((x) => x.name);
        expect(tools.some((name) => /file|picture|upload/i.test(name))).toBe(false);
        const answers = [
          await client.callTool({ name: "conference_overview", arguments: {} }),
          await client.callTool({ name: "list_submissions", arguments: { limit: 500 } }),
          await client.callTool({ name: "get_submission", arguments: { id: s.id } }),
          await client.callTool({ name: "presenter_cap_report", arguments: {} }),
        ];
        expect(findLeaks(answers, marks)).toEqual([]);
        expect(JSON.stringify(answers[2])).toContain("fileCounts");
        await client.close();
      }
      // The proposals export says how many files each files field holds, for a chair and for
      // an agent alike: a number in the field's column, and nothing of a file.
      const csv = await t.public.request(`/api/conferences/${K}/submissions.csv`, {
        headers: { cookie: cookies.chair },
      });
      const text = await csv.text();
      expect(findLeaks(text, marks)).toEqual([]);
      const lines = text.split("\r\n");
      const header = (lines[0] ?? "").replace(/^﻿/, "").split(",");
      const line = lines.find((l) => l.includes(s.id)) ?? "";
      const cells = line.split('","');
      const cell = (name: string) => cells[header.indexOf(`"${name}"`)]?.replace(/"/g, "");
      expect([cell("blind_work.images"), cell("blind_work.diagram")]).toEqual(["2", "1"]);
      const people = await t.public.request(`/api/conferences/${K}/contributors.csv`, {
        headers: { cookie: cookies.chair },
      });
      expect(findLeaks(await people.text(), marks)).toEqual([]);
      // The check its people read looks through what the diagram is said to show, and not
      // through what the pictures are: those are kept from anonymized review.
      const check = await call(t.public, "GET", `/api/submissions/${s.id}/check`, {
        cookie: cookies.owner,
      });
      expect(check.status).toBe(200);
      expect(findLeaks(check.json, marks)).toEqual([]);
      // Nothing the reviewer can ask for says anything of the pictures.
      for (const path of [
        `/api/submissions/${s.id}`,
        `/api/submissions/${s.id}/conference`,
        `/api/submissions/${s.id}/review`,
        "/api/me/reviews",
        "/api/me/menu",
      ]) {
        const res = await call(t.public, "GET", path, { cookie: cookies.reviewer });
        expect([path, findLeaks(res.json, hidden)]).toEqual([path, []]);
      }
    } finally {
      await setPhase("cfp_open");
    }
  });
});

describe("a picture's small copy, for lists", () => {
  const nameOf = async (fileId: string) =>
    (await t.db.select().from(submissionFiles).where(eq(submissionFiles.id, fileId)))[0]
      ?.storageName ?? "";

  it("is made on arrival beside the picture: a WebP of a few hundred pixels, upright, with nothing hidden in it, under a name made from the picture's", async () => {
    let s = await draft(cookies.owner);
    const before = onDisk();
    // A camera's picture lying on its side, with everything a camera hides in one.
    s = await add(s, "images", await jpegWithHiddenDetails({ width: 1600, height: 1000 }, 6));
    s = await add(s, "diagram", await png("#0000aa", { width: 30, height: 20 }));
    const [photo, plan] = s.files as [FileView, FileView];
    const [photoName, planName] = [await nameOf(photo.id), await nameOf(plan.id)];
    // Two files for each picture, and nothing else: the picture and its small copy.
    expect(smallNameOf(photoName)).toBe(`${photoName.slice(0, 32)}-small.webp`);
    expect(onDisk().filter((n) => !before.includes(n))).toEqual(
      [photoName, smallNameOf(photoName), planName, smallNameOf(planName)].sort(),
    );
    expect(statSync(join(dir, smallNameOf(photoName))).mode & 0o777).toBe(0o644);

    const small = await fetchFile({ cookie: cookies.owner }, s.id, photo.id, { size: "small" });
    expect(small.status).toBe(200);
    expect(small.headers.get("content-type")).toBe("image/webp");
    expect(small.headers.get("content-disposition")).toBe(
      `attachment; filename="picture-${photo.id.slice(0, 8)}-small.webp"`,
    );
    expect(small.bytes.equals(readFileSync(join(dir, smallNameOf(photoName))))).toBe(true);
    const meta = await sharp(small.bytes).metadata();
    // The picture was turned upright (1000 wide, 1600 tall), and so is its small copy.
    expect([photo.width, photo.height]).toEqual([1000, 1600]);
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", 300, FILES.smallEdge]);
    expect(meta.exif ?? meta.xmp ?? meta.iptc ?? meta.icc).toBeUndefined();
    for (const marker of [HIDDEN.maker, HIDDEN.xmp, HIDDEN.iptc, HIDDEN.comment]) {
      expect(small.bytes.includes(Buffer.from(marker))).toBe(false);
    }
    // A fraction of the picture, which is what a list is sent.
    const whole = await fetchFile({ cookie: cookies.owner }, s.id, photo.id);
    expect(small.bytes.byteLength).toBeLessThan(whole.bytes.byteLength / 4);
    // A picture smaller than the small copy's size is not made larger for it.
    const smallPlan = await fetchFile({ cookie: cookies.owner }, s.id, plan.id, { size: "small" });
    const planMeta = await sharp(smallPlan.bytes).metadata();
    expect([planMeta.format, planMeta.width, planMeta.height]).toEqual(["webp", 30, 20]);
    // It counts toward no limit: what the proposal is said to hold is the picture alone.
    const row = (await rowsOf(s.id)).find((r) => r.id === photo.id);
    expect(row?.bytes).toBe(whole.bytes.byteLength);
    expect(photo.bytes).toBe(whole.bytes.byteLength);
    // Asked for twice, the first answer counts; asked for as a list, it was not asked for at
    // all. Neither is a way to anything the plain address would not give: who may read is
    // settled before the size is looked at.
    const twice = { query: "?size=small&size=x" };
    const listed = { query: "?size[]=small" };
    const first = await fetchFile({ cookie: cookies.owner }, s.id, photo.id, twice);
    expect([first.status, first.headers.get("content-type")]).toEqual([200, "image/webp"]);
    const plain = await fetchFile({ cookie: cookies.owner }, s.id, photo.id, listed);
    expect([plain.status, plain.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
    expect(plain.bytes.equals(whole.bytes)).toBe(true);
    for (const how of [twice, listed, { query: "?size=x&size=small" }]) {
      expect((await fetchFile({ cookie: cookies.stranger }, s.id, photo.id, how)).status).toBe(404);
      expect((await fetchFile({}, s.id, photo.id, how)).status).toBe(401);
    }
    expect(
      (await fetchFile({ cookie: cookies.owner }, s.id, photo.id, { query: "?size=x&size=small" }))
        .status,
    ).toBe(404);
    // Only the two sizes there are: any other is no address at all.
    for (const size of ["large", "", "small/../x", "SMALL"]) {
      expect((await fetchFile({ cookie: cookies.owner }, s.id, photo.id, { size })).status).toBe(
        404,
      );
    }
  });

  it("goes when its picture goes: let go with the row, kept a day, swept with it; and a picture that has lost its small copy is still shown", async () => {
    const later = (ms: number) => new Date(NOW.getTime() + ms);
    let s = await draft(cookies.owner);
    s = await add(s, "images", await png("#335577", { width: 40, height: 30 }), "To be removed");
    s = await add(s, "images", await jpeg("#775533", { width: 40, height: 30 }), "To be kept");
    const [gone, kept] = s.files as [FileView, FileView];
    const [goneName, keptName] = [await nameOf(gone.id), await nameOf(kept.id)];
    for (const name of [goneName, keptName].flatMap((n) => [n, smallNameOf(n)])) {
      utimesSync(join(dir, name), later(-7 * DAY), later(-7 * DAY));
    }
    expect((await remove({ cookie: cookies.owner }, s, gone.id)).status).toBe(200);
    expect(
      (await fetchFile({ cookie: cookies.owner }, s.id, gone.id, { size: "small" })).status,
    ).toBe(404);
    // Both stay for the day a backup may need them, and both go after it; the picture a row
    // still names keeps its small copy, however old.
    await store.sweep(t.db, later(DAY - 60_000));
    expect([goneName, smallNameOf(goneName)].map((n) => existsSync(join(dir, n)))).toEqual([
      true,
      true,
    ]);
    await store.sweep(t.db, later(DAY + 60_000));
    expect([goneName, smallNameOf(goneName)].map((n) => existsSync(join(dir, n)))).toEqual([
      false,
      false,
    ]);
    await store.sweep(t.db, later(365 * DAY));
    expect([keptName, smallNameOf(keptName)].map((n) => existsSync(join(dir, n)))).toEqual([
      true,
      true,
    ]);
    // A small copy that no picture's row accounts for is cleared away like any other file of
    // the app's that no row names; one left by an upload a moment ago stays.
    const stray = "0123456789abcdef0123456789abcdef-small.webp";
    writeFileSync(join(dir, stray), "a small copy with no picture");
    utimesSync(join(dir, stray), NOW, NOW);
    await store.sweep(t.db, NOW);
    expect(existsSync(join(dir, stray))).toBe(true);
    await store.sweep(t.db, later(DAY + 60_000));
    expect(existsSync(join(dir, stray))).toBe(false);
    // Without its small copy a picture is given whole, as what it is, to the same question.
    const { rmSync } = await import("node:fs");
    rmSync(join(dir, smallNameOf(keptName)));
    const whole = await fetchFile({ cookie: cookies.owner }, s.id, kept.id, { size: "small" });
    expect([whole.status, whole.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
    expect(whole.bytes.equals(readFileSync(join(dir, keptName)))).toBe(true);
    expect(
      (await fetchFile({ cookie: cookies.stranger }, s.id, kept.id, { size: "small" })).status,
    ).toBe(404);
  });
});

describe("how much the server keeps, and how a picture is sent", () => {
  const later = (ms: number) => new Date(NOW.getTime() + ms);
  /** Noise, which no encoder shrinks: about three bytes for each pixel as it is stored. */
  const noise = (side: number) =>
    sharp({
      create: {
        width: side,
        height: side,
        channels: 3,
        background: "#808080",
        noise: { type: "gaussian", mean: 128, sigma: 50 },
      },
    })
      .png()
      .toBuffer();
  /** A body that says how often it was asked for more: nothing of it is read where it is 0 or 1. */
  const unread = () => {
    const state = { pulled: 0 };
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        state.pulled += 1;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    return { state, stream };
  };
  const health = async () => (await call(t.public, "GET", "/healthz")).json.files;
  /** What the server writes to its log while `work` runs. */
  async function logged(work: () => Promise<void>): Promise<string[]> {
    const lines: string[] = [];
    const error = console.error;
    console.error = (...said: unknown[]) => void lines.push(said.join(" "));
    try {
      await work();
    } finally {
      console.error = error;
    }
    return lines;
  }

  it("the directory's count is everything in it: pictures, small copies, removed files that wait for the sweep, unfinished files and whatever else is there", async () => {
    const own = mkdtempSync(join(tmpdir(), "elochair-files-count-"));
    const counted = openFileStore(own, { minFreeMegabytes: 0 }).store;
    expect(counted.usedBytes()).toBe(0);
    const name = await counted.put("png", Buffer.alloc(1000), Buffer.alloc(300), NOW);
    expect(counted.usedBytes()).toBe(1300);
    // Let go, it is still on the disk, and still counts.
    await counted.markRemoved([name], NOW);
    expect(counted.usedBytes()).toBe(1300);
    // What something else put there is found by the sweep, which sets the count to what the
    // directory holds; and a store opened on the directory measures it at once.
    for (const [other, size] of [
      ["tmp-00112233445566778899aabbccddeeff", 50],
      ["notes.txt", 7],
    ] as const) {
      writeFileSync(join(own, other), Buffer.alloc(size));
      utimesSync(join(own, other), NOW, NOW);
    }
    expect(counted.usedBytes()).toBe(1300);
    await counted.sweep(t.db, NOW);
    expect(counted.usedBytes()).toBe(1357);
    expect(openFileStore(own, { minFreeMegabytes: 0 }).store.usedBytes()).toBe(1357);
    // A day on the removed picture, its small copy and the unfinished file go, and their
    // bytes with them; what is not the app's stays, and stays counted.
    await counted.sweep(t.db, later(DAY + 60_000));
    expect(counted.usedBytes()).toBe(7);
    const gone = await counted.put("png", Buffer.alloc(500), Buffer.alloc(100), NOW);
    await counted.discard(gone);
    expect(counted.usedBytes()).toBe(7);
  });

  /** The most an upload to the diagram's field may come to store: what is held for it. */
  const MOST = MEGABYTE + FILES.smallMaxKilobytes * 1024;
  /** A store of its own for a test, in a directory of its own, with the limits it names. */
  const storeOf = (opts: Parameters<typeof openFileStore>[1]) => {
    const own = mkdtempSync(join(tmpdir(), "elochair-files-own-"));
    return { own, store: openFileStore(own, { minFreeMegabytes: 0, ...opts }).store };
  };
  const dayOf = (megabytes: number) =>
    new Budget(megabytes * MEGABYTE, DAY, () => t.deps.now().getTime());
  const held = (who: Who) => t.deps.limits.storedBytesPerPerson.held(ids[who]);
  const spent = (who: Who) => t.deps.limits.storedBytesPerPerson.spentBy(ids[who]);
  const onDiskOf = (own: string) =>
    readdirSync(own).reduce((sum, name) => sum + statSync(join(own, name)).size, 0);
  /** Add a picture to the diagram of a draft and take it off again, until refused. */
  const loop = async (who: Who, picture: Buffer) => {
    let s = await draft(cookies[who]);
    for (let added = 0; ; added++) {
      const res = await upload({ cookie: cookies[who] }, s, "diagram", picture);
      if (res.status !== 201) {
        // The same answer to a body of which nothing was read.
        const body = unread();
        const again = await upload({ cookie: cookies[who] }, s, "diagram", body.stream);
        expect([again.status, again.json.error]).toEqual([res.status, res.json.error]);
        expect(body.state.pulled).toBeLessThanOrEqual(1);
        return { added, refused: res, s };
      }
      s = res.json;
      const file = s.files?.at(-1) as FileView;
      s = (await remove({ cookie: cookies[who] }, s, file.id)).json;
    }
  };

  it("adding and removing in a loop meets one person's day, and then the ceiling of the whole directory; neither number is ever passed, and nothing is read of a picture that is refused", async () => {
    // The directory may hold 4 MB; one person may add 3 MB in a day. A picture is half a
    // megabyte, and room for 1.25 MB is held for each while it is on its way.
    const { own, store: small } = storeOf({ maxTotalMegabytes: 4 });
    t.deps.files = small;
    t.deps.limits.storedBytesPerPerson = dayOf(3);
    const picture = await noise(420);
    try {
      // The first person's day is used up, though nothing of theirs is left on any proposal:
      // what they added counts, removed or not. And it is used up before it is passed.
      const first = await loop("owner", picture);
      expect([first.refused.status, first.refused.json]).toEqual([
        429,
        { error: "daily_limit", megabytes: FILES.megabytesStoredPerDay },
      ]);
      expect(first.added).toBeGreaterThan(1);
      expect(spent("owner")).toBeLessThanOrEqual(3 * MEGABYTE);
      expect(spent("owner") + MOST).toBeGreaterThan(3 * MEGABYTE);
      expect((await auditOf(first.s.id, "file.upload_rate_limited")).map((a) => a.details)).toEqual(
        [{ limit: "megabytes_stored_per_day" }],
      );
      expect(await rowsOf(first.s.id)).toEqual([]);
      // A second person fills what is left of the directory: removed pictures are still on
      // the disk, with their small copies, and all of it counts.
      const lines = await logged(async () => {
        const second = await loop("other", picture);
        expect([second.refused.status, second.refused.json.error]).toEqual([
          503,
          "files_unavailable",
        ]);
        expect(second.added).toBeGreaterThan(0);
        // At the ceiling or under it, never over; and counted as the directory really is.
        expect(small.usedBytes()).toBeLessThanOrEqual(4 * MEGABYTE);
        expect(small.usedBytes() + MOST).toBeGreaterThan(4 * MEGABYTE);
        expect(small.usedBytes()).toBe(onDiskOf(own));
        expect(readdirSync(own).some((name) => name.endsWith("-small.webp"))).toBe(true);
        // A third, who has added nothing today, is refused for the directory's sake, unread;
        // and again, and again: the log says so once.
        for (let again = 0; again < 3; again++) {
          const third = await loop("co", picture);
          expect([third.added, third.refused.status]).toEqual([0, 503]);
        }
      });
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(
        /^files: no file is being taken: the directory of files \(.*\) holds \d MB, with 0 MB more held for uploads on their way, and may hold 4 MB in all \(FILES_MAX_TOTAL_MB\)/,
      );
      expect([small.reservedBytes(), held("owner"), held("other"), held("co")]).toEqual([
        0, 0, 0, 0,
      ]);
      // A day later the sweep has taken what was removed, and files are taken again.
      await small.sweep(t.db, later(DAY + 60_000));
      expect(small.usedBytes()).toBe(0);
      const s = await add(await draft(cookies.co), "diagram", picture, "Noise", cookies.co);
      expect(s.files).toHaveLength(1);
    } finally {
      t.deps.files = store;
      openLimits();
    }
  });

  it("two pictures that arrive together at a directory with room for one: one is taken, and the directory stays within what it may hold; so with ten", async () => {
    const picture = await noise(420);
    // Room for one upload on its way, and not for two.
    const one = storeOf({ maxTotalMegabytes: 2 });
    t.deps.files = one.store;
    // One person may have ten on their way, for this test: the ten are ten drafts of theirs.
    t.deps.uploads = new UploadDesk(2, 20, 20);
    try {
      const [a, b] = [await draft(cookies.owner), await draft(cookies.other)];
      const together = await Promise.all([
        upload({ cookie: cookies.owner }, a, "diagram", picture),
        upload({ cookie: cookies.other }, b, "diagram", picture),
      ]);
      expect(together.map((r) => r.status).sort()).toEqual([201, 503]);
      expect(one.store.usedBytes()).toBeLessThanOrEqual(2 * MEGABYTE);
      expect(one.store.usedBytes()).toBe(onDiskOf(one.own));
      expect(one.store.reservedBytes()).toBe(0);
      // What was held for the one that was taken is now what it came to; the next fits, and
      // the one after that would not: asked one after the other, the answer is the same.
      const next = together[0]?.status === 201 ? b : a;
      const who = together[0]?.status === 201 ? "other" : "owner";
      expect((await upload({ cookie: cookies[who] }, next, "diagram", picture)).status).toBe(201);
      const third = await upload(
        { cookie: cookies.co },
        await draft(cookies.co),
        "diagram",
        picture,
      );
      expect([third.status, third.json.error]).toEqual([503, "files_unavailable"]);
      expect(one.store.usedBytes()).toBeLessThanOrEqual(2 * MEGABYTE);

      // Ten at once, at a directory with room for three on their way.
      const three = storeOf({ maxTotalMegabytes: 4 });
      t.deps.files = three.store;
      const drafts = [];
      for (let n = 0; n < 10; n++) drafts.push(await draft(cookies.owner));
      const ten = await Promise.all(
        drafts.map((d) => upload({ cookie: cookies.owner }, d, "diagram", picture)),
      );
      expect(ten.map((r) => r.status).sort()).toEqual([201, 201, 201, ...Array(7).fill(503)]);
      expect(three.store.usedBytes()).toBeLessThanOrEqual(4 * MEGABYTE);
      expect(three.store.usedBytes()).toBe(onDiskOf(three.own));
      expect(three.store.reservedBytes()).toBe(0);
      expect(t.deps.uploads.busy).toBe(0);
    } finally {
      t.deps.files = store;
      t.deps.uploads = new UploadDesk();
      openLimits();
    }
  });

  it("a person just under their day is refused the upload that could pass it, and ten at once never pass it together", async () => {
    const picture = await noise(420);
    // Two megabytes in a day: the first picture and the second have room held, the third
    // has not, although it would have fitted as it turned out. The day is never passed.
    t.deps.limits.storedBytesPerPerson = dayOf(2);
    t.deps.uploads = new UploadDesk(2, 20, 20);
    try {
      const first = await loop("owner", picture);
      expect([first.added, first.refused.status, first.refused.json.error]).toEqual([
        2,
        429,
        "daily_limit",
      ]);
      expect(spent("owner")).toBeLessThanOrEqual(2 * MEGABYTE);
      expect(spent("owner") + picture.byteLength).toBeLessThan(2 * MEGABYTE);
      expect(held("owner")).toBe(0);
      // Ten at once, from one person, in a day that has room for two on their way.
      t.deps.limits.storedBytesPerPerson = dayOf((2 * MOST) / MEGABYTE);
      const drafts = [];
      for (let n = 0; n < 10; n++) drafts.push(await draft(cookies.other));
      const ten = await Promise.all(
        drafts.map((d) => upload({ cookie: cookies.other }, d, "diagram", picture)),
      );
      expect(ten.map((r) => r.status).sort()).toEqual([201, 201, ...Array(8).fill(429)]);
      expect(spent("other")).toBeLessThanOrEqual(2 * MOST);
      expect(held("other")).toBe(0);
    } finally {
      t.deps.uploads = new UploadDesk();
      openLimits();
    }
  });

  it("the disk keeps what must stay free: with exactly that much free no picture is taken, and of two that arrive together where one fits, one is; where the disk does not say, none", async () => {
    const picture = await noise(420);
    const s = await draft(cookies.owner);
    try {
      // Exactly the floor is free: a picture would leave less.
      const atTheFloor = storeOf({ minFreeMegabytes: 100, free: async () => 100 });
      t.deps.files = atTheFloor.store;
      const body = unread();
      const res = await upload({ cookie: cookies.owner }, s, "diagram", body.stream);
      expect([res.status, res.json.error]).toEqual([503, "files_unavailable"]);
      expect(body.state.pulled).toBeLessThanOrEqual(1);
      expect(await health()).toBe("disk_low");
      // Room for one upload on its way above the floor, and two arrive.
      const forOne = storeOf({ minFreeMegabytes: 100, free: async () => 100 + MOST / MEGABYTE });
      t.deps.files = forOne.store;
      const two = await Promise.all([
        upload({ cookie: cookies.owner }, s, "diagram", picture),
        upload({ cookie: cookies.other }, await draft(cookies.other), "diagram", picture),
      ]);
      expect(two.map((r) => r.status).sort()).toEqual([201, 503]);
      expect(forOne.store.reservedBytes()).toBe(0);
      // The disk does not say what it has free: the guard is closed, and says so.
      const blind = storeOf({ free: async () => null });
      t.deps.files = blind.store;
      const unseen = unread();
      const said = await logged(async () => {
        const res = await upload(
          { cookie: cookies.co },
          await draft(cookies.co),
          "diagram",
          unseen.stream,
        );
        expect([res.status, res.json.error]).toEqual([503, "files_unavailable"]);
      });
      expect(unseen.state.pulled).toBeLessThanOrEqual(1);
      expect(said).toEqual([
        `files: no file is being taken: the free space on the disk that holds ${blind.own} cannot be read`,
      ]);
      expect(await health()).toBe("disk_unknown");
      // What /healthz says is whether a picture of the largest size would be let in.
      t.deps.files = storeOf({ maxTotalMegabytes: 20 }).store;
      expect(await health()).toBe("ok");
      t.deps.files = storeOf({ maxTotalMegabytes: 10 }).store;
      expect(await health()).toBe("store_full");
      t.deps.files = null;
      expect(await health()).toBe("off");
    } finally {
      t.deps.files = store;
      openLimits();
    }
  });

  it("what is held for an upload is given back however the upload ends: every refusal there is, a reader that goes away mid-way, and a picture that is taken", async () => {
    const picture = await noise(420);
    const mine = { cookie: cookies.owner };
    let s = await draft(cookies.owner);
    const realWork = t.deps.uploads.work.bind(t.deps.uploads);
    const realPut = store.put.bind(store);
    const pace = { ...UPLOAD_PACE };
    /** A body that sends a little and then breaks off, as a connection that is lost does. */
    const lost = () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(picture.subarray(0, 1000));
          setTimeout(() => controller.error(new Error("the connection was lost")), 10);
        },
      });
    /** A body that keeps trickling for as long as anyone listens. */
    const trickle = () => {
      let timer: ReturnType<typeof setInterval> | undefined;
      return new ReadableStream<Uint8Array>({
        start(controller) {
          timer = setInterval(() => controller.enqueue(new Uint8Array(1)), 5);
        },
        cancel() {
          clearInterval(timer);
        },
      });
    };
    const endings: [
      string,
      number,
      string,
      () => Promise<{ status: number; json: { error?: string } }>,
    ][] = [
      [
        "a body over the field's size as it arrives",
        413,
        "too_large",
        () => upload(mine, s, "diagram", Buffer.concat([picture, Buffer.alloc(MEGABYTE)])),
      ],
      [
        "a length that says it is over",
        413,
        "too_large",
        () =>
          upload(mine, s, "diagram", picture, {
            headers: { "content-length": String(5 * MEGABYTE) },
          }),
      ],
      ["nothing at all", 400, "empty_file", () => upload(mine, s, "diagram", new Uint8Array(0))],
      [
        "a connection lost mid-way",
        400,
        "upload_interrupted",
        () => upload(mine, s, "diagram", lost()),
      ],
      [
        "a body that trickles",
        408,
        "upload_timeout",
        async () => {
          Object.assign(UPLOAD_PACE, { everyMs: 60, bytes: 1000 });
          try {
            return await upload(mine, s, "diagram", trickle());
          } finally {
            Object.assign(UPLOAD_PACE, pace);
          }
        },
      ],
      [
        "no picture",
        422,
        "not_an_image",
        () => upload(mine, s, "diagram", Buffer.from("no picture")),
      ],
      [
        "a PNG cut short",
        422,
        "not_an_image",
        () => upload(mine, s, "diagram", picture.subarray(0, picture.length - 1)),
      ],
      [
        "a kind the field does not take",
        422,
        "kind_not_accepted",
        async () => upload(mine, s, "diagram", await webp()),
      ],
      [
        "too many pixels",
        422,
        "too_many_pixels",
        () => upload(mine, s, "diagram", pngClaiming(30_000, 30_000)),
      ],
      [
        "an animated picture",
        422,
        "animated",
        async () => upload(mine, s, "diagram", await animatedPng()),
      ],
      [
        "a picture that takes too long",
        422,
        "too_slow",
        async () => {
          t.deps.uploads.work = async () => {
            throw new ImageRefused("too_slow");
          };
          return upload(mine, s, "diagram", picture);
        },
      ],
      [
        "the machine failing",
        500,
        "internal",
        async () => {
          t.deps.uploads.work = async () => {
            throw new ImageFailed("files: no memory");
          };
          return upload(mine, s, "diagram", picture);
        },
      ],
      [
        "a picture that is over the field's size as stored",
        413,
        "too_large",
        async () => {
          t.deps.uploads.work = (async () => ({
            ...(await cleanImage(picture, ["png"])),
            data: Buffer.alloc(MEGABYTE + 1),
          })) as typeof t.deps.uploads.work;
          return upload(mine, s, "diagram", picture);
        },
      ],
      [
        "the disk refusing the file",
        500,
        "internal",
        async () => {
          store.put = async () => {
            throw new Error("EIO: the disk said no");
          };
          return upload(mine, s, "diagram", picture);
        },
      ],
      [
        "the proposal changed while the picture was on its way",
        409,
        "stale",
        async () => {
          t.deps.uploads.work = (async (fn: () => Promise<unknown>) => {
            await t.db
              .update(submissions)
              .set({ version: s.version + 1 })
              .where(eq(submissions.id, s.id));
            return realWork(fn);
          }) as typeof t.deps.uploads.work;
          const res = await upload(mine, s, "diagram", picture);
          s = await read(cookies.owner, s.id);
          return res;
        },
      ],
    ];
    const error = console.error;
    console.error = () => {};
    try {
      for (const [what, status, code, send] of endings) {
        const res = await send();
        t.deps.uploads.work = realWork;
        store.put = realPut;
        expect([what, res.status, res.json.error]).toEqual([what, status, code]);
        expect([what, store.reservedBytes(), held("owner"), t.deps.uploads.busy]).toEqual([
          what,
          0,
          0,
          0,
        ]);
      }
      // Refused for the directory's sake, what was held of the person's day is given back;
      // refused for the day's sake, nothing was held at all.
      t.deps.files = storeOf({ maxTotalMegabytes: 1 }).store;
      expect((await upload(mine, s, "diagram", picture)).status).toBe(503);
      expect(held("owner")).toBe(0);
      t.deps.files = store;
      t.deps.limits.storedBytesPerPerson = dayOf(1);
      expect((await upload(mine, s, "diagram", picture)).status).toBe(429);
      expect([store.reservedBytes(), held("owner")]).toEqual([0, 0]);
      openLimits();
      // Nothing leaked: after all of it a picture is taken, and what was held for it has
      // become what it came to.
      const before = store.usedBytes();
      const taken = await upload(mine, s, "diagram", picture);
      expect(taken.status).toBe(201);
      const file = taken.json.files.at(-1) as FileView;
      expect([store.reservedBytes(), held("owner"), t.deps.uploads.busy]).toEqual([0, 0, 0]);
      expect(spent("owner")).toBe(store.usedBytes() - before);
      expect(store.usedBytes() - before).toBeGreaterThan(file.bytes);
      expect(store.usedBytes() - before).toBeLessThanOrEqual(MOST);
    } finally {
      console.error = error;
      t.deps.uploads.work = realWork;
      store.put = realPut;
      Object.assign(UPLOAD_PACE, pace);
      t.deps.files = store;
      openLimits();
    }
  });

  it("a small copy is never more than it is said to be: one that comes out larger is written again more coarsely, and what cannot be brought within it is not stored", async () => {
    const data = await noise(480);
    const usual = await smallCopy(data);
    expect(usual.byteLength).toBeLessThanOrEqual(FILES.smallMaxKilobytes * 1024);
    // Held to less than it comes to, it is written more coarsely until it fits.
    const tight = await smallCopy(data, 30, Math.floor(usual.byteLength / 2));
    expect(tight.byteLength).toBeLessThanOrEqual(Math.floor(usual.byteLength / 2));
    expect((await sharp(tight).metadata()).format).toBe("webp");
    // Held to what nothing fits in, it is the app's failure, and no refusal of the file.
    await expect(smallCopy(data, 30, 100)).rejects.toBeInstanceOf(ImageFailed);
  });

  it("a picture is sent a piece at a time from its open file: forty at once take no memory to speak of, and a reader that goes away leaves no file open", async () => {
    // A picture of about three megabytes as it is stored.
    const s = await add(await draft(cookies.owner), "images", await noise(1000), "Noise");
    const file = s.files?.[0] as FileView;
    expect(file.bytes).toBeGreaterThan(2.5 * MEGABYTE);
    const ask = () =>
      t.public.request(`/api/submissions/${s.id}/files/${file.id}`, {
        headers: { cookie: cookies.owner },
      });
    expect(store.sending).toBe(0);
    const before = process.memoryUsage().arrayBuffers;
    const answers = await Promise.all(Array.from({ length: 40 }, ask));
    expect(answers.map((r) => r.status)).toEqual(answers.map(() => 200));
    // An answer nobody has read a piece of holds no file open.
    expect(store.sending).toBe(0);
    const [one, unread, ...rest] = answers as [Response, Response, ...Response[]];
    // Thirty-eight readers take a first piece each: so many files are open, each piece is
    // 64 KB at most, and next to nothing of the pictures is in memory. Read whole, as they
    // were before, they would be over 100 MB and a copy of each.
    const readers = rest.map((r) => (r.body as ReadableStream<Uint8Array>).getReader());
    const pieces = await Promise.all(readers.map((reader) => reader.read()));
    expect(Math.max(...pieces.map((p) => p.value?.byteLength ?? 0))).toBe(64 * 1024);
    expect(store.sending).toBe(38);
    expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(20 * MEGABYTE);
    // One is read to its end: it is the picture, as long as it was said to be, and its file
    // is closed.
    const bytes = Buffer.from(await one.arrayBuffer());
    expect(one.headers.get("content-length")).toBe(String(file.bytes));
    const [row] = await rowsOf(s.id);
    expect(bytes.equals(readFileSync(join(dir, row?.storageName ?? "")))).toBe(true);
    expect(store.sending).toBe(38);
    // The readers go away part-way, as a browser that leaves the page does: every file is
    // closed. And the answer nobody read is let go of without ever having opened one.
    await Promise.all(readers.map((reader) => reader.cancel()));
    expect(store.sending).toBe(0);
    await unread.body?.cancel();
    expect(store.sending).toBe(0);
    // Refused, nothing is opened at all.
    await fetchFile({ cookie: cookies.stranger }, s.id, file.id);
    expect(store.sending).toBe(0);
  });
});

describe("taking a picture away", () => {
  const nameOf = async (fileId: string) =>
    (await t.db.select().from(submissionFiles).where(eq(submissionFiles.id, fileId)))[0]
      ?.storageName ?? "";
  const later = (ms: number) => new Date(NOW.getTime() + ms);

  it("the row goes at once and nobody is sent the file again; the file itself leaves the disk a day later", async () => {
    let s = await draft(cookies.owner);
    s = await add(s, "images", await png(), "To be removed");
    s = await add(s, "images", await jpeg(), "To be kept");
    const [gone, kept] = s.files as [FileView, FileView];
    const [goneName, keptName] = [await nameOf(gone.id), await nameOf(kept.id)];
    // The files were added a week ago, by the clock: the day counts from the removal.
    for (const name of [goneName, keptName]) {
      utimesSync(join(dir, name), later(-7 * DAY), later(-7 * DAY));
    }
    const res = await remove({ cookie: cookies.owner }, s, gone.id);
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect(res.json.files.map((f: FileView) => f.id)).toEqual([kept.id]);
    expect((await rowsOf(s.id)).map((r) => r.id)).toEqual([kept.id]);
    expect((await fetchFile({ cookie: cookies.owner }, s.id, gone.id)).status).toBe(404);
    // Removed a second time, it is not there.
    expect((await remove({ cookie: cookies.owner }, res.json, gone.id)).status).toBe(404);
    // Still on the disk: a backup made a moment ago names it, and finds it.
    expect(existsSync(join(dir, goneName))).toBe(true);
    expect(await store.sweep(t.db, NOW)).toMatchObject({ removed: 0 });
    expect(await store.sweep(t.db, later(DAY - 60_000))).toMatchObject({ removed: 0 });
    expect(existsSync(join(dir, goneName))).toBe(true);
    // A day after it was removed, it goes (with whatever else the tests above let go of);
    // the file a row still names stays, however old.
    expect((await store.sweep(t.db, later(DAY + 60_000))).removed).toBeGreaterThanOrEqual(1);
    expect(existsSync(join(dir, goneName))).toBe(false);
    expect(existsSync(join(dir, keptName))).toBe(true);
    // Run again, and a year on: nothing more to do, and never a file a row names.
    expect(await store.sweep(t.db, later(DAY + 60_000))).toMatchObject({ removed: 0 });
    expect(await store.sweep(t.db, later(365 * DAY))).toMatchObject({ removed: 0 });
    expect(existsSync(join(dir, keptName))).toBe(true);
    expect((await fetchFile({ cookie: cookies.owner }, s.id, kept.id)).status).toBe(200);
  });

  it("the sweep removes only files of the app's own making that no row names: never another file, a directory, a link, or anything outside", async () => {
    const outside = mkdtempSync(join(tmpdir(), "elochair-files-outside-"));
    const secret = join(outside, "0123456789abcdef0123456789abcdef.png");
    writeFileSync(secret, "outside the directory");
    const old = later(-30 * DAY);
    const touch = (path: string) => utimesSync(path, old, old);
    // An upload that never got its row, and one that never finished: ours, and stale.
    const orphan = await store.put("png", await png(), await webp(), old);
    const unfinished = "tmp-00112233445566778899aabbccddeeff";
    writeFileSync(join(dir, unfinished), "half a file");
    touch(join(dir, unfinished));
    // Not ours: other names, a directory named like a file, a link named like a file.
    const others = ["notes.txt", "0123.png", ".hidden", "ABCDEF0123456789ABCDEF0123456789.png"];
    for (const name of others) {
      writeFileSync(join(dir, name), "somebody else's");
      touch(join(dir, name));
    }
    const { mkdirSync } = await import("node:fs");
    const folder = "ffffffffffffffffffffffffffffffff.jpg";
    mkdirSync(join(dir, folder));
    writeFileSync(join(dir, folder, "inside.txt"), "kept");
    const linked = "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.png";
    symlinkSync(secret, join(dir, linked));
    try {
      const fresh = await store.put("png", await png(), await webp(), NOW);
      const swept = await store.sweep(t.db, NOW);
      // The picture, its small copy, and the file that was never finished.
      expect(swept.removed).toBe(3);
      expect(existsSync(join(dir, orphan))).toBe(false);
      expect(existsSync(join(dir, smallNameOf(orphan)))).toBe(false);
      expect(existsSync(join(dir, unfinished))).toBe(false);
      // A file written a moment ago has no row yet, and stays: its upload is on its way.
      expect(existsSync(join(dir, fresh))).toBe(true);
      expect(existsSync(join(dir, smallNameOf(fresh)))).toBe(true);
      for (const name of [...others, folder, linked]) {
        expect([name, existsSync(join(dir, name))]).toEqual([name, true]);
      }
      expect(readFileSync(join(dir, folder, "inside.txt"), "utf8")).toBe("kept");
      expect(readFileSync(secret, "utf8")).toBe("outside the directory");
      // Nor is a link read, or a name that is not the app's: reading is by the same names.
      expect(await store.read(linked)).toBeNull();
      expect(await store.read("../outside.png")).toBeNull();
      expect(
        await store.read(`../${outside.split("/").pop()}/${secret.split("/").pop()}`),
      ).toBeNull();
      expect(await store.read("notes.txt")).toBeNull();
      expect(await store.read(folder)).toBeNull();
      await store.discard("../../etc/passwd");
      await store.markRemoved(["../../etc/passwd", linked, "notes.txt"], NOW);
      expect(readFileSync(secret, "utf8")).toBe("outside the directory");
      // Discarding a picture takes its small copy with it.
      await store.discard(fresh);
      expect(existsSync(join(dir, fresh)) || existsSync(join(dir, smallNameOf(fresh)))).toBe(false);
    } finally {
      const { rmSync } = await import("node:fs");
      for (const name of [...others, folder, linked]) rmSync(join(dir, name), { recursive: true });
    }
  });

  it("a required picture cannot be taken off a proposal that was submitted; from a draft it can", async () => {
    let s = await filled(cookies.owner, await draft(cookies.owner));
    s = await add(s, "diagram", await png(), "A plan");
    s = await add(s, "images", await png(), "A picture");
    const [diagram, image] = s.files as [FileView, FileView];
    s = await submit(cookies.owner, s);
    const refused = await remove({ cookie: cookies.owner }, s, diagram.id);
    expect([refused.status, refused.json]).toEqual([
      422,
      { error: "invalid", issues: [{ path: "fields.diagram", code: "required" }] },
    ]);
    expect((await rowsOf(s.id)).map((r) => r.id).sort()).toEqual([diagram.id, image.id].sort());
    // An optional one can go, and another can be added while the call is open.
    s = (await remove({ cookie: cookies.owner }, s, image.id)).json;
    s = await add(s, "images", await png(), "Another picture");
    // Back to a draft, the diagram can go: the proposal then cannot be submitted without one.
    const back = await call(t.public, "POST", `/api/submissions/${s.id}/unsubmit`, {
      cookie: cookies.owner,
      body: { version: s.version },
    });
    s = (await remove({ cookie: cookies.owner }, back.json, diagram.id)).json;
    const again = await call(t.public, "POST", `/api/submissions/${s.id}/submit`, {
      cookie: cookies.owner,
      body: { version: s.version, acceptedAgreements: AGREEMENTS },
    });
    expect([again.status, again.json.issues]).toEqual([
      422,
      [{ path: "fields.diagram", code: "required" }],
    ]);
  });

  it("a files field's answer is never a value of the form: it is not saved as one", async () => {
    const s = await draft(cookies.owner);
    for (const fields of [
      { images: "picture.png" },
      { diagram: ["a", "b"] },
      { notes: "Fine.", images: "x" },
    ]) {
      const res = await call(t.public, "PATCH", `/api/submissions/${s.id}`, {
        cookie: cookies.owner,
        body: { version: s.version, fields },
      });
      expect(res.status).toBe(422);
      expect(res.json.issues.every((i: { code: string }) => i.code === "wrong_kind")).toBe(true);
    }
    const [row] = await t.db.select().from(submissions).where(eq(submissions.id, s.id));
    expect(row?.fields).toEqual({});
  });

  it("a deleted draft takes its pictures' rows with it, and the files a day later", async () => {
    let s = await draft(cookies.owner);
    s = await add(s, "images", await png(), "One");
    s = await add(s, "diagram", await jpeg(), "Two");
    const names = (await rowsOf(s.id)).map((r) => r.storageName);
    for (const name of names) utimesSync(join(dir, name), later(-7 * DAY), later(-7 * DAY));
    const res = await call(t.public, "DELETE", `/api/submissions/${s.id}`, {
      cookie: cookies.owner,
      body: { version: s.version },
    });
    expect(res.status).toBe(204);
    expect(await rowsOf(s.id)).toEqual([]);
    await store.sweep(t.db, later(DAY - 60_000));
    expect(names.map((name) => existsSync(join(dir, name)))).toEqual([true, true]);
    await store.sweep(t.db, later(DAY + 60_000));
    expect(names.map((name) => existsSync(join(dir, name)))).toEqual([false, false]);
  });

  it("a draft that changes format keeps the pictures its new format asks for, and loses the others", async () => {
    let s = await draft(cookies.owner);
    s = await add(s, "images", await png(), "A picture");
    s = await add(s, "diagram", await png(), "A plan");
    // To the other format that asks for the same two: nothing goes.
    let res = await call(t.public, "PATCH", `/api/submissions/${s.id}`, {
      cookie: cookies.owner,
      body: { version: s.version, typeKey: "shown_work" },
    });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect(res.json.files).toHaveLength(2);
    // To a talk, which asks for no files: they go with the other answers, on record.
    const names = (await rowsOf(s.id)).map((r) => r.storageName);
    res = await call(t.public, "PATCH", `/api/submissions/${s.id}`, {
      cookie: cookies.owner,
      body: { version: res.json.version, typeKey: "talk" },
    });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    expect(res.json.files).toBeUndefined();
    expect(await rowsOf(s.id)).toEqual([]);
    const [last] = (await auditOf(s.id, "submission.updated")).slice(-1);
    expect(last?.details).toEqual({ changed: ["files", "typeKey"] });
    // The files stay their day, and then go.
    expect(names.map((name) => existsSync(join(dir, name)))).toEqual([true, true]);
    await store.sweep(t.db, later(DAY + 60_000));
    expect(names.map((name) => existsSync(join(dir, name)))).toEqual([false, false]);
  });

  it("the reset of test data takes the test proposals' pictures: the rows at once, the files a day later, and no real proposal's", async () => {
    const slug = "files-test-people";
    const k = await saveConference(t.db, theCall(slug), "draft");
    await grantRole(t.db, { conferenceId: k.id, personId: ids.chair, role: "chair" });
    // A real proposal's picture, at the first conference, which must outlive the reset.
    let real = await draft(cookies.owner);
    real = await add(real, "images", await png(), "A real picture");
    const [realName] = (await rowsOf(real.id)).map((r) => r.storageName);
    // A chair views as a test author, who starts a proposal and adds a picture: the call
    // and the phase do not bind a test proposal.
    const people = await call(t.public, "GET", `/api/conferences/${slug}/test-people`, {
      cookie: cookies.chair,
    });
    expect(people.status, JSON.stringify(people.json)).toBe(200);
    const author = people.json.people.find((p: { kind: string }) => p.kind === "author");
    const acting = await call(
      t.public,
      "POST",
      `/api/conferences/${slug}/test-people/${author.id}/act`,
      { cookie: cookies.chair, body: {} },
    );
    expect(acting.status, JSON.stringify(acting.json)).toBe(200);
    try {
      const made = await call(t.public, "POST", `/api/conferences/${slug}/submissions`, {
        cookie: cookies.chair,
        body: { typeKey: "blind_work", language: "en", participationMode: "in_person" },
      });
      expect(made.status, JSON.stringify(made.json)).toBe(201);
      const added = await upload({ cookie: cookies.chair }, made.json, "images", await png(), {
        description: "A test picture",
      });
      expect(added.status, JSON.stringify(added.json)).toBe(201);
      const [testName] = (await rowsOf(made.json.id)).map((r) => r.storageName);
      // The audit row names the chair who acted, and the test person they acted as.
      const [row] = await auditOf(made.json.id, "file.added");
      expect(row?.actorPersonId).toBe(ids.chair);
      expect(row?.details).toMatchObject({ actingAs: author.id });
      await call(t.public, "POST", "/api/me/acting/end", { cookie: cookies.chair, body: {} });
      for (const name of [testName, realName]) {
        utimesSync(join(dir, name ?? ""), later(-7 * DAY), later(-7 * DAY));
      }
      const gone = await resetTestData(t.db, k, "system", { files: store, now: NOW });
      expect(gone.proposals).toBe(1);
      expect(await rowsOf(made.json.id)).toEqual([]);
      expect(existsSync(join(dir, testName ?? ""))).toBe(true);
      // The file was written a week ago, by the clock: its day begins at the reset, not then.
      await store.sweep(t.db, later(DAY - 60_000));
      expect(existsSync(join(dir, testName ?? ""))).toBe(true);
      await store.sweep(t.db, later(DAY + 60_000));
      expect(existsSync(join(dir, testName ?? ""))).toBe(false);
      expect(existsSync(join(dir, realName ?? ""))).toBe(true);
      expect(await rowsOf(real.id)).toHaveLength(1);
    } finally {
      await call(t.public, "POST", "/api/me/acting/end", { cookie: cookies.chair, body: {} });
    }
  });
});

describe("the SHA-256 of what was stored", () => {
  const sum = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const rowOf = async (name: string) => {
    const [row] = await t.db
      .select()
      .from(submissionFiles)
      .where(eq(submissionFiles.storageName, name));
    if (!row) throw new Error(`no row names ${name}`);
    return row;
  };
  /**
   * A row as the version from before the two columns writes one: it names the columns it
   * knows, and the database leaves the others empty. The picture and its small copy are on
   * the disk, as that version stored them.
   */
  async function storedBefore(s: Sub, picture: Buffer, small: Buffer): Promise<string> {
    const name = await store.put("png", picture, small, NOW);
    await t.db.execute(sql`
      insert into "submission_files"
        ("submission_id", "field_key", "kind", "bytes", "width", "height", "description", "storage_name")
      values (${s.id}, 'images', 'png', ${picture.byteLength}, 12, 8, 'Stored before', ${name})
    `);
    return name;
  }

  it("is recorded in the row when a picture is stored: of the picture and of its small copy as they were written, never of the file as it came; and nobody is told it", async () => {
    let s = await draft(cookies.owner);
    // A picture that cannot be stored as it came: what a camera hid in it is taken out.
    const sent = await jpegWithHiddenDetails();
    const added = await upload({ cookie: cookies.owner }, s, "images", sent, {
      description: "A picture with a hash",
    });
    expect(added.status, JSON.stringify(added.json)).toBe(201);
    s = added.json;
    const [row] = await rowsOf(s.id);
    if (!row) throw new Error("the picture has no row");
    const stored = readFileSync(join(dir, row.storageName));
    const small = readFileSync(join(dir, smallNameOf(row.storageName)));
    expect(row.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(row.sha256).toBe(sum(stored));
    expect(row.smallSha256).toBe(sum(small));
    expect(row.sha256).not.toBe(sum(sent));
    expect(row.sha256).not.toBe(row.smallSha256);
    // Read back from the disk a piece at a time, it is the same number.
    expect(await store.hashOf(row.storageName)).toBe(row.sha256);
    expect(await store.hashOf(row.storageName, "small")).toBe(row.smallSha256);
    // It is the app's own record, for the backups: in no answer to anyone, and not on record.
    const sums = [row.sha256 ?? "", row.smallSha256 ?? ""];
    const file = s.files?.[0] as FileView;
    const sent200 = await fetchFile({ cookie: cookies.owner }, s.id, file.id);
    expect(sent200.status).toBe(200);
    const told = [
      added.json,
      (await get({ cookie: cookies.owner }, s.id)).json,
      (await get({ cookie: cookies.chair }, s.id)).json,
      (await call(t.public, "GET", "/api/me/submissions", { cookie: cookies.owner })).json,
      (
        await call(t.public, "GET", `/api/conferences/${K}/submissions?limit=500`, {
          cookie: cookies.chair,
        })
      ).json,
      await (
        await t.public.request(`/api/conferences/${K}/submissions.csv`, {
          headers: { cookie: cookies.chair },
        })
      ).text(),
      [...sent200.headers],
      await auditOf(s.id, "%"),
    ];
    expect(findLeaks(told, sums)).toEqual([]);
    expect(JSON.stringify(told)).not.toMatch(/sha256/i);
  });

  it("is read from a file of the app's own and nothing else: never a link, a directory, another name or a file that is gone", async () => {
    const name = await store.put("png", await png(), await webp(), NOW);
    expect(await store.hashOf(name)).toBe(sum(readFileSync(join(dir, name))));
    const outside = join(mkdtempSync(join(tmpdir(), "elochair-files-outside-")), "secret.txt");
    writeFileSync(outside, "outside");
    const linked = `${"9".repeat(32)}.png`;
    symlinkSync(outside, join(dir, linked));
    expect(await store.hashOf(linked)).toBeNull();
    expect(await store.hashOf("../secret.txt")).toBeNull();
    expect(await store.hashOf(smallNameOf(name))).toBeNull();
    expect(await store.hashOf(`${"0".repeat(32)}.png`)).toBeNull();
    await store.discard(name);
    expect(await store.hashOf(name)).toBeNull();
    expect(await store.hashOf(name, "small")).toBeNull();
    rmSync(join(dir, linked));
  });

  it("a row from before the SHA-256 was recorded, or written by a version from before it, gets its own when the server starts: from the file on the disk, once, and nothing is made up for a file that is gone", async () => {
    // Whatever the tests above left without one is seen to first.
    await recordMissingHashes(t.db, store);
    const s = await draft(cookies.owner);
    const [picture, small] = [await png("#101010"), await webp("#202020")];
    const whole = await storedBefore(s, picture, small);
    const noSmall = await storedBefore(s, await png("#303030"), small);
    rmSync(join(dir, smallNameOf(noSmall)));
    const gone = await storedBefore(s, await png("#404040"), small);
    const lost = readFileSync(join(dir, gone));
    rmSync(join(dir, gone));
    // The version from before wrote the rows: neither column holds anything.
    for (const name of [whole, noSmall, gone]) {
      expect(await rowOf(name)).toMatchObject({ sha256: null, smallSha256: null });
    }
    // And a picture this version stored, whose file was changed on the disk since.
    const now = await add(await draft(cookies.owner), "images", await png("#505050"));
    const [hashed] = await rowsOf(now.id);
    if (!hashed) throw new Error("the picture has no row");
    writeFileSync(join(dir, hashed.storageName), "changed on the disk");

    const first = await recordMissingHashes(t.db, store);
    expect(first.recorded).toBe(2);
    expect(first.lacking).toEqual([gone]);
    expect(await rowOf(whole)).toMatchObject({ sha256: sum(picture), smallSha256: sum(small) });
    expect(await rowOf(noSmall)).toMatchObject({
      sha256: sum(readFileSync(join(dir, noSmall))),
      smallSha256: null,
    });
    // Nothing is made up for the picture that is gone; its small copy, which is there, is
    // hashed like any other.
    expect(await rowOf(gone)).toMatchObject({ sha256: null, smallSha256: sum(small) });
    // What was recorded when the picture was stored is never written again.
    expect((await rowOf(hashed.storageName)).sha256).toBe(hashed.sha256);

    // A second start has nothing to do, and still says which picture is gone.
    const before = await rowsOf(s.id);
    expect(await recordMissingHashes(t.db, store)).toEqual({ recorded: 0, lacking: [gone] });
    expect(await rowsOf(s.id)).toEqual(before);
    // The check an operator runs says the same, and changes nothing.
    const report = await checkFiles(t.db, store);
    expect(report.wrong).toEqual(
      expect.arrayContaining([
        { name: gone, why: "missing" },
        { name: hashed.storageName, why: "changed" },
      ]),
    );
    expect(report.wrong.map((w) => w.name)).not.toContain(whole);
    expect(report.wrong.map((w) => w.name)).not.toContain(noSmall);
    expect(await rowsOf(s.id)).toEqual(before);

    // Put back (from a backup, say), the picture gets its SHA-256 at the next start.
    writeFileSync(join(dir, gone), lost);
    expect(await recordMissingHashes(t.db, store)).toEqual({ recorded: 1, lacking: [] });
    expect((await rowOf(gone)).sha256).toBe(sum(lost));
    // A file changed after its SHA-256 was recorded is not given a new one: the row says
    // what was stored, and the check says the file is no longer that.
    writeFileSync(join(dir, whole), "damaged");
    writeFileSync(join(dir, smallNameOf(whole)), "damaged too");
    expect(await recordMissingHashes(t.db, store)).toEqual({ recorded: 0, lacking: [] });
    expect((await rowOf(whole)).sha256).toBe(sum(picture));
    expect((await checkFiles(t.db, store)).wrong).toEqual(
      expect.arrayContaining([
        { name: whole, why: "changed" },
        { name: smallNameOf(whole), why: "changed" },
      ]),
    );
  });

  it("check-files says what is missing or changed and fails, says so when every file is as it was stored, and needs somewhere files are kept", async () => {
    const out: string[] = [];
    const run = (env: { FILES_DIR?: string }) =>
      runCli(["check-files"], {
        db: t.db,
        env: { NODE_ENV: "test", ...env },
        migrate: async () => {},
        out: {
          log: (x: string) => out.push(x),
          error: (x: string) => out.push(x),
          table: () => {},
        },
      });
    expect(await run({})).toBe(1);
    expect(out.join("\n")).toContain("FILES_DIR is not set");
    // The test before this one left files changed on the disk: each is named, and it fails.
    out.length = 0;
    const { wrong } = await checkFiles(t.db, store);
    expect(wrong.length).toBeGreaterThan(0);
    expect(await run({ FILES_DIR: dir })).toBe(1);
    for (const { name } of wrong) expect(out.join("\n")).toContain(`${name}: not `);
    expect(out.at(-1)).toMatch(new RegExp(`; ${wrong.length} are missing or changed$`));
    // With those rows gone, every file is as it was stored.
    for (const { name } of wrong) {
      await t.db
        .delete(submissionFiles)
        .where(eq(submissionFiles.storageName, name.replace("-small.webp", ".png")));
    }
    out.length = 0;
    expect(await run({ FILES_DIR: dir })).toBe(0);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(
      /^\d+ files are as they were stored; 0 have no SHA-256 .*; 0 are missing or changed$/,
    );
  });
});

describe("the conference's settings and submitted pictures", () => {
  const slug = "files-settings";
  let s: Sub;
  const current = async () =>
    (await call(t.public, "GET", `/api/conferences/${slug}`, { cookie: cookies.chair })).json;
  /** What a save of the configuration with one field changed would do. */
  async function review(change: (field: Record<string, unknown>, fields: unknown[]) => void) {
    const { config } = await current();
    const type = config.submissionTypes.find((x: { key: string }) => x.key === "blind_work");
    change(
      type.fields.find((f: { key: string }) => f.key === "images"),
      type.fields,
    );
    const res = await call(t.public, "POST", `/api/conferences/${slug}/config/preview`, {
      cookie: cookies.chair,
      body: config,
    });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    return { review: res.json, config };
  }
  const save = (config: unknown, token: string) =>
    call(t.public, "PUT", `/api/conferences/${slug}/config`, {
      cookie: cookies.chair,
      body: config,
      ifMatch: token,
    });
  /** Import a configuration from a file, as the command does, and say what it printed. */
  async function imported(config: unknown) {
    const out: string[] = [];
    const file = join(mkdtempSync(join(tmpdir(), "elochair-files-config-")), "config.json");
    writeFileSync(file, JSON.stringify(config));
    const code = await runCli(["import-config", file], {
      db: t.db,
      env: { NODE_ENV: "test", FILES_DIR: dir },
      migrate: async () => {},
      out: {
        log: (x: string) => out.push(x),
        error: (x: string) => out.push(x),
        table: () => {},
      },
    });
    return { code, out: out.join("\n") };
  }
  type Field = Record<string, unknown> & { key: string };
  const fieldOf = (fields: unknown[], key: string) => {
    const found = (fields as Field[]).find((f) => f.key === key);
    if (!found) throw new Error(`no field ${key}`);
    return found;
  };

  beforeAll(async () => {
    const k = await saveConference(t.db, theCall(slug), "cfp_open");
    await grantRole(t.db, { conferenceId: k.id, personId: ids.chair, role: "chair" });
    const made = await call(t.public, "POST", `/api/conferences/${slug}/submissions`, {
      cookie: cookies.owner,
      body: { typeKey: "blind_work", language: "en", participationMode: "in_person" },
    });
    s = await filled(cookies.owner, made.json);
    s = await add(s, "diagram", await png(), "A plan");
    s = await add(s, "images", await png(), "One");
    s = await add(s, "images", await png(), "Two");
    s = await submit(cookies.owner, s);
  });

  it("a change that would leave submitted work without a required picture, over a field's number, or with pictures nobody asked for is refused; one that does not is taken", async () => {
    // Fewer than a submitted proposal holds.
    const fewer = await review((field) => {
      field.maxFiles = 1;
    });
    expect(fewer.review.blocked).toMatchObject({ count: 1, byCode: { too_many_files: 1 } });
    expect(fewer.review.canSave).toBe(false);
    // The field gone, or become another kind, with pictures under it.
    const gone = await review((_field, fields) => {
      fields.splice(1, 1);
    });
    expect(gone.review.blocked).toMatchObject({ count: 1, byCode: { unknown_field: 1 } });
    const retyped = await review((field) => {
      field.kind = "longtext";
      delete field.maxFiles;
    });
    expect(retyped.review.blocked).toMatchObject({ count: 1, byCode: { unknown_field: 1 } });
    // A second proposal, submitted without a picture: "images" cannot become required.
    const made = await call(t.public, "POST", `/api/conferences/${slug}/submissions`, {
      cookie: cookies.other,
      body: { typeKey: "blind_work", language: "en", participationMode: "in_person" },
    });
    let other = await filled(cookies.other, made.json);
    other = await add(other, "diagram", await png(), "A plan", cookies.other);
    await submit(cookies.other, other);
    const required = await review((field) => {
      field.required = true;
    });
    expect(required.review.blocked).toMatchObject({ count: 1, byCode: { required: 1 } });
    // Over the app's ceiling is no valid configuration at all.
    const over = await review((field) => {
      field.maxFiles = FILES.maxFilesPerField + 1;
    });
    expect(over.review.issues[0]).toMatchObject({
      path: "submissionTypes.blind_work.fields.images.maxFiles",
      code: "too_big",
      params: { max: FILES.maxFilesPerField },
    });
    // The chairs' settings for the field: its label, its help, more files, a smaller size.
    const fine = await review((field) => {
      field.label = { ...(field.label as object), en: "Pictures of the piece" };
      field.help = { ...(field.help as object), en: "Up to five." };
      field.maxFiles = 5;
      field.maxMegabytes = 2;
    });
    expect(fine.review.blocked).toBeNull();
    expect(fine.review.canSave).toBe(true);
    expect(fine.review.changes.map((c: { path: string }) => c.path).sort()).toEqual([
      "submissionTypes.blind_work.fields.images.help.en",
      "submissionTypes.blind_work.fields.images.label.en",
      "submissionTypes.blind_work.fields.images.maxFiles",
      "submissionTypes.blind_work.fields.images.maxMegabytes",
    ]);
    const saved = await call(t.public, "PUT", `/api/conferences/${slug}/config`, {
      cookie: cookies.chair,
      body: fine.config,
      ifMatch: fine.review.token,
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    // The pictures that were there stay, and the new limit holds from now on.
    expect(await rowsOf(s.id)).toHaveLength(3);
  });

  it("an imported configuration is held to the same check, and is not imported on a server that has nowhere to keep files", async () => {
    const out: string[] = [];
    const file = join(mkdtempSync(join(tmpdir(), "elochair-files-config-")), "config.json");
    const run = (env: { FILES_DIR?: string }) =>
      runCli(["import-config", file], {
        db: t.db,
        env: { NODE_ENV: "test", ...env },
        migrate: async () => {},
        out: {
          log: (x: string) => out.push(x),
          error: (x: string) => out.push(x),
          table: () => {},
        },
      });
    const { config } = await current();
    // The same configuration, on a server whose FILES_DIR is not set.
    writeFileSync(file, JSON.stringify(config));
    expect(await run({})).toBe(1);
    expect(out.join("\n")).toMatch(/asks for files \(blind_work\.images, .*FILES_DIR is not set/);
    // And on one whose directory cannot be used.
    out.length = 0;
    const blocker = join(mkdtempSync(join(tmpdir(), "elochair-files-blocked-")), "a-file");
    writeFileSync(blocker, "x");
    expect(await run({ FILES_DIR: blocker })).toBe(1);
    expect(out.join("\n")).toMatch(/FILES_DIR is set to .*not a directory/);
    // With somewhere to keep files it is imported.
    out.length = 0;
    expect(await run({ FILES_DIR: dir })).toBe(0);
    // One that would leave submitted work without a picture it would need is not.
    const type = config.submissionTypes.find((x: { key: string }) => x.key === "blind_work");
    type.fields.find((f: { key: string }) => f.key === "images").required = true;
    writeFileSync(file, JSON.stringify(config));
    out.length = 0;
    expect(await run({ FILES_DIR: dir })).toBe(1);
    expect(out.join("\n")).toMatch(/blind_work.*1 submitted proposal.*required/s);
    // A configuration without a files field needs no such place.
    writeFileSync(file, JSON.stringify({ ...structuredClone(fixtureCall), slug: "files-none" }));
    out.length = 0;
    expect(await run({})).toBe(0);
  });

  it("a change that would leave submitted work holding a picture its field no longer takes, by its kind or by its size, is refused with how many proposals: by a save and by an import", async () => {
    // The owner's proposal holds two PNG pictures and a PNG diagram; the other's, a PNG diagram.
    const kind = await review((field) => {
      field.accept = ["jpeg", "webp"];
    });
    expect(kind.review.blocked).toMatchObject({ count: 1, byCode: { file_kind_not_taken: 1 } });
    expect(kind.review.canSave).toBe(false);
    const refused = await save(kind.config, kind.review.token);
    expect([refused.status, refused.json.error]).toEqual([409, "submitted_work_invalid"]);
    expect(refused.json.blocked).toMatchObject({ count: 1, byCode: { file_kind_not_taken: 1 } });
    const both = await review((_field, fields) => {
      fieldOf(fields, "diagram").accept = ["jpeg"];
    });
    expect(both.review.blocked).toMatchObject({ count: 2, byCode: { file_kind_not_taken: 2 } });
    // Naming the kinds the pictures are of takes nothing from anyone.
    const same = await review((field) => {
      field.accept = ["png"];
    });
    expect([same.review.blocked, same.review.canSave]).toEqual([null, true]);

    // A picture of more than a megabyte, as it is stored: the field cannot be told to take
    // one megabyte at most. Noise, made here, so that it does not shrink when written again.
    const noise = await sharp({
      create: {
        width: 800,
        height: 800,
        channels: 3,
        background: "#808080",
        noise: { type: "gaussian", mean: 128, sigma: 50 },
      },
    })
      .png()
      .toBuffer();
    s = await add(await read(cookies.owner, s.id), "images", noise, "A large picture");
    expect(s.files?.at(-1)?.bytes).toBeGreaterThan(MEGABYTE);
    const size = await review((field) => {
      field.maxMegabytes = 1;
    });
    expect(size.review.blocked).toMatchObject({ count: 1, byCode: { file_too_large: 1 } });
    const refusedSize = await save(size.config, size.review.token);
    expect([refusedSize.status, refusedSize.json.error]).toEqual([409, "submitted_work_invalid"]);
    expect(refusedSize.json.blocked.byCode).toEqual({ file_too_large: 1 });
    // A limit the picture is within is no problem.
    const roomy = await review((field) => {
      field.maxMegabytes = 3;
    });
    expect(roomy.review.blocked).toBeNull();

    // The command that imports a configuration is held to the same two rules.
    const stored = JSON.stringify((await current()).config);
    for (const [config, code] of [
      [kind.config, "file_kind_not_taken"],
      [size.config, "file_too_large"],
    ] as const) {
      const run = await imported(config);
      expect(run.code).toBe(1);
      expect(run.out).toMatch(
        new RegExp(`was not imported.*blind_work.*1 submitted proposal \\(${code}: 1\\)`, "s"),
      );
    }
    // Nothing was changed by any of it.
    expect(JSON.stringify((await current()).config)).toBe(stored);
  });

  it("what was kept from anonymized reviewers stays kept once a proposal has a reviewer: a field is not marked as no longer identifying, by a save or by an import, pictures and text alike; a new field can still be added", async () => {
    const [k] = await t.db.select().from(conferences).where(eq(conferences.slug, slug));
    if (!k) throw new Error("no conference");
    const mark = (key: string, identifying: boolean) =>
      review((_field, fields) => {
        fieldOf(fields, key).identifying = identifying;
      });
    const refusal = (key: string) => ({
      path: `submissionTypes.blind_work.fields.${key}.identifying`,
      code: "reviewers_assigned_field",
    });
    // While no proposal has had a reviewer, the chairs decide: nothing was promised yet.
    expect((await mark("images", false)).review.issues).toEqual([]);
    // Hiding more is always allowed: the notes are kept from reviewers from now on.
    const hide = await mark("notes", true);
    expect(hide.review.issues).toEqual([]);
    expect((await save(hide.config, hide.review.token)).status).toBe(200);

    await grantRole(t.db, {
      conferenceId: k.id,
      personId: ids.reviewer,
      role: "reviewer",
      scope: ["scientific", "artistic"],
    });
    await t.db
      .insert(assignments)
      .values({ conferenceId: k.id, reviewerId: ids.reviewer, submissionId: s.id });
    await t.db.update(conferences).set({ phase: "reviewing" }).where(eq(conferences.id, k.id));
    const hidden = (s.files ?? []).filter((f) => f.fieldKey === "images");
    const asReviewer = async () => {
      const page = (await get({ cookie: cookies.reviewer }, s.id)).json;
      return {
        pictures: (page.files ?? []).map((f: FileView) => f.fieldKey),
        notes: Object.keys(page.fields ?? {}),
        sent: await Promise.all(
          hidden.map(
            async (f) => (await fetchFile({ cookie: cookies.reviewer }, s.id, f.id)).status,
          ),
        ),
      };
    };
    const kept = { pictures: ["diagram"], notes: [], sent: hidden.map(() => 404) };
    expect(hidden.length).toBeGreaterThan(0);
    expect(await asReviewer()).toEqual(kept);

    // Now each of the two is refused at the value that would show it, and nothing is saved.
    for (const key of ["images", "notes"]) {
      const shown = await mark(key, false);
      expect(shown.review.issues).toMatchObject([refusal(key)]);
      expect(shown.review.canSave).toBe(false);
      const refused = await save(shown.config, shown.review.token);
      expect([refused.status, refused.json.error]).toEqual([409, "reviewers_assigned_field"]);
      expect(refused.json.issues).toMatchObject([refusal(key)]);
      // By the command that imports a configuration too, with the field and the way that is open.
      const run = await imported(shown.config);
      expect(run.code).toBe(1);
      expect(run.out).toMatch(
        new RegExp(
          `was not imported: it marks a field as no longer identifying.*submissionTypes\\.blind_work\\.fields\\.${key}\\.identifying.*add a new field that is not identifying`,
          "s",
        ),
      );
    }
    expect(await asReviewer()).toEqual(kept);
    // Keeping more from reviewers is still allowed, and so is a new field they are shown: it
    // holds nothing yet, and whoever answers it is told that reviewers will see it.
    expect((await mark("diagram", true)).review.issues).toEqual([]);
    const added = await review((field, fields) => {
      fields.push(
        { key: "floor_plan", label: field.label, kind: "files", identifying: false },
        { key: "set_up", label: field.label, kind: "longtext" },
      );
    });
    expect(added.review.issues).toEqual([]);
    expect([added.review.blocked, added.review.canSave]).toEqual([null, true]);
    expect((await imported(added.config)).code).toBe(0);
    expect(await asReviewer()).toEqual(kept);
    // A field cannot be taken away and put back to carry its pictures across: taking it away
    // while submitted work has pictures under it is refused as work that would stop being valid.
    const gone = await review((_field, fields) => {
      fields.splice(
        (fields as Field[]).findIndex((f) => f.key === "images"),
        1,
      );
    });
    expect(gone.review.blocked).toMatchObject({ byCode: { unknown_field: 1 } });
  });
});

/*
 * The in-memory database runs one statement at a time, so nothing above can show what happens
 * when an upload meets another change to its proposal, and it is not the Postgres the app runs
 * on. On Postgres (TEST_DATABASE_URL, as for settings-locks.test.ts and people.test.ts) they do
 * run at once, and the migration is run by the server it is written for. Run this before a
 * release that touches the files:
 *   docker run --rm -d -e POSTGRES_PASSWORD=files -p 127.0.0.1:55481:5432 postgres:16
 *   TEST_DATABASE_URL=postgres://postgres:files@127.0.0.1:55481/postgres \
 *     npx vitest run apps/server/src/proposal-files.test.ts
 */
describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "on Postgres, an upload and another change to its proposal at the same moment",
  () => {
    let pg: TestApp;
    let pgDir: string;
    const run = Date.now();
    const slug = `files-pg-${run}`;
    const who = {} as Record<"owner", { cookie: string; id: string }>;
    const ROUNDS = 6;

    const pgUpload = async (
      s: { id: string; version: number },
      field: string,
      bytes: Uint8Array,
    ) => {
      const res = await pg.public.request(
        `http://local/api/submissions/${s.id}/fields/${field}/files?version=${s.version}`,
        {
          method: "POST",
          headers: {
            origin: ORIGIN,
            cookie: who.owner.cookie,
            "content-type": "application/octet-stream",
            "x-file-description": encodeURIComponent("A made-up picture"),
          },
          body: bytes as never,
        },
      );
      return {
        status: res.status,
        json: (await res.json().catch(() => null)) as Sub & { error?: string },
      };
    };
    const pgCall = (method: string, path: string, body: unknown) =>
      call(pg.public, method, path, { cookie: who.owner.cookie, body });
    const pgRows = (id: string) =>
      pg.db.select().from(submissionFiles).where(eq(submissionFiles.submissionId, id));
    /** A draft with its text, and its diagram where asked: ready to be sent in. */
    async function proposal(withDiagram: boolean): Promise<Sub> {
      const made = await pgCall("POST", `/api/conferences/${slug}/submissions`, {
        typeKey: "blind_work",
        language: "en",
        participationMode: "in_person",
      });
      expect(made.status, JSON.stringify(made.json)).toBe(201);
      const text = await pgCall("PATCH", `/api/submissions/${made.json.id}`, {
        version: made.json.version,
        title: "A work with pictures",
        abstract: "A work, described.",
      });
      if (!withDiagram) return text.json;
      const added = await pgUpload(text.json, "diagram", await png());
      expect(added.status, JSON.stringify(added.json)).toBe(201);
      return added.json;
    }
    /**
     * Every file in the directory is a picture a row names, or that picture's small copy: no
     * upload left one behind, and none left a small copy without its picture.
     */
    async function nothingLeftOver() {
      const names = new Set(
        (await pg.db.select().from(submissionFiles)).flatMap((r) => [
          r.storageName,
          smallNameOf(r.storageName),
        ]),
      );
      const onDisk = readdirSync(pgDir);
      expect(onDisk.filter((name) => !names.has(name))).toEqual([]);
    }

    beforeAll(async () => {
      pg = await makeTestApp({}, { databaseUrl: process.env.TEST_DATABASE_URL });
      pgDir = mkdtempSync(join(tmpdir(), "elochair-files-pg-"));
      pg.deps.files = openFileStore(pgDir, { minFreeMegabytes: 0 }).store;
      pg.deps.limits.writesPerPerson = new RateLimiter(100_000, 60_000);
      pg.deps.limits.linkPerIp = new RateLimiter(100_000, 60_000);
      pg.deps.limits.uploadsPerPerson = new RateLimiter(100_000, 60_000);
      pg.deps.limits.uploadsPerProposal = new RateLimiter(100_000, 60_000);
      pg.deps.uploads = new UploadDesk(2, 100, 100);
      pg.setNow(NOW);
      await saveConference(pg.db, theCall(slug), "cfp_open");
      const address = `pf-pg-${run}@example.org`;
      who.owner = { cookie: await signIn(pg, address), id: await personId(pg, address) };
      const saved = await call(pg.public, "PUT", "/api/me/profile", {
        cookie: who.owner.cookie,
        body: {
          displayName: "Person owner",
          affiliation: null,
          country: null,
          languages: ["en"],
          pronouns: null,
          orcid: null,
          bios: {},
        },
      });
      expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    }, 120_000);
    afterAll(() => pg?.close());

    it("the table is as the migration wrote it: a name that is no name of the app's is refused by the database itself", async () => {
      const s = await proposal(false);
      const row = {
        submissionId: s.id,
        fieldKey: "images",
        kind: "png",
        bytes: 1,
        width: 1,
        height: 1,
        description: "x",
      };
      for (const storageName of [
        "../../etc/passwd",
        "a.png",
        `${"a".repeat(32)}.svg`,
        `${"A".repeat(32)}.png`,
      ]) {
        await expect(
          pg.db.insert(submissionFiles).values({ ...row, storageName }),
        ).rejects.toThrow();
      }
      await expect(
        pg.db
          .insert(submissionFiles)
          .values({ ...row, kind: "svg", storageName: `${"a".repeat(32)}.png` }),
      ).rejects.toThrow();
      expect(await pgRows(s.id)).toEqual([]);
    });

    it("two uploads sent from the same page at once: one is taken, the other is told the proposal changed, and its file is not kept", async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const s = await proposal(false);
        const [a, b] = await Promise.all([
          pgUpload(s, "diagram", await png("#111111")),
          pgUpload(s, "diagram", await png("#222222")),
        ]);
        expect([a.status, b.status].sort(), `round ${round}`).toEqual([201, 409]);
        expect((a.status === 409 ? a : b).json).toEqual({ error: "stale", version: s.version + 1 });
        // The field takes one picture, and holds one.
        expect(await pgRows(s.id)).toHaveLength(1);
        await nothingLeftOver();
      }
    });

    it("an upload while the proposal is withdrawn, or its draft deleted: whichever comes first, no picture is left that no proposal holds", async () => {
      for (let round = 0; round < ROUNDS; round++) {
        // Submitted, and withdrawn at the moment a picture is added.
        const made = await proposal(true);
        const sent = await pgCall("POST", `/api/submissions/${made.id}/submit`, {
          version: made.version,
          acceptedAgreements: AGREEMENTS,
        });
        expect(sent.status, JSON.stringify(sent.json)).toBe(200);
        const s = sent.json.submission as Sub;
        const [added, withdrawn] = await Promise.all([
          pgUpload(s, "images", await png()),
          pgCall("POST", `/api/submissions/${s.id}/withdraw`, { version: s.version }),
        ]);
        // One of the two changes stands. Where the picture came first, the withdrawal was made
        // on a version that is gone; where the withdrawal did, the proposal is nobody's to
        // change any more, and the upload is told so (or that its version is gone).
        if (added.status === 201) expect(withdrawn.status, `round ${round}`).toBe(409);
        else {
          expect([403, 409], `round ${round}`).toContain(added.status);
          expect(withdrawn.status, `round ${round}`).toBe(200);
        }
        const rows = await pgRows(s.id);
        expect(rows).toHaveLength(added.status === 201 ? 2 : 1);
        await nothingLeftOver();

        // A draft, deleted at the moment a picture is added.
        const draftOf = await proposal(false);
        const [late, deleted] = await Promise.all([
          pgUpload(draftOf, "images", await png()),
          pgCall("DELETE", `/api/submissions/${draftOf.id}`, { version: draftOf.version }),
        ]);
        if (deleted.status === 204) {
          // The draft went first: the upload finds no proposal, and its file is not kept.
          expect([404, 409]).toContain(late.status);
          expect(await pgRows(draftOf.id)).toEqual([]);
        } else {
          expect([late.status, deleted.status]).toEqual([201, 409]);
          expect(await pgRows(draftOf.id)).toHaveLength(1);
        }
        await nothingLeftOver();
      }
    });

    it("a required picture is removed while the proposal is sent in: never a submitted proposal without it", async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const s = await proposal(true);
        const [diagram] = s.files as [FileView];
        const [removed, sent] = await Promise.all([
          pgCall("DELETE", `/api/submissions/${s.id}/files/${diagram.id}`, { version: s.version }),
          pgCall("POST", `/api/submissions/${s.id}/submit`, {
            version: s.version,
            acceptedAgreements: AGREEMENTS,
          }),
        ]);
        expect([removed.status, sent.status].sort(), `round ${round}`).toEqual([200, 409]);
        const [row] = await pg.db.select().from(submissions).where(eq(submissions.id, s.id));
        const pictures = await pgRows(s.id);
        if (row?.status === "submitted") expect(pictures).toHaveLength(1);
        else expect(pictures).toEqual([]);
      }
    });

    it("the sweep runs beside uploads and twice at once: no file a row names is ever removed", async () => {
      const s = await proposal(false);
      const store = pg.deps.files as FileStore;
      // Within the day a file is kept whether or not a row names it yet: an upload whose row
      // is on its way is safe from a sweep that runs at that moment.
      const soon = new Date(NOW.getTime() + 23 * 60 * 60 * 1000);
      let current = s;
      for (let n = 0; n < 3; n++) {
        const [added] = await Promise.all([
          pgUpload(current, "images", await png()),
          store.sweep(pg.db, soon),
          store.sweep(pg.db, soon),
        ]);
        expect(added.status, JSON.stringify(added.json)).toBe(201);
        current = added.json;
      }
      // And a year on, with their rows written, every picture is still there to be read.
      const far = new Date(NOW.getTime() + 400 * DAY);
      await Promise.all([store.sweep(pg.db, far), store.sweep(pg.db, far)]);
      const rows = await pgRows(s.id);
      expect(rows).toHaveLength(3);
      for (const row of rows) expect(existsSync(join(pgDir, row.storageName))).toBe(true);
    });

    it("a row that a version from before the SHA-256 wrote gets its own when this version starts, and two starts at once write it once: on the Postgres the migration was run by", async () => {
      const s = await proposal(true);
      const store = pg.deps.files as FileStore;
      const [stored] = await pgRows(s.id);
      if (!stored?.sha256 || !stored.smallSha256) throw new Error("no SHA-256 was recorded");
      // The same picture as the version from before leaves it: a row that names the columns
      // it knows, and nothing in the two it does not.
      const name = await store.put("png", await png("#135790"), await webp("#097531"), NOW);
      await pg.db.execute(sql`
        insert into "submission_files"
          ("submission_id", "field_key", "kind", "bytes", "width", "height", "description", "storage_name")
        values (${s.id}, 'images', 'png', 1, 12, 8, 'Stored before', ${name})
      `);
      const before = (await pgRows(s.id)).find((r) => r.storageName === name);
      expect(before).toMatchObject({ sha256: null, smallSha256: null });
      // Whatever else this database holds without one (rows of other runs, whose files are
      // gone) is said and left: nothing is made up for it.
      const [one, two] = await Promise.all([
        recordMissingHashes(pg.db, store),
        recordMissingHashes(pg.db, store),
      ]);
      expect(one.lacking).not.toContain(name);
      expect(two.lacking).not.toContain(name);
      const after = (await pgRows(s.id)).find((r) => r.storageName === name);
      const sum = (file: string) =>
        createHash("sha256")
          .update(readFileSync(join(pgDir, file)))
          .digest("hex");
      expect(after).toMatchObject({ sha256: sum(name), smallSha256: sum(smallNameOf(name)) });
      // The picture this version stored keeps what was recorded when it was stored.
      expect((await pgRows(s.id)).find((r) => r.id === stored.id)).toMatchObject({
        sha256: stored.sha256,
        smallSha256: stored.smallSha256,
      });
      expect(await recordMissingHashes(pg.db, store)).toMatchObject({ recorded: 0 });
    });
  },
);
