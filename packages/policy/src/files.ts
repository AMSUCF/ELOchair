import { type FileKind, fileCountsByField, findType, type SubmissionFile } from "@elochair/schema";
import { type Access, type SubmissionContext, submissionAccess } from "./access";
import type { Viewer } from "./viewer";

/*
 * Who is given a proposal's files (spec 05, §1.5): the pictures under the files fields of its
 * format. One decision, for every projection that mentions files and for the route that hands
 * out a file: a file is sent only where shownFiles() lists it for whoever asks.
 *
 * - The proposal's people (its owner, whoever confirmed, whoever is invited) and its chairs:
 *   every file, with its description.
 * - Its reviewers, as their committee's review allows. Under anonymized review a files field
 *   that is identifying gives them nothing: no file, no description, and no number of files
 *   either, as an identifying answer that is typed gives them nothing. A files field is
 *   identifying unless the configuration says it is not. Where names are shown, every file.
 * - The public: nothing, also once the proposal is published. A files field cannot be marked
 *   public in this version, and nothing here would heed it.
 * - An agent, whatever its tier and whoever it acts for: a number of files for each field its
 *   owner would be given, never a file, a file's id or a description. An agent of tier M that
 *   reads a published proposal as the public does gets no number either.
 */

/** A file as a person who may see it is given it. The file itself is fetched by its id. */
export type FileView = {
  id: string;
  /** The files field it answers. */
  fieldKey: string;
  kind: FileKind;
  bytes: number;
  width: number;
  height: number;
  /** What the picture shows: its text alternative. */
  description: string;
};

/**
 * The files fields of the proposal's format whose answers an access level is given, by key.
 * The reviewer's rule is the rule for every answer (projections.ts, fieldsWhere): under
 * anonymized review, only what is not identifying.
 */
function fileFieldsFor(access: Access, ctx: SubmissionContext): string[] {
  const fields = (findType(ctx.config, ctx.submission.typeKey)?.fields ?? []).filter(
    (f) => f.kind === "files",
  );
  switch (access) {
    case "none":
    case "public":
    case "public_metadata":
      return [];
    case "reviewer_double":
      return fields.filter((f) => !f.identifying).map((f) => f.key);
    case "reviewer_single":
    case "reviewer_open":
    case "metadata":
    case "metadata_own":
    case "submitter":
    case "invitee":
    case "chair":
      return fields.map((f) => f.key);
  }
}

const inOrder = (files: readonly SubmissionFile[]) =>
  [...files].sort((a, b) => a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id));

/**
 * What an access level is given of a proposal's files: the files themselves for a person, and
 * numbers for an agent. Nothing at all (neither key) where the access is given no files field:
 * so a view of a proposal whose format asks for no files is what it always was.
 */
export function filesGiven(
  access: Access,
  ctx: SubmissionContext,
  to: { agent: boolean },
): { files?: FileView[]; fileCounts?: Record<string, number> } {
  const keys = new Set(fileFieldsFor(access, ctx));
  if (keys.size === 0) return {};
  const given = inOrder(ctx.submission.files ?? []).filter((f) => keys.has(f.fieldKey));
  // An agent, and the metadata view (which only an agent is given): numbers, by the keys of
  // the configuration, never a key someone wrote.
  if (to.agent || access === "metadata" || access === "metadata_own") {
    return {
      fileCounts: fileCountsByField(
        [...keys].map((key) => ({ key, kind: "files" })),
        given,
      ),
    };
  }
  return {
    files: given.map((f) => ({
      id: f.id,
      fieldKey: f.fieldKey,
      kind: f.kind,
      bytes: f.bytes,
      width: f.width,
      height: f.height,
      description: f.description,
    })),
  };
}

/** The files a viewer is shown of a proposal, in the order they were added. */
export function shownFiles(viewer: Viewer, ctx: SubmissionContext): FileView[] {
  const given = filesGiven(submissionAccess(viewer, ctx), ctx, { agent: viewer.kind === "agent" });
  return given.files ?? [];
}

/**
 * Whether a viewer may be sent one file of a proposal: only where it is among the files that
 * viewer is shown. The route that hands out a file asks this and nothing else, so that it can
 * never send what no page of theirs lists. No agent passes, and nobody who is not signed in.
 */
export function mayReadFile(viewer: Viewer, ctx: SubmissionContext, fileId: string): boolean {
  if (viewer.kind !== "person") return false;
  return shownFiles(viewer, ctx).some((f) => f.id === fileId);
}
