import { FILES, MEGABYTE } from "@elochair/schema/pure";
import { describe, expect, it } from "vitest";
import { isMessageKey, LANGS, translate } from "./i18n";
import { fileSizeText, kindsText, refusalOfChoice, refusalOfUpload } from "./pictures";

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
});

describe("what the page says of a refused upload", () => {
  /** Every code the server refuses a picture with (routes/files.ts). */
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
    // A body over the proxy's own limit: its page, and no code of the app's.
    expect(refusalOfUpload(refused(413, "error")).key).toBe("filesTooLarge");
    expect(refusalOfUpload(refused(429, "error")).key).toBe("filesRateLimited");
    expect(refusalOfUpload(refused(503, "error")).key).toBe("filesBusy");
    expect(refusalOfUpload(refused(0, "network")).key).toBe("verifyNetwork");
    expect(refusalOfUpload(refused(500, "internal")).key).toBe("errorGeneric");
    expect(refusalOfUpload(refused(403, "forbidden")).key).toBe("errorGeneric");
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
    ];
    for (const lang of LANGS) {
      for (const key of keys) {
        const said = t(lang)(key, { ...VARS, count: 2 });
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
