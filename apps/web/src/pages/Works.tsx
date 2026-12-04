import { useParams } from "react-router";
import type { ConferenceDetail, Me, WorksView } from "../api";
import { useT } from "../i18n";
import { chairsConference, ManageMenu } from "../manage";
import { nobodySignedIn, SignInHere } from "../signIn";
import { Localized, PageHeading } from "../ui";
import { useApi } from "../useApi";

/*
 * "Manage conference → Works for The NEXT" (spec 08, §3): the works of the formats that ask
 * about them in the archive's terms, to download under ELMS's own field names, and the terms
 * people typed that are in no list, for the chairs or the archive to reconcile. For the
 * conference's chairs, in person.
 */
export function WorksPage() {
  const { slug = "" } = useParams();
  const { t } = useT();
  const conf = useApi<ConferenceDetail>(`/api/conferences/${slug}`);
  const me = useApi<Me>("/api/me");
  const works = useApi<WorksView>(`/api/conferences/${slug}/works`);

  if (me && nobodySignedIn(me)) {
    return <SignInHere title={t("worksTitle")} why={t("chairsNeedSignIn")} />;
  }
  if (!conf || !me || !works) return <p role="status">{t("loading")}</p>;
  if (!conf.ok) return <PageHeading>{t("confNotFound")}</PageHeading>;
  const chairs = chairsConference(me.ok ? me.data : null, slug);
  if (!works.ok || !chairs) {
    return (
      <>
        <PageHeading>{t("worksTitle")}</PageHeading>
        <p role="alert">
          {t(works.ok || works.status === 403 || !chairs ? "worksNoAccess" : "errorGeneric")}
        </p>
      </>
    );
  }
  const view = works.data;
  const at = (format: "json" | "csv", which: "all" | "accepted") =>
    `/api/conferences/${slug}/works/export?format=${format}&which=${which}`;
  return (
    <div className="works-page">
      <PageHeading title={t("worksTitle")}>{t("worksTitle")}</PageHeading>
      <p className="meta">
        <Localized text={conf.data.config.title} fallback={conf.data.config.defaultLanguage} />
      </p>
      <ManageMenu slug={slug} me={me.ok ? me.data : null} />
      <p className="guidelines">{t("worksGuide")}</p>
      {view.formats.length === 0 ? (
        <p>{t("worksNone")}</p>
      ) : (
        <>
          <section aria-labelledby="works-export">
            <h2 id="works-export">{t("worksExportTitle")}</h2>
            <p>{t("worksCount", { all: view.works.all, accepted: view.works.accepted })}</p>
            <ul className="works-downloads">
              {(["all", "accepted"] as const).flatMap((which) =>
                (["csv", "json"] as const).map((format) => (
                  <li key={`${which}-${format}`}>
                    <a className="button secondary" href={at(format, which)} download>
                      {t(`worksDownload_${which}_${format}`)}
                    </a>
                  </li>
                )),
              )}
            </ul>
            <p className="meta">{t("worksOwnNote")}</p>
          </section>
          <section aria-labelledby="works-reconcile">
            <h2 id="works-reconcile">{t("worksReconcileTitle")}</h2>
            <p className="meta">{t("worksReconcileIntro")}</p>
            {view.reconcile.length === 0 ? (
              <p>{t("worksReconcileNone")}</p>
            ) : (
              view.reconcile.map((field) => (
                <section key={field.elms} aria-label={field.elms}>
                  {/* ELMS's own name for the field, in the archive's language. */}
                  <h3 lang="en">{field.elms}</h3>
                  <ul>
                    {field.terms.map((term) => (
                      <li key={term.term}>
                        <span className="term-name">{term.term}</span>{" "}
                        <span className="meta">
                          {term.works === 1
                            ? t("worksTermOne")
                            : t("worksTermMany", { n: term.works })}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            )}
          </section>
        </>
      )}
    </div>
  );
}
