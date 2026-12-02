import type { ConferenceConfig, CustomField } from "@elochair/schema";
import { localize, reviewPoolFor } from "@elochair/schema/pure";
import { type Answer, answerOf } from "../answers";
import type { FileView, ReviewerSubmission } from "../api";
import { EntryText } from "../entries";
import { Pictures } from "../files";
import { LANG_NAMES, useT } from "../i18n";
import { roleName } from "../roles";
import { Localized, PageHeading } from "../ui";
import { ReviewSection } from "./ReviewForm";

/** One field of the form as this page shows it: what was typed, or the field's pictures. */
type Shown = { field: CustomField; answer: Answer | null; pictures: FileView[] };

/**
 * A proposal as its reviewer is given it (the reviewer projection in packages/policy): the text
 * and the answers, with nothing of it to change. This page shows what arrives and decides
 * nothing: in anonymized review the server leaves out the authors and the answers that could
 * name them.
 *
 * Above the proposal are the guidelines the chairs wrote for the committee that reviews its
 * format, where they wrote any (conference settings, spec 02 §1.9). Under it is the reviewer's
 * own review: one form, a draft and then sent (spec 03, §1.4; ReviewForm.tsx).
 */
export function ReviewerProposal({
  sub,
  config,
  personId,
}: {
  sub: ReviewerSubmission;
  config: ConferenceConfig;
  /** The person signed in: their unsaved review text is kept in this browser under their id. */
  personId: string | null;
}) {
  const { lang, t } = useT();
  const fallback = config.defaultLanguage;
  const type = config.submissionTypes.find((x) => x.key === sub.typeKey);
  const pool = reviewPoolFor(config, sub.typeKey);
  const guidelines = pool?.guidelines;
  const track = config.tracks.find((x) => x.key === sub.trackKey);
  const topics = config.topics.filter((x) => sub.topicKeys.includes(x.key));
  const words = { lang, fallback, yes: t("editYes"), no: t("editNo") };
  // In the order of the form: an answer that was typed, or the pictures of a files field
  // (spec 05, §1.5). What arrives is what this reader is given: a field with nothing is left out.
  const answers = (type?.fields ?? []).flatMap((field): Shown[] => {
    if (field.kind === "files") {
      const pictures = (sub.files ?? []).filter((f) => f.fieldKey === field.key);
      return pictures.length ? [{ field, answer: null, pictures }] : [];
    }
    const answer = answerOf(field, sub.fields[field.key], words);
    return answer ? [{ field, answer, pictures: [] }] : [];
  });

  return (
    <article>
      <PageHeading title={sub.title || t("editUntitled")}>
        {sub.title || t("editUntitled")}
      </PageHeading>
      <p>
        <Localized text={config.title} fallback={fallback} />
        {type && (
          <>
            {" · "}
            <Localized text={type.name} fallback={fallback} />
          </>
        )}
      </p>
      <p className="notice">
        {t("reviewIntro")}{" "}
        {t(sub.blindMode === "double" ? "reviewNamesHidden" : "reviewNamesShown")}
      </p>
      {guidelines && (
        // Read on the list already ("My reviews"): here they are one press away, closed.
        <details className="guidelines-box">
          <summary>{t("reviewGuidelines")}</summary>
          {/* As the chairs wrote them: their line breaks are kept (.guidelines). */}
          <p className="guidelines">
            <Localized text={guidelines} fallback={fallback} />
          </p>
        </details>
      )}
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
      </dl>
      <h2>{type ? localize(type.abstract.label, lang, fallback) : "Abstract"}</h2>
      <p className="prose" lang={sub.language}>
        {sub.abstract}
      </p>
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
      {sub.contributors && sub.contributors.length > 0 && (
        <>
          <h2>{t("editPeople")}</h2>
          <ul className="people">
            {sub.contributors.map((c, i) => (
              // The reviewer projection carries no person IDs; the order is the proposal's own.
              // What arrives is what the committee's review shows: the names, and where the
              // review is open the bio and the link too (the proposal's entries, spec 05, §1.4).
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list with nothing else to key on
              <li key={i} className="card">
                <p>
                  {[c.displayName || "—", c.affiliation, roleName(t, lang, fallback, type, c.role)]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <EntryText
                  id={`entry-${i}`}
                  who={c.displayName || "—"}
                  bio={c.bio}
                  link={c.link}
                  language={sub.language}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      {pool && (
        <ReviewSection
          key={sub.id}
          submissionId={sub.id}
          language={sub.language}
          pool={pool}
          config={config}
          personId={personId}
        />
      )}
    </article>
  );
}
