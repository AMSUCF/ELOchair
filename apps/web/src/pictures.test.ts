import { FILES, MEGABYTE } from "@elochair/schema/pure";
import { describe, expect, it } from "vitest";
import { isMessageKey, LANGS, translate } from "./i18n";
import {
  descriptionLength,
  fileSizeText,
  kindsText,
  refusalOfChoice,
  refusalOfUpload,
  shortened,
  smallSize,
} from "./pictures";

const t =
  (lang: (typeof LANGS)[number]) => (key: string, vars?: Record<string, string | number>) => {
    if (!isMessageKey(key)) throw new Error(`no message ${key}`);
    return translate(lang, key, vars);
  };
const refused = (status: number, error: string, issues: { path: string; code: string }[] = []) =>
  ({ ok: false, status, error, issues, body: null }) as const;

/** What the field hands every sentence: its own limits, and the app's. */
const VARS = {
  kinds: "JPEG, PNG or WebP",
  megabytes: 10,
  max: 3,
  megapixels: FILES.maxPixels / 1_000_000,
  maxFiles: FILES.maxFilesPerProposal,
  maxMegabytes: FILES.maxProposalMegabytes,
  characters: FILES.descriptionChars,
  minutes: FILES.windowMinutes,
  dailyMegabytes: FILES.megabytesStoredPerDay,
  email: "call@example.org",
};

describe("the words for a picture", () => {
  it("names the kinds a field takes, in each language", () => {
    expect(kindsText(t("en"), ["jpeg", "png", "webp"])).toBe("JPEG, PNG or WebP");
    expect(kindsText(t("es"), ["jpeg", "png", "webp"])).toBe("JPEG, PNG o WebP");
    expect(kindsText(t("pt"), ["png", "jpeg"])).toBe("PNG ou JPEG");
    expect(kindsText(t("en"), ["webp"])).toBe("WebP");
  });

  it("says a size in megabytes, or in kilobytes where it is under a tenth of one", () => {
    expect(fileSizeText(t("en"), "en", 1_572_864)).toBe("1.5 MB");
    expect(fileSizeText(t("es"), "es", 1_572_864)).toBe("1,5 MB");
    expect(fileSizeText(t("en"), "en", 10 * MEGABYTE)).toBe("10 MB");
    expect(fileSizeText(t("en"), "en", 15_360)).toBe("15 KB");
    expect(fileSizeText(t("en"), "en", 12)).toBe("1 KB");
  });
});

describe("what the page says before anything is sent", () => {
  const picture = { size: 2 * MEGABYTE };

  it("asks for a picture, then holds it to the field's size, then asks what it shows", () => {
    expect(refusalOfChoice(null, "A plan", MEGABYTE, "en")).toEqual({
      at: "file",
      key: "filesNeedFile",
    });
    expect(refusalOfChoice(picture, "A plan", MEGABYTE, "en")).toEqual({
      at: "file",
      key: "filesTooLargeSize",
      vars: { size: "2" },
    });
    expect(refusalOfChoice(picture, "   ", 10 * MEGABYTE, "en")).toEqual({
      at: "description",
      key: "filesNeedDescription",
    });
    expect(refusalOfChoice(picture, "A plan", 10 * MEGABYTE, "en")).toBeNull();
    // Exactly at the limit is within it.
    expect(refusalOfChoice({ size: MEGABYTE }, "A plan", MEGABYTE, "en")).toBeNull();
  });

  it("holds what the picture shows to its length, and says by how much it is over: nothing is cut to fit", () => {
    const most = "x".repeat(FILES.descriptionChars);
    expect(refusalOfChoice(picture, most, 10 * MEGABYTE, "en")).toBeNull();
    // Counted as the server counts: the spaces at the two ends are not part of it.
    expect(descriptionLength(`  ${most}  `)).toBe(FILES.descriptionChars);
    expect(refusalOfChoice(picture, `  ${most}  `, 10 * MEGABYTE, "en")).toBeNull();
    expect(refusalOfChoice(picture, `${most}${"y".repeat(20)}`, 10 * MEGABYTE, "en")).toEqual({
      at: "description",
      key: "filesTooLong",
      vars: { count: FILES.descriptionChars + 20, over: 20 },
    });
    for (const lang of LANGS) {
      const said = t(lang)("filesTooLong", { ...VARS, count: 520, over: 20 });
      expect(said).toContain("20");
      expect(said).toContain("520");
      expect(said).toContain(String(FILES.descriptionChars));
      expect(said).not.toMatch(/[{}]/);
    }
  });

  it("names a picture in a question by what it shows, cut short where that is long", () => {
    expect(shortened("  A plan of the room.  ")).toBe("A plan of the room.");
    const long = `${"A plan of the room, with every chair. ".repeat(6)}`;
    const cut = shortened(long);
    expect(Array.from(cut)).toHaveLength(81);
    expect(cut.endsWith("…")).toBe(true);
    expect(long.startsWith(cut.slice(0, -1))).toBe(true);
    // Never through the middle of a character that is two code units long.
    expect(shortened("😀".repeat(100), 3)).toBe("😀😀😀…");
    for (const lang of LANGS) {
      expect(t(lang)("filesRemoveConfirm", { says: "A plan of the room." })).toContain(
        "A plan of the room.",
      );
    }
  });

  it("gives a picture's small copy the picture's shape, within the small size", () => {
    expect(smallSize({ width: 2560, height: 1280 })).toEqual({ width: 480, height: 240 });
    expect(smallSize({ width: 1000, height: 1600 })).toEqual({ width: 300, height: 480 });
    expect(smallSize({ width: 64, height: 40 })).toEqual({ width: 64, height: 40 });
  });
});

describe("what the page says of a refused upload", () => {
  /**
   * Every code the server refuses an upload with, in the order the route asks its questions
   * (app.ts, then routes/files.ts), each with the status it comes with.
   */
  const REFUSALS: [number, string, string][] = [
    [403, "bad_origin", "filesPageOld"],
    [415, "octet_stream_required", "filesPageOld"],
    [401, "unauthenticated", "filesSignedOut"],
    [403, "agents_read_only", "filesNotYours"],
    [429, "rate_limited", "filesRateLimited"],
    [404, "not_found", "filesGone"],
    [400, "invalid", "filesPageOld"],
    [403, "forbidden", "filesNotYours"],
    [409, "call_closed", "editClosed"],
    [422, "field_full", "filesFieldFull"],
    [422, "proposal_full", "filesProposalFull"],
    [503, "busy", "filesBusy"],
    [429, "daily_limit", "filesDailyLimit"],
    [503, "files_unavailable", "filesUnavailable"],
    [413, "too_large", "filesTooLarge"],
    [408, "upload_timeout", "filesSlow"],
    [400, "empty_file", "filesEmpty"],
    [400, "upload_interrupted", "filesSlow"],
    [422, "not_an_image", "filesNotPicture"],
    [422, "kind_not_accepted", "filesKindNotTaken"],
    [422, "too_many_pixels", "filesTooManyPixels"],
    [422, "animated", "filesAnimated"],
    [422, "too_slow", "filesTooSlow"],
    [422, "invalid", "filesWouldBreak"],
    [500, "internal", "filesFailed"],
  ];

  it('has a plain sentence for every refusal the upload route can give, in every language: never "something went wrong" where the server said what did', () => {
    const generic = LANGS.map((lang) => t(lang)("errorGeneric"));
    for (const [status, code, key] of REFUSALS) {
      const refusal = refusalOfUpload(refused(status, code));
      expect([status, code, refusal.key]).toEqual([status, code, key]);
      for (const lang of LANGS) {
        const said = t(lang)(refusal.key, { ...VARS, ...refusal.vars });
        expect(said, `${code} in ${lang}`).not.toMatch(/[{}]/);
        expect(generic).not.toContain(said);
        // What happened, and what to do: more than a word or two.
        expect(said.length, `${code} in ${lang}`).toBeGreaterThan(15);
      }
    }
    // A session that ended is the one refusal that puts the sign-in form under its sentence.
    expect(
      REFUSALS.filter(([status, code]) => refusalOfUpload(refused(status, code)).signIn),
    ).toEqual([[401, "unauthenticated", "filesSignedOut"]]);
    expect(refusalOfUpload(refused(401, "error")).signIn).toBe(true);
  });

  const CODES = [
    "too_large",
    "not_an_image",
    "kind_not_accepted",
    "too_many_pixels",
    "animated",
    "empty_file",
    "field_full",
    "proposal_full",
    "upload_timeout",
    "upload_interrupted",
    "rate_limited",
    "busy",
    "files_unavailable",
    "call_closed",
  ];

  it("has a sentence of its own for every code, in every language, with nothing left unfilled", () => {
    for (const code of CODES) {
      const refusal = refusalOfUpload(refused(422, code));
      expect([code, refusal.key]).not.toEqual([code, "errorGeneric"]);
      expect(refusal.at).toBe("file");
      for (const lang of LANGS) {
        const said = t(lang)(refusal.key, { ...VARS, ...refusal.vars });
        expect([code, lang, said]).not.toEqual([code, lang, refusal.key]);
        expect(said, `${code} in ${lang}`).not.toMatch(/[{}]/);
      }
    }
    expect(refusalOfUpload(refused(422, "not_an_image")).key).toBe("filesNotPicture");
    expect(refusalOfUpload(refused(422, "animated")).key).toBe("filesAnimated");
  });

  it("puts a refused description at the description", () => {
    expect(
      refusalOfUpload(refused(400, "invalid", [{ path: "description", code: "invalid" }])),
    ).toEqual({ at: "description", key: "filesDescriptionRefused" });
  });

  it("goes by the status where a proxy answered in the app's place, or nothing answered", () => {
    // A body over the limit of a server in front of the app: its page, and no code of the
    // app's. The file never reached the app, and the page says that: it said "A picture here
    // can be 10 MB at most" of a picture of 2 MB (the live pass of 2026-12-04).
    expect(refusalOfUpload(refused(413, "error"))).toEqual({ at: "file", key: "filesBeforeSite" });
    for (const lang of ["en", "es", "pt"] as const) {
      const said = translate(lang, "filesBeforeSite", { email: "meeting@example.org" });
      expect(said).toContain("meeting@example.org");
      expect(said).not.toMatch(/MB|[{}]/);
    }
    // The app's own refusal comes with its code, and is the one that names the field's limit.
    expect(refusalOfUpload(refused(413, "too_large")).key).toBe("filesTooLarge");
    // A site that does not answer through the server in front of it: said as that.
    expect(refusalOfUpload(refused(502, "error")).key).toBe("filesUnreachable");
    expect(refusalOfUpload(refused(504, "error")).key).toBe("filesUnreachable");
    expect(refusalOfUpload(refused(429, "error")).key).toBe("filesRateLimited");
    expect(refusalOfUpload(refused(503, "error")).key).toBe("filesBusy");
    expect(refusalOfUpload(refused(0, "network")).key).toBe("filesNoConnection");
    for (const [status, key] of [
      [401, "filesSignedOut"],
      [403, "filesNotYours"],
      [404, "filesGone"],
      [408, "filesSlow"],
      [415, "filesPageOld"],
      [502, "filesUnreachable"],
      [504, "filesUnreachable"],
      // Whatever is left is the site's fault, and is said to be.
      [500, "filesFailed"],
      [418, "filesFailed"],
    ] as const) {
      expect([status, refusalOfUpload(refused(status, "error")).key]).toEqual([status, key]);
    }
  });

  it("the three sentences about who sees a picture, and the rest of the field's words, are whole in every language", () => {
    const keys = [
      "filesLimitOne",
      "filesLimitMany",
      "filesGuideAll",
      "filesGuideNotReviewers",
      "filesGuideAnonymized",
      "filesNone",
      "filesCount",
      "filesFull",
      "filesFullOne",
      "filesChoose",
      "filesDescribe",
      "filesDescribeHelp",
      "filesAdd",
      "filesSending",
      "filesAdded",
      "filesRemove",
      "filesRemoveConfirm",
      "filesRemoved",
      "filesRequiredKept",
      "filesStale",
      "filesSave",
      "filesNeedFile",
      "filesNeedDescription",
      "filesDescriptionRefused",
      "filesShowLarge",
      "filesShowSmall",
      "filesLength",
      "filesDescriptionKept",
      "filesSignedInAgain",
      "issue_file_kind_not_taken",
      "issue_file_too_large",
      "issueLabel_file_kind_not_taken",
      "issueLabel_file_too_large",
      "issue_settings_reviewers_assigned_field",
    ];
    for (const lang of LANGS) {
      for (const key of keys) {
        const said = t(lang)(key, { ...VARS, count: 2, says: "A plan", over: 1 });
        expect(said, `${key} in ${lang}`).not.toMatch(/[{}]/);
        expect(said.length, `${key} in ${lang}`).toBeGreaterThan(3);
      }
      // One sentence each: it ends once.
      for (const key of ["filesGuideAll", "filesGuideNotReviewers", "filesGuideAnonymized"]) {
        expect(t(lang)(key).match(/[.!?](\s|$)/g)?.length, `${key} in ${lang}`).toBe(1);
      }
    }
  });
});
