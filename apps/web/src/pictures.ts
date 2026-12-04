import { FILES, type FileKind, megabytes } from "@elochair/schema/pure";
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
 * `signIn`: nobody is signed in any more, and the field puts the sign-in form under the
 * sentence.
 */
export type PictureRefusal = {
  at: "file" | "description";
  key: MessageKey;
  vars?: Record<string, string | number>;
  signIn?: true;
};

/**
 * How long a description is, as the server counts it: what is left once the spaces at its
 * ends are gone.
 */
export const descriptionLength = (description: string): number => description.trim().length;

/**
 * The size of a picture's small copy on the page: the picture's shape, within
 * FILES.smallEdge. Its place is kept by these numbers while it loads.
 */
export function smallSize(file: { width: number; height: number }): {
  width: number;
  height: number;
} {
  const scale = Math.min(1, FILES.smallEdge / Math.max(file.width, file.height, 1));
  return {
    width: Math.max(1, Math.round(file.width * scale)),
    height: Math.max(1, Math.round(file.height * scale)),
  };
}

/** A description short enough to stand inside a question: its beginning, and "…" if cut. */
export function shortened(description: string, most = 80): string {
  const letters = Array.from(description.trim());
  return letters.length <= most
    ? letters.join("")
    : `${letters.slice(0, most).join("").trimEnd()}…`;
}

/**
 * What the page can tell before anything is sent: no file chosen, a file over the field's
 * limit, no description, a description that is too long (said with by how much: nothing
 * that was typed or pasted is cut to make it fit). The server decides everything else, and
 * these again.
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
  const count = descriptionLength(description);
  if (count > FILES.descriptionChars) {
    return {
      at: "description",
      key: "filesTooLong",
      vars: { count, over: count - FILES.descriptionChars },
    };
  }
  return null;
}

/**
 * The codes the server refuses a picture with, in the order the route asks its questions
 * (routes/files.ts, and app.ts before it), each with its sentence: what happened, and what to
 * do about it.
 */
const BY_CODE: Record<string, PictureRefusal> = {
  bad_origin: { at: "file", key: "filesPageOld" },
  octet_stream_required: { at: "file", key: "filesPageOld" },
  unauthenticated: { at: "file", key: "filesSignedOut", signIn: true },
  agents_read_only: { at: "file", key: "filesNotYours" },
  not_found: { at: "file", key: "filesGone" },
  forbidden: { at: "file", key: "filesNotYours" },
  internal: { at: "file", key: "filesFailed" },
  daily_limit: { at: "file", key: "filesDailyLimit" },
  too_slow: { at: "file", key: "filesTooSlow" },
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

/** Where the server gave no code of its own (a proxy answered in its place): by the status. */
const BY_STATUS: Record<number, PictureRefusal> = {
  // What the page sent is not what the server takes: the page is older than the server.
  400: { at: "file", key: "filesPageOld" },
  401: { at: "file", key: "filesSignedOut", signIn: true },
  403: { at: "file", key: "filesNotYours" },
  404: { at: "file", key: "filesGone" },
  408: { at: "file", key: "filesSlow" },
  // A body over the limit of a server in front of the app, with a page of its own for an
  // answer: the file never reached the app. The page says that, and never the field's own
  // limit, which the file may be well within (the app's own refusal comes with its code,
  // `too_large`, and is the one that names the field's limit).
  413: { at: "file", key: "filesBeforeSite" },
  415: { at: "file", key: "filesPageOld" },
  // A submitted proposal that the change would leave incomplete: the form says with what.
  422: { at: "file", key: "filesWouldBreak" },
  429: { at: "file", key: "filesRateLimited" },
  502: { at: "file", key: "filesUnreachable" },
  503: { at: "file", key: "filesBusy" },
  504: { at: "file", key: "filesUnreachable" },
};

/**
 * What to say of a refused upload or removal: never "something went wrong" where the server
 * said what did. By the server's code where it gave one; by the status where a proxy in front
 * of the app answered in its place; and for whatever is left, that the fault is the site's.
 */
export function refusalOfUpload(res: Extract<ApiResult<unknown>, { ok: false }>): PictureRefusal {
  // Nothing answered at all: the request did not get there, or its answer did not get back.
  if (res.status === 0) return { at: "file", key: "filesNoConnection" };
  // The description is the one thing an upload says that the server checks as text.
  if (res.status === 400 && res.issues.some((i) => i.path === "description")) {
    return { at: "description", key: "filesDescriptionRefused" };
  }
  return BY_CODE[res.error] ?? BY_STATUS[res.status] ?? { at: "file", key: "filesFailed" };
}
