import { describe, expect, it } from "vitest";
import { ConferenceConfig, type ConferenceConfigInput } from "./config";
import {
  acceptAttribute,
  FILE_KINDS,
  FILES,
  fileCountsByField,
  fileRules,
  MEGABYTE,
  megabytes,
} from "./files";
import { FileDescription, FileUploadInput } from "./inputs";
import { stageOneSettings } from "./settings";
import { validateSubmission } from "./validate";

/**
 * A small made-up conference with one format whose form asks for files twice: pictures of the
 * work (which say nothing about anonymity) and a diagram the chairs said may be shown.
 */
const input: ConferenceConfigInput = {
  slug: "files-test",
  year: 2031,
  title: { en: "Made-up meeting" },
  theme: { en: "Nothing in particular" },
  host: "Instituto Inventado",
  location: { en: "Nowhere" },
  modality: "online",
  timezone: "America/Bogota",
  defaultLanguage: "en",
  languages: ["en"],
  contactEmail: "meeting@example.org",
  dates: { start: "2031-08-03", end: "2031-08-06" },
  deadlines: {
    submissionsOpen: "2031-01-11T00:00:00-05:00",
    submissionsClose: "2031-02-14T23:59:00-12:00",
    notification: "2031-04-30T23:59:00-05:00",
    finalMaterials: "2031-05-31T23:59:00-05:00",
  },
  rules: { presenterCap: null },
  reviewPools: [
    {
      key: "jury",
      name: { en: "Jury" },
      blindMode: "double",
      reviewsPerSubmission: 2,
      criteria: [{ key: "merit", label: { en: "Merit" } }],
    },
  ],
  submissionTypes: [
    {
      key: "exhibit",
      name: { en: "Exhibit" },
      description: { en: "A work to show." },
      reviewPool: "jury",
      abstract: { label: { en: "Description" }, maxWords: 300 },
      team: { min: 1, max: 4 },
      fields: [
        { key: "notes", label: { en: "Notes" }, kind: "longtext" },
        { key: "images", label: { en: "Pictures of the work" }, kind: "files", maxFiles: 3 },
        {
          key: "diagram",
          label: { en: "A diagram of the space" },
          kind: "files",
          required: true,
          identifying: false,
          accept: ["png", "jpeg"],
          maxFiles: 1,
          maxMegabytes: 4,
        },
      ],
    },
  ],
};

const config = ConferenceConfig.parse(input);
const field = (key: string) => {
  const found = config.submissionTypes[0]?.fields.find((f) => f.key === key);
  if (!found) throw new Error(`no field ${key}`);
  return found;
};

type FieldInput = NonNullable<ConferenceConfigInput["submissionTypes"][number]["fields"]>[number];

/** The problems of the configuration with its second field replaced, by path. */
function problemsWith(change: Partial<FieldInput>): string[] {
  const next = structuredClone(input);
  const fields = next.submissionTypes[0]?.fields;
  if (!fields?.[1]) throw new Error("no field to change");
  fields[1] = { ...fields[1], ...change };
  const parsed = ConferenceConfig.safeParse(next);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join("."));
}

describe("a files field in a configuration", () => {
  it("is identifying unless the configuration says it is not; no other kind is", () => {
    expect(field("images").identifying).toBe(true);
    expect(field("diagram").identifying).toBe(false);
    expect(field("notes").identifying).toBe(false);
  });

  it("takes every kind, and the ceilings, where it says nothing", () => {
    expect(fileRules(field("images"))).toEqual({
      accept: FILE_KINDS,
      maxFiles: 3,
      maxMegabytes: FILES.maxMegabytes,
      maxBytes: FILES.maxMegabytes * MEGABYTE,
    });
    expect(fileRules({ kind: "files" }).maxFiles).toBe(FILES.maxFilesPerField);
    expect(fileRules(field("diagram"))).toEqual({
      accept: ["png", "jpeg"],
      maxFiles: 1,
      maxMegabytes: 4,
      maxBytes: 4 * MEGABYTE,
    });
    expect(acceptAttribute(field("diagram"))).toBe("image/png,image/jpeg");
  });

  it("is held to the app's ceilings, whatever is asked for", () => {
    expect(problemsWith({ maxFiles: FILES.maxFilesPerField })).toEqual([]);
    expect(problemsWith({ maxFiles: FILES.maxFilesPerField + 1 })).toEqual([
      "submissionTypes.0.fields.1.maxFiles",
    ]);
    expect(problemsWith({ maxFiles: 0 })).toEqual(["submissionTypes.0.fields.1.maxFiles"]);
    expect(problemsWith({ maxMegabytes: FILES.maxMegabytes + 1 })).toEqual([
      "submissionTypes.0.fields.1.maxMegabytes",
    ]);
    expect(problemsWith({ maxMegabytes: 1.5 })).toEqual([
      "submissionTypes.0.fields.1.maxMegabytes",
    ]);
    // Should a stored number ever be over a ceiling, the ceiling still holds.
    expect(fileRules({ kind: "files", maxFiles: 99, maxMegabytes: 99 })).toMatchObject({
      maxFiles: FILES.maxFilesPerField,
      maxMegabytes: FILES.maxMegabytes,
    });
  });

  it("takes pictures only: no SVG, no GIF, no PDF, and each kind once", () => {
    for (const kind of ["svg", "gif", "pdf", "heic", "image/png", ""]) {
      expect(problemsWith({ accept: [kind] as never })).toEqual([
        "submissionTypes.0.fields.1.accept.0",
      ]);
    }
    expect(problemsWith({ accept: [] })).toEqual(["submissionTypes.0.fields.1.accept"]);
    expect(problemsWith({ accept: ["png", "png"] })).toEqual(["submissionTypes.0.fields.1.accept"]);
  });

  it("is never public, and has none of the settings of a typed answer", () => {
    expect(problemsWith({ public: true })).toEqual(["submissionTypes.0.fields.1.public"]);
    expect(problemsWith({ maxWords: 10 })).toEqual(["submissionTypes.0.fields.1"]);
    expect(problemsWith({ options: [{ key: "a", label: { en: "A" } }] })).toEqual([
      "submissionTypes.0.fields.1",
    ]);
    expect(problemsWith({ min: 1 })).toEqual(["submissionTypes.0.fields.1"]);
  });

  it("gives its three settings to no other kind of field", () => {
    for (const change of [{ accept: ["png" as const] }, { maxFiles: 2 }, { maxMegabytes: 2 }]) {
      expect(problemsWith({ kind: "longtext", ...change })).toEqual(["submissionTypes.0.fields.1"]);
    }
  });

  it("offers the chairs its two numbers, on a files field only", () => {
    const of = (key: string) =>
      stageOneSettings(config)
        .filter((s) => s.path.startsWith(`submissionTypes.exhibit.fields.${key}.`))
        .map((s) => s.id);
    expect(new Set(of("images"))).toEqual(
      new Set([
        "field.label",
        "field.help",
        "field.required",
        "field.maxFiles",
        "field.maxMegabytes",
      ]),
    );
    expect(of("notes")).not.toContain("field.maxFiles");
    expect(of("notes")).not.toContain("field.maxMegabytes");
  });
});

describe("a proposal's files and what keeps it from being submitted", () => {
  const base = {
    typeKey: "exhibit",
    trackKey: null,
    topicKeys: [],
    language: "en",
    title: "A work",
    abstract: "One two three.",
    fields: {},
  };
  const lead = [{ role: "lead" as const }];
  const files = (...keys: string[]) =>
    keys.map((fieldKey) => ({ fieldKey, kind: "png" as const, bytes: 1000 }));
  const issues = (s: Parameters<typeof validateSubmission>[1]) =>
    validateSubmission(config, s, lead);

  it("a required files field needs one file; an optional one needs none", () => {
    expect(issues(base)).toEqual([{ path: "fields.diagram", code: "required" }]);
    expect(issues({ ...base, files: files("images") })).toEqual([
      { path: "fields.diagram", code: "required" },
    ]);
    expect(issues({ ...base, files: files("diagram") })).toEqual([]);
    expect(issues({ ...base, files: files("diagram", "images", "images", "images") })).toEqual([]);
  });

  it("more files than the field takes is a problem, with both numbers", () => {
    expect(
      issues({ ...base, files: files("diagram", "images", "images", "images", "images") }),
    ).toEqual([{ path: "fields.images", code: "too_many_files", params: { count: 4, max: 3 } }]);
    expect(issues({ ...base, files: files("diagram", "diagram") })).toEqual([
      { path: "fields.diagram", code: "too_many_files", params: { count: 2, max: 1 } },
    ]);
  });

  it("every file is held to its field as it is now: of a kind it takes, and no larger than it takes", () => {
    // The diagram takes PNG and JPEG, of four megabytes at most; the pictures take all three
    // kinds, of ten megabytes at most.
    const diagram = { fieldKey: "diagram", kind: "png" as const, bytes: 4 * MEGABYTE };
    const picture = { fieldKey: "images", kind: "webp" as const, bytes: 10 * MEGABYTE };
    expect(issues({ ...base, files: [diagram, picture] })).toEqual([]);
    expect(issues({ ...base, files: [{ ...diagram, kind: "webp" }, picture] })).toEqual([
      { path: "fields.diagram", code: "file_kind_not_taken", params: { count: 1 } },
    ]);
    expect(issues({ ...base, files: [{ ...diagram, bytes: 4 * MEGABYTE + 1 }, picture] })).toEqual([
      { path: "fields.diagram", code: "file_too_large", params: { count: 1, max: 4 } },
    ]);
    // How many, for each rule on its own; a field that names no kinds takes all three.
    expect(
      issues({
        ...base,
        files: [
          diagram,
          picture,
          { ...picture, bytes: 10 * MEGABYTE + 1 },
          { ...picture, kind: "jpeg", bytes: 11 * MEGABYTE },
        ],
      }),
    ).toEqual([{ path: "fields.images", code: "file_too_large", params: { count: 2, max: 10 } }]);
  });

  it("a files field has no value among the proposal's fields", () => {
    expect(issues({ ...base, files: files("diagram"), fields: { images: "x.png" } })).toEqual([
      { path: "fields.images", code: "wrong_kind" },
    ]);
    expect(issues({ ...base, files: files("diagram"), fields: { diagram: ["a"] } })).toEqual([
      { path: "fields.diagram", code: "wrong_kind" },
    ]);
  });

  it("files under a key that is no files field of the format are a problem, once", () => {
    expect(issues({ ...base, files: files("diagram", "gone", "gone", "notes") })).toEqual([
      { path: "fields.gone", code: "unknown_field" },
      { path: "fields.notes", code: "unknown_field" },
    ]);
    expect(issues({ ...base, files: files("diagram", "gone"), fields: { gone: "text" } })).toEqual([
      { path: "fields.gone", code: "unknown_field" },
    ]);
  });

  it("counts a format's files by its files fields alone", () => {
    const fields = config.submissionTypes[0]?.fields ?? [];
    expect(fileCountsByField(fields, files("images", "images", "gone", "notes"))).toEqual({
      images: 2,
      diagram: 0,
    });
    expect(fileCountsByField(fields, undefined)).toEqual({ images: 0, diagram: 0 });
  });
});

describe("what an upload says beside the file", () => {
  it("a description is one line that says something", () => {
    expect(FileDescription.parse("  A plan of the room, seen from above.  ")).toBe(
      "A plan of the room, seen from above.",
    );
    for (const bad of ["", "   ", "two\nlines", "!!!", "x".repeat(FILES.descriptionChars + 1)]) {
      expect(FileDescription.safeParse(bad).success).toBe(false);
    }
    expect(FileDescription.safeParse("x".repeat(FILES.descriptionChars)).success).toBe(true);
    // Invisible characters that writing does not need, and control characters.
    expect(FileDescription.safeParse("A‮plan").success).toBe(false);
    expect(FileDescription.safeParse("A\u0000plan").success).toBe(false);
  });

  it("names the version and nothing else", () => {
    expect(FileUploadInput.parse({ version: "3", description: "A plan" })).toEqual({
      version: 3,
      description: "A plan",
    });
    for (const bad of [
      { version: "0", description: "A plan" },
      { version: "1.5", description: "A plan" },
      { version: "x", description: "A plan" },
      { description: "A plan" },
      { version: "1" },
      { version: "1", description: "A plan", fieldKey: "images" },
      { version: "1", description: "A plan", name: "../../etc/passwd" },
    ]) {
      expect(FileUploadInput.safeParse(bad).success).toBe(false);
    }
  });

  it("says a size in megabytes with one decimal", () => {
    expect(megabytes(1_572_864)).toBe(1.5);
    expect(megabytes(10 * MEGABYTE)).toBe(10);
    expect(megabytes(1)).toBe(0);
  });
});
