import type { ChairSubmission } from "@elochair/policy";
import {
  type ConferenceConfig,
  type CustomField,
  ELMS_WORK_FIELDS,
  findType,
  relatorTerm,
  type SubmissionStatus,
  type TermSource,
  termKey,
  type WorkTerm,
  withWorkMetadata,
  workTerms,
} from "@elochair/schema";
import { audit } from "../audit";
import { toCsv } from "../csv";
import type { Db } from "../db/client";
import {
  conferenceAddresses,
  getConference,
  loadSentReviews,
  loadSubmissionRecords,
  lockAddresses,
  lockConference,
  writeConfig,
} from "../repo";
import { everAssigned } from "./assignments";
import { NOBODY } from "./practice";
import { reviewConfig } from "./settings";

/*
 * "Works for The NEXT" (spec 08, §3): what the artists of the formats that ask said of their
 * works and of themselves, under ELMS's own field names, for the archive to take without
 * anyone typing it again. Built from what a chair is given of each proposal (ChairSubmission,
 * packages/policy), and from nothing else: a proposal a chair may not see is not in it.
 */

export type WhichWorks = "all" | "accepted";

/** Sent in, and still standing: neither a draft nor withdrawn. */
const STANDING: readonly SubmissionStatus[] = [
  "submitted",
  "accepted",
  "waitlisted",
  "rejected",
  "confirmed",
  "published",
];
const ACCEPTED: readonly SubmissionStatus[] = ["accepted", "confirmed", "published"];

/** The questions of a format that answer an ELMS field: its block "About the work". */
const blockOf = (config: ConferenceConfig, typeKey: string): CustomField[] =>
  (findType(config, typeKey)?.fields ?? []).filter((f) => f.elms);

/** The formats of a conference that ask about the work in the archive's terms. */
export const workFormats = (config: ConferenceConfig): string[] =>
  config.submissionTypes.filter((t) => t.fields.some((f) => f.elms)).map((t) => t.key);

/** The proposals an export holds: of those formats, sent in; all, or the accepted ones. */
export function worksIn(
  config: ConferenceConfig,
  proposals: readonly ChairSubmission[],
  which: WhichWorks,
): ChairSubmission[] {
  const formats = new Set(workFormats(config));
  const statuses = which === "accepted" ? ACCEPTED : STANDING;
  return proposals.filter((p) => formats.has(p.typeKey) && statuses.includes(p.status));
}

const REGIONS = new Intl.DisplayNames(["en"], { type: "region" });
/** A country as a record names it: in English ("Colombia"). */
const countryName = (code: string | null): string => {
  if (!code) return "";
  try {
    return REGIONS.of(code) ?? code;
  } catch {
    return code;
  }
};
const ENTITY_TYPES = { person: "Individual", group: "Group" } as const;

export type WorkEntity = {
  "Entity Name": string;
  "Entity Type": string;
  "Entity Country of Origin": string;
  "Role Pseudonym": string;
  "Primary Role": boolean;
  roles: { Role: string; "Role Abbreviation": string }[];
};

/** One work as it is exported: ELMS's field names as keys. */
export type Work = {
  /** Three of ours, which ELMS has no field for: where the work is here. */
  Proposal: string;
  Format: string;
  Status: string;
  Title: string;
  "Work Description": string;
  /** Each ELMS field of the block that the format asks: the terms given, each with its source. */
  version: Record<string, WorkTerm[]>;
  entities: WorkEntity[];
};

export function workOf(config: ConferenceConfig, p: ChairSubmission): Work {
  const version: Record<string, WorkTerm[]> = {};
  for (const field of blockOf(config, p.typeKey)) {
    if (field.elms) version[field.elms] = workTerms(field, p.fields[field.key]);
  }
  return {
    Proposal: p.id,
    Format: p.typeKey,
    Status: p.status,
    Title: p.title,
    "Work Description": p.abstract,
    version,
    entities: p.contributors
      .filter((c) => c.status !== "declined")
      .map((c) => ({
        "Entity Name": c.displayName ?? "",
        "Entity Type": c.entity?.type ? ENTITY_TYPES[c.entity.type] : "",
        "Entity Country of Origin": countryName(c.entity?.country ?? null),
        "Role Pseudonym": c.entity?.creditedAs ?? "",
        "Primary Role": c.entity?.primary === true,
        roles: (c.entity?.relators ?? []).map((code) => ({
          Role: relatorTerm(code) ?? code,
          "Role Abbreviation": code,
        })),
      })),
  };
}

/** The ELMS fields that take what is typed (an open question, in any format that asks). */
function openFields(config: ConferenceConfig): Set<string> {
  const open = new Set<string>();
  for (const type of config.submissionTypes) {
    for (const f of type.fields) if (f.elms && f.open) open.add(f.elms);
  }
  return open;
}

export const OWN_TERMS = " (artist's own terms)";

/**
 * The export as CSV: one row for each role of each entity of each work (ELMS's "entity
 * role"), the work's columns repeated; an entity with no role, and a work with nobody on
 * it, each have one row. A field of several terms is one cell, "; " between the terms; each
 * open field has a second column with the terms that are in no list.
 */
export function worksCsv(config: ConferenceConfig, works: readonly Work[]): string {
  const open = openFields(config);
  const columns = ELMS_WORK_FIELDS.flatMap((elms) =>
    open.has(elms) ? [elms, `${elms}${OWN_TERMS}`] : [elms],
  );
  const header = [
    "Proposal",
    "Format",
    "Status",
    "Title",
    "Work Description",
    ...columns,
    "Entity Name",
    "Entity Type",
    "Entity Country of Origin",
    "Role",
    "Role Abbreviation",
    "Primary Role",
    "Role Pseudonym",
  ];
  const cell = (terms: WorkTerm[] | undefined, only?: TermSource) =>
    (terms ?? [])
      .filter((t) => !only || t.source === only)
      .map((t) => t.term)
      .join("; ");
  const rows: unknown[][] = [];
  for (const work of works) {
    const about = [
      work.Proposal,
      work.Format,
      work.Status,
      work.Title,
      work["Work Description"],
      ...ELMS_WORK_FIELDS.flatMap((elms) =>
        open.has(elms)
          ? [cell(work.version[elms]), cell(work.version[elms], "own")]
          : [cell(work.version[elms])],
      ),
    ];
    const entities = work.entities.length > 0 ? work.entities : [null];
    for (const entity of entities) {
      const roles = entity && entity.roles.length > 0 ? entity.roles : [null];
      for (const role of roles) {
        rows.push([
          ...about,
          entity?.["Entity Name"] ?? "",
          entity?.["Entity Type"] ?? "",
          entity?.["Entity Country of Origin"] ?? "",
          role?.Role ?? "",
          role?.["Role Abbreviation"] ?? "",
          entity ? (entity["Primary Role"] ? "yes" : "no") : "",
          entity?.["Role Pseudonym"] ?? "",
        ]);
      }
    }
  }
  return toCsv(header, rows);
}

/**
 * The terms people typed that are in no list (spec 08, §3), by ELMS field: each with how many
 * works have it, compared without regard to case, and shown in the spelling most of those
 * works have (of two as common, the first in the alphabet). Most used first.
 */
export function termsToReconcile(
  works: readonly Work[],
): { elms: string; terms: { term: string; works: number }[] }[] {
  const byField = new Map<string, Map<string, Map<string, number>>>();
  for (const work of works) {
    for (const [elms, terms] of Object.entries(work.version)) {
      for (const t of terms) {
        if (t.source !== "own" || !ELMS_OPEN_FIELDS.has(elms)) continue;
        const field = byField.get(elms) ?? new Map<string, Map<string, number>>();
        const spellings = field.get(termKey(t.term)) ?? new Map<string, number>();
        spellings.set(t.term, (spellings.get(t.term) ?? 0) + 1);
        field.set(termKey(t.term), spellings);
        byField.set(elms, field);
      }
    }
  }
  return ELMS_WORK_FIELDS.filter((elms) => byField.has(elms)).map((elms) => ({
    elms,
    terms: [...(byField.get(elms)?.values() ?? [])]
      .map((spellings) => {
        const written = [...spellings].sort(([a, n], [b, m]) => m - n || a.localeCompare(b, "en"));
        return {
          term: written[0]?.[0] ?? "",
          works: written.reduce((sum, [, n]) => sum + n, 0),
        };
      })
      .sort((a, b) => b.works - a.works || a.term.localeCompare(b.term, "en")),
  }));
}

/** The ELMS fields whose values are terms someone may type (never a year or a notice). */
const ELMS_OPEN_FIELDS = new Set([
  "Original Publication Type",
  "Software Dependency(ies)",
  "Authoring Platforms",
  "Hardware Dependencies",
  "Peripheral Dependencies",
  "Computer Languages",
  "Sensory Modalities",
  "Language(s)",
]);

/** Why nothing was added, in words for whoever ran the command. Nothing was changed. */
export class NotAdded extends Error {}

/**
 * Give a stored conference the block "About the work" and the roles on some of its formats
 * (spec 08, §4; the `add-work-metadata` command). Each question the format does not have
 * yet is added, the list of roles is given where there is none, and nothing else of the
 * conference is touched. Under every check a settings save is held to; one transaction.
 */
export async function addWorkMetadata(
  db: Db,
  slug: string,
  formats: readonly string[],
  opts: { now: Date; by: string },
): Promise<{ format: string; fields: string[]; restored: string[]; roles: boolean }[]> {
  return db.transaction(async (txRaw) => {
    const tx = txRaw as unknown as Db;
    const found = await getConference(tx, slug);
    if (!found) throw new NotAdded(`no conference "${slug}"`);
    // Before the conference's row: the one lock order (repo.ts).
    if (found.config.aliases.length > 0) await lockAddresses(tx);
    const stored = await lockConference(tx, found.id);
    if (!stored) throw new NotAdded(`no conference "${slug}"`);
    const { config, added, missing } = withWorkMetadata(stored.config, formats);
    if (missing.length > 0) {
      throw new NotAdded(
        `${slug} has no format ${missing.map((key) => `"${key}"`).join(", ")}; its formats: ${stored.config.submissionTypes
          .map((t) => t.key)
          .join(", ")}. Nothing was changed.`,
      );
    }
    const { review, next } = reviewConfig({
      viewer: NOBODY,
      conference: stored,
      records: await loadSubmissionRecords(tx, stored),
      everAssigned: await everAssigned(tx, stored.id),
      sentReviews: await loadSentReviews(tx, stored.id),
      input: config,
      base: null,
      now: opts.now,
      addresses: await conferenceAddresses(tx),
    });
    if (!next || review.issues.length > 0 || review.blocked) {
      throw new NotAdded(
        [
          `${slug} was not changed: with the questions added, its configuration would not be one a settings save takes.`,
          ...review.issues.map((i) => `  ${i.path}: ${i.message} (${i.code})`),
          ...(review.blocked
            ? [`  ${review.blocked.count} proposals that were sent would get a problem.`]
            : []),
        ].join("\n"),
      );
    }
    if (review.changes.length === 0) return added;
    await writeConfig(tx, stored.id, next, opts.now);
    await audit(tx, "system", {
      action: "conference.work_metadata_added",
      conferenceId: stored.id,
      targetType: "conference",
      targetId: stored.id,
      details: {
        by: opts.by,
        formats: added.map((a) => ({
          format: a.format,
          fields: a.fields.length,
          restored: a.restored.length,
          roles: a.roles,
        })),
      },
    });
    return added;
  });
}
