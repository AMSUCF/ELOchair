import type { LocalizedText } from "@elochair/schema";
import { Link } from "react-router";
import type { MySubmission } from "../api";
import { deadlineText } from "../format";
import { useT } from "../i18n";
import { statusKey } from "../labels";
import { nobodySignedIn, SignInHere } from "../signIn";
import { Localized, PageHeading, PracticeBadge } from "../ui";
import { useApi } from "../useApi";

type Item = {
  conference: {
    slug: string;
    title: LocalizedText;
    timezone: string;
    submissionsClose: string;
    callOpen: boolean;
    presenterCap: { count: number; max: number } | null;
    /** A practice conference (spec 07): what is of it is marked. */
    practice?: boolean;
  };
  submission: MySubmission;
};

export function MyPage() {
  const { t } = useT();
  const res = useApi<{ items: Item[] }>("/api/me/submissions");
  if (!res) return <p role="status">{t("loading")}</p>;
  if (!res.ok) {
    if (nobodySignedIn(res)) return <SignInHere title={t("myTitle")} why={t("myNeedSignIn")} />;
    return (
      <>
        <PageHeading>{t("myTitle")}</PageHeading>
        {/* Signed in, and the list did not arrive: asking them to sign in would be wrong. */}
        <p role="alert">{t(res.status === 0 ? "verifyNetwork" : "errorGeneric")}</p>
      </>
    );
  }
  const items = res.data.items;
  const invitations = items.filter((i) => i.submission.view === "invitee");
  const mine = items.filter((i) => i.submission.view !== "invitee");
  const caps = new Map(items.map((i) => [i.conference.slug, i.conference]));
  return (
    <>
      <PageHeading>{t("myTitle")}</PageHeading>
      {invitations.length > 0 && (
        <section aria-labelledby="inv-heading">
          <h2 id="inv-heading">{t("myInvitations")}</h2>
          <ul className="cards">
            {invitations.map((i) => (
              <Row key={i.submission.id} item={i} />
            ))}
          </ul>
        </section>
      )}
      {mine.length === 0 ? (
        <p>{t("myEmpty")}</p>
      ) : (
        <ul className="cards">
          {mine.map((i) => (
            <Row key={i.submission.id} item={i} />
          ))}
        </ul>
      )}
      {[...caps.values()]
        .filter((k) => k.presenterCap)
        .map((k) => (
          <p
            key={k.slug}
            className={
              k.presenterCap && k.presenterCap.count > k.presenterCap.max ? "notice" : "meta"
            }
          >
            <Localized text={k.title} />
            <PracticeBadge shown={k.practice} />:{" "}
            {k.presenterCap &&
              (k.presenterCap.count > k.presenterCap.max
                ? t("capOver", k.presenterCap)
                : t("capNote", k.presenterCap))}
          </p>
        ))}
    </>
  );
}

function Row({ item }: { item: Item }) {
  const { lang, t } = useT();
  const s = item.submission;
  const k = item.conference;
  return (
    <li className="card">
      <h3>
        <Link to={`/${lang}/s/${s.id}`}>{s.title || t("editUntitled")}</Link>
      </h3>
      <p className="meta">
        <Localized text={k.title} />
        <PracticeBadge shown={k.practice} />
      </p>
      <p>
        <span className={`badge status-${s.status}`}>{t(statusKey(s.status))}</span>
      </p>
      {(k.callOpen || s.test) && s.status === "draft" && (
        <p className="meta">
          {t("editDeadline", { date: deadlineText(k.submissionsClose, lang, k.timezone, t) })}
        </p>
      )}
    </li>
  );
}
