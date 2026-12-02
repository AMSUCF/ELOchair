import { type FileKind, megabytes } from "@elochair/schema/pure";
import type { ApiResult } from "./api";
import type { MessageKey } from "./i18n";

/*
 * Pictures on a proposal (spec 05, §1.5): the words for a size and for the kinds a field
 * takes, and what the page says when a picture is not taken. No React here, so that each
 * refusal the server can give has a sentence of its own, and a test that says which.
 */

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

const NAMES: Record<FileKind, string> = { jpeg: "JPEG", png: "PNG", webp: "WebP" };

/** The kinds a field takes, in a phrase: "JPEG", "JPEG or PNG", "JPEG, PNG or WebP". */
export function kindsText(t: T, accept: readonly FileKind[]): string {
  const [a, b, c] = accept.map((kind) => NAMES[kind]);
  if (a && b && c) return t("filesKinds3", { a, b, c });
  if (a && b) return t("filesKinds2", { a, b });
  return a ?? "";
}

/** A size as people say one: megabytes with a decimal, or whole kilobytes under a tenth of one. */
export function fileSizeText(t: T, lang: string, bytes: number): string {
  const mb = megabytes(bytes);
  if (mb >= 0.1) {
    return t("filesSizeMB", {
      size: new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(mb),
    });
  }
  return t("filesSizeKB", { size: Math.max(1, Math.round(bytes / 1024)) });
}

/**
 * Why a picture was not taken: the sentence for it, what the sentence names beyond the
 * field's own limits, and which of the two controls it is about (the file, or what it shows).
 */
export type PictureRefusal = {
  at: "file" | "description";
  key: MessageKey;
  vars?: Record<string, string | number>;
};

/**
 * What the page can tell before anything is sent: no file chosen, a file over the field's
 * limit, no description. The server decides everything else, and these again.
 */
export function refusalOfChoice(
  file: { size: number } | null,
  description: string,
  maxBytes: number,
  lang: string,
): PictureRefusal | null {
  if (!file) return { at: "file", key: "filesNeedFile" };
  if (file.size > maxBytes) {
    const size = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(
      megabytes(file.size),
    );
    return { at: "file", key: "filesTooLargeSize", vars: { size } };
  }
  if (!description.trim()) return { at: "description", key: "filesNeedDescription" };
  return null;
}

/** The codes the server refuses a picture with (routes/files.ts), each with its sentence. */
const BY_CODE: Record<string, PictureRefusal> = {
  too_large: { at: "file", key: "filesTooLarge" },
  not_an_image: { at: "file", key: "filesNotPicture" },
  kind_not_accepted: { at: "file", key: "filesKindNotTaken" },
  too_many_pixels: { at: "file", key: "filesTooManyPixels" },
  animated: { at: "file", key: "filesAnimated" },
  empty_file: { at: "file", key: "filesEmpty" },
  field_full: { at: "file", key: "filesFieldFull" },
  proposal_full: { at: "file", key: "filesProposalFull" },
  upload_timeout: { at: "file", key: "filesSlow" },
  upload_interrupted: { at: "file", key: "filesSlow" },
  rate_limited: { at: "file", key: "filesRateLimited" },
  busy: { at: "file", key: "filesBusy" },
  files_unavailable: { at: "file", key: "filesUnavailable" },
  call_closed: { at: "file", key: "editClosed" },
};

/**
 * What to say of a refused upload or removal. By the server's code where it gave one; by the
 * status where a proxy in front of the app answered in its place (a body over its limit is
 * 413 from it, with a page of its own for a body).
 */
export function refusalOfUpload(res: Extract<ApiResult<unknown>, { ok: false }>): PictureRefusal {
  if (res.status === 0) return { at: "file", key: "verifyNetwork" };
  const known = BY_CODE[res.error];
  if (known) return known;
  // The description is the one thing an upload says that the server checks as text.
  if (res.status === 400 && res.issues.some((i) => i.path === "description")) {
    return { at: "description", key: "filesDescriptionRefused" };
  }
  if (res.status === 413) return { at: "file", key: "filesTooLarge" };
  if (res.status === 429) return { at: "file", key: "filesRateLimited" };
  if (res.status === 503) return { at: "file", key: "filesBusy" };
  return { at: "file", key: "errorGeneric" };
}
