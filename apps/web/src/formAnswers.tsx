import type { ConferenceConfig, CustomField } from "@elochair/schema";
import { localize } from "@elochair/schema/pure";
import { type Answer, answerOf } from "./answers";
import type { FileView, MySubmission } from "./api";
import { Pictures } from "./files";
import { LANG_NAMES, useT } from "./i18n";
import { modeKey } from "./labels";
import { Localized } from "./ui";

/** One field of the form as it is shown to read: what was typed, or the field's pictures. */
type Shown = { field: CustomField; answer: Answer | null; pictures: FileView[] };

/**
 * What a proposal's owner entered on its form besides the title and the abstract, to read:
 * the track and the topics, the language, how they plan to take part, and each answer to the
 * format's own questions with its pictures, in the order of the form. Nothing here can be
 * changed. A question that was left empty is left out.
 *
 * For someone who has confirmed on a proposal that another person owns (the user tests of
 * 2026-12-04, problem 8: a panelist could read the panel's rationale and not the abstracts of
 * its papers). What arrives is what the policy gives that reader (the "submitter" projection,
 * which a confirmed person is given like the owner): this shows it, and decides nothing.
 */
export function FormAnswers({
  sub,
  config,
}: {
  sub: Pick<
    MySubmission,
    | "id"
    | "typeKey"
    | "language"
    | "fields"
    | "files"
    | "trackKey"
    | "topicKeys"
    | "participationMode"
  >;
  config: ConferenceConfig;
}) {
  const { lang, t } = useT();
  const fallback = config.defaultLanguage;
  const type = config.submissionTypes.find((x) => x.key === sub.typeKey);
  const track = config.tracks.find((x) => x.key === sub.trackKey);
  const topics = config.topics.filter((x) => sub.topicKeys.includes(x.key));
  const words = { lang, fallback, yes: t("editYes"), no: t("editNo") };
  const answers = (type?.fields ?? []).flatMap((field): Shown[] => {
    if (field.kind === "files") {
      const pictures = (sub.files ?? []).filter((f) => f.fieldKey === field.key);
      return pictures.length ? [{ field, answer: null, pictures }] : [];
    }
    const answer = answerOf(field, sub.fields[field.key], words);
    return answer ? [{ field, answer, pictures: [] }] : [];
  });
  return (
    <>
      <dl className="details">
        {track && (
          <div>
            <dt>{t("editTrack")}</dt>
            <dd>
              <Localized text={track.name} fallback={fallback} />
            </dd>
          </div>
        )}
        {topics.length > 0 && (
          <div>
            <dt>{t("editTopics")}</dt>
            <dd>{topics.map((x) => localize(x.label, lang, fallback)).join(", ")}</dd>
          </div>
        )}
        <div>
          <dt>{t("editLanguage")}</dt>
          <dd>{LANG_NAMES[sub.language as keyof typeof LANG_NAMES] ?? sub.language}</dd>
        </div>
        {sub.participationMode && (
          <div>
            <dt>{t("chairTakingPart")}</dt>
            <dd>{t(modeKey(sub.participationMode))}</dd>
          </div>
        )}
      </dl>
      {answers.map(({ field, answer, pictures }) => (
        <section key={field.key}>
          <h2>
            <Localized text={field.label} fallback={fallback} />
          </h2>
          {!answer ? (
            // Inside this page, each with what it is said to show: never a page of its own.
            <Pictures submissionId={sub.id} files={pictures} />
          ) : answer.href ? (
            <p>
              <a className="block-link" href={answer.href} target="_blank" rel="noreferrer">
                {answer.text}
              </a>
            </p>
          ) : (
            // What the author wrote is in the proposal's language; an option's name is not.
            <p
              className="prose"
              lang={field.kind === "text" || field.kind === "longtext" ? sub.language : undefined}
            >
              {answer.text}
            </p>
          )}
        </section>
      ))}
    </>
  );
}
