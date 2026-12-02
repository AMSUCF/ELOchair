import type { ConferenceConfig, CustomField } from "@elochair/schema";
import { acceptAttribute, FILES, fileRules } from "@elochair/schema/pure";
import { type KeyboardEvent, useRef, useState } from "react";
import {
  type ApiResult,
  api,
  type FileView,
  fileAddress,
  type Issue,
  type MySubmission,
  uploadPicture,
} from "./api";
import { describedBy, FieldError, fieldId } from "./forms";
import { type MessageKey, useT } from "./i18n";
import {
  fileSizeText,
  kindsText,
  type PictureRefusal,
  refusalOfChoice,
  refusalOfUpload,
} from "./pictures";
import { Localized } from "./ui";

/*
 * Pictures on a proposal (spec 05, §1.5): the field its owner adds them in, and the list
 * everyone who may see them is shown. A picture is always inside one of the app's own pages,
 * with what it is said to show as its text alternative; the file comes from the one route
 * that asks who may see it (fileAddress).
 */

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
/** Runs one request at a time for the whole editor (Submission.tsx). */
type Exclusive = <R>(work: () => Promise<R>) => Promise<R | null>;

/** What a picture is, in a line: its kind, its size in pixels and on the disk. */
function detailsOf(t: T, lang: string, file: FileView): string {
  return t("filesDetails", {
    kind: file.kind === "jpeg" ? "JPEG" : file.kind === "png" ? "PNG" : "WebP",
    width: file.width,
    height: file.height,
    size: fileSizeText(t, lang, file.bytes),
  });
}

/**
 * One picture, inside the page: the picture, with what it is said to show as its text
 * alternative, and the same sentence beside it for whoever sees the picture. It is said once
 * to someone who is read the page aloud: the sentence they would hear twice is the picture's
 * own. Its place is kept while it loads (the size is known), and it is loaded when it comes
 * near the screen.
 */
function Picture({
  submissionId,
  file,
  children,
}: {
  submissionId: string;
  file: FileView;
  children?: React.ReactNode;
}) {
  const { lang, t } = useT();
  return (
    <div className="picture">
      <img
        src={fileAddress(submissionId, file.id)}
        alt={file.description}
        width={file.width}
        height={file.height}
        loading="lazy"
        decoding="async"
      />
      <div className="picture-text">
        <p className="picture-says" aria-hidden="true">
          {file.description}
        </p>
        <p className="meta">{detailsOf(t, lang, file)}</p>
        {children}
      </div>
    </div>
  );
}

/**
 * The pictures of one files field, to look at: for a chair, a reviewer, and anyone else who
 * is shown them and changes nothing. Renders nothing where the field has none.
 */
export function Pictures({ submissionId, files }: { submissionId: string; files: FileView[] }) {
  const { t } = useT();
  if (files.length === 0) return null;
  return (
    <ul className="pictures">
      {files.map((file) => (
        <li key={file.id}>
          <Picture submissionId={submissionId} file={file}>
            {/* Saved under a name of the app's making: the route sends it as a file to keep. */}
            <a
              className="block-link"
              href={fileAddress(submissionId, file.id)}
              download
              aria-label={`${t("filesSave")}: ${file.description}`}
            >
              {t("filesSave")}
            </a>
          </Picture>
        </li>
      ))}
    </ul>
  );
}

/**
 * The one sentence its owner reads before adding a picture: what happens to it, and who will
 * see it. Reviewers under anonymized review are shown a files field only where the chairs
 * said they may be (a field that is not identifying).
 */
function guideFor(field: CustomField, anonymized: boolean): MessageKey {
  if (!anonymized) return "filesGuideAll";
  return field.identifying ? "filesGuideNotReviewers" : "filesGuideAnonymized";
}

/**
 * A files field on the proposal's form, for its owner: what is asked, the limits in words,
 * the pictures already added (each with its description, its size and a way to remove it),
 * and one way to add another. A picture is saved when it is added, as a change to the
 * proposal of its own: nothing else on the form is sent with it, and nothing typed elsewhere
 * on the form is touched, whether the upload goes through or not.
 */
export function FilesField({
  field,
  config,
  sub,
  anonymized,
  editable,
  locked,
  run,
  issues,
  onChange,
  onIssues,
  onStale,
}: {
  field: CustomField;
  config: ConferenceConfig;
  sub: MySubmission;
  /** The format is reviewed anonymized: its reviewers are not told who the authors are. */
  anonymized: boolean;
  editable: boolean;
  /** Another request of the editor is on its way, or the page is out of date. */
  locked: boolean;
  run: Exclusive;
  issues: Issue[];
  /** The proposal as it is after a picture was added or removed. */
  onChange: (s: MySubmission) => void;
  onIssues: (issues: Issue[]) => void;
  onStale: () => void;
}) {
  const { lang, t } = useT();
  const rules = fileRules(field);
  const path = `fields.${field.key}`;
  const id = fieldId(path);
  const files = (sub.files ?? []).filter((f) => f.fieldKey === field.key);
  const full = files.length >= rules.maxFiles;
  const kinds = kindsText(t, rules.accept);

  const [chosen, setChosen] = useState<File | null>(null);
  const [description, setDescription] = useState("");
  /** What was refused, and at which of the two controls. */
  const [refusal, setRefusal] = useState<PictureRefusal | null>(null);
  const [status, setStatus] = useState("");
  /** How much of the picture has gone, from 0 to 1, while one is being sent. */
  const [sent, setSent] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);

  /** Say why not, under the control it is about, and put the focus there. */
  function refuse(r: PictureRefusal) {
    setRefusal(r);
    setStatus("");
    (r.at === "description" ? descriptionRef : fileRef).current?.focus();
  }
  /** Say what happened in the field's status line, and put the focus there. */
  function say(text: string) {
    setRefusal(null);
    setStatus(text);
    statusRef.current?.focus();
  }
  const refusalText = refusal
    ? t(refusal.key, {
        kinds,
        megabytes: rules.maxMegabytes,
        max: rules.maxFiles,
        megapixels: FILES.maxPixels / 1_000_000,
        maxFiles: FILES.maxFilesPerProposal,
        maxMegabytes: FILES.maxProposalMegabytes,
        characters: FILES.descriptionChars,
        minutes: FILES.windowMinutes,
        email: config.contactEmail,
        ...refusal.vars,
      })
    : "";

  /** What a refused request says, where it is not about the picture itself. */
  function settle(res: ApiResult<MySubmission>): boolean {
    if (res.ok) {
      onIssues([]);
      onChange(res.data);
      return true;
    }
    if (res.error === "stale") {
      onStale();
      refuse({ at: "file", key: "filesStale" });
    } else refuse(refusalOfUpload(res));
    return false;
  }

  async function add() {
    if (locked) return;
    const before = refusalOfChoice(chosen, description, rules.maxBytes, lang);
    if (before) return refuse(before);
    if (!chosen) return;
    const picture = chosen;
    const says = description.trim();
    await run(async () => {
      setRefusal(null);
      setStatus(t("filesSending"));
      setSent(0);
      const res = await uploadPicture({
        submissionId: sub.id,
        fieldKey: field.key,
        version: sub.version,
        description: says,
        file: picture,
        onProgress: setSent,
      });
      setSent(null);
      if (!settle(res)) return;
      // The picture is saved: the two controls are empty again for the next one.
      setChosen(null);
      setDescription("");
      if (fileRef.current) fileRef.current.value = "";
      say(t("filesAdded"));
    });
  }

  async function remove(file: FileView) {
    if (locked || !window.confirm(t("filesRemoveConfirm"))) return;
    await run(async () => {
      const res = await api<MySubmission>(fileAddress(sub.id, file.id), {
        method: "DELETE",
        body: { version: sub.version },
      });
      // A submitted proposal keeps a picture it needs: said here, in the field's own words.
      if (!res.ok && res.issues.some((i) => i.path === path && i.code === "required")) {
        setRefusal(null);
        setStatus(t("filesRequiredKept"));
        statusRef.current?.focus();
        return;
      }
      if (settle(res)) say(t("filesRemoved"));
    });
  }

  /** Enter in the description saves nothing: the picture is added by its button alone. */
  const keyInDescription = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.preventDefault();
  };

  const guide = `${id}-guide`;
  const limits = `${id}-limits`;
  return (
    <fieldset
      id={id}
      tabIndex={-1}
      className="files-field"
      aria-describedby={describedBy(path, issues, limits, guide)}
    >
      <legend>
        <Localized text={field.label} fallback={config.defaultLanguage} />
        {field.required ? " *" : ""}
      </legend>
      {field.help && (
        <p className="meta">
          <Localized text={field.help} fallback={config.defaultLanguage} />
        </p>
      )}
      <p className="meta" id={limits}>
        {rules.maxFiles === 1
          ? t("filesLimitOne", { kinds, megabytes: rules.maxMegabytes })
          : t("filesLimitMany", { max: rules.maxFiles, kinds, megabytes: rules.maxMegabytes })}
      </p>
      <p className="meta" id={guide}>
        {t(guideFor(field, anonymized))}
      </p>

      {files.length === 0 ? (
        <p className="meta">{t("filesNone")}</p>
      ) : (
        <ul className="pictures own">
          {files.map((file) => (
            <li key={file.id} className="card">
              <Picture submissionId={sub.id} file={file}>
                {editable && (
                  <button
                    type="button"
                    className="secondary"
                    disabled={locked}
                    onClick={() => remove(file)}
                    aria-label={`${t("filesRemove")}: ${file.description}`}
                  >
                    {t("filesRemove")}
                  </button>
                )}
              </Picture>
            </li>
          ))}
        </ul>
      )}
      {files.length > 0 && rules.maxFiles > 1 && (
        <p className="meta">{t("filesCount", { count: files.length, max: rules.maxFiles })}</p>
      )}

      {editable && full && (
        <p className="meta">{t(rules.maxFiles === 1 ? "filesFullOne" : "filesFull")}</p>
      )}
      {editable && !full && (
        <div className="stack add-picture">
          <label htmlFor={`${id}-file`}>{t("filesChoose")}</label>
          <input
            id={`${id}-file`}
            ref={fileRef}
            type="file"
            accept={acceptAttribute(field)}
            onChange={(e) => {
              setChosen(e.target.files?.[0] ?? null);
              setRefusal(null);
            }}
            aria-invalid={refusal?.at === "file" || undefined}
            aria-describedby={refusal?.at === "file" ? `${id}-refusal` : limits}
          />
          <label htmlFor={`${id}-says`}>{t("filesDescribe")}</label>
          <p className="meta" id={`${id}-says-help`}>
            {t("filesDescribeHelp")}
          </p>
          <input
            id={`${id}-says`}
            ref={descriptionRef}
            type="text"
            value={description}
            maxLength={FILES.descriptionChars}
            onChange={(e) => {
              setDescription(e.target.value);
              if (refusal?.at === "description") setRefusal(null);
            }}
            onKeyDown={keyInDescription}
            aria-invalid={refusal?.at === "description" || undefined}
            aria-describedby={
              refusal?.at === "description" ? `${id}-says-help ${id}-refusal` : `${id}-says-help`
            }
          />
          <button type="button" disabled={locked} onClick={add}>
            {t("filesAdd")}
          </button>
          {sent !== null && (
            <progress max={1} value={sent} aria-label={t("filesSending")}>
              {Math.round(sent * 100)}%
            </progress>
          )}
        </div>
      )}
      {refusalText && (
        <p className="field-error" id={`${id}-refusal`}>
          {refusalText}
        </p>
      )}
      <p className="status-line" role="status" tabIndex={-1} ref={statusRef}>
        {status}
      </p>
      <FieldError path={path} issues={issues} />
    </fieldset>
  );
}
