import type { ConferencePhase, LocalizedText } from "@elochair/schema";
import { Link, Navigate } from "react-router";
import { useT } from "../i18n";
import { phaseKey } from "../labels";
import { nobodySignedIn, SignInHere } from "../signIn";
import { Localized, PageHeading, PracticeBadge } from "../ui";
import { useApi } from "../useApi";

type Managed = {
  conferences: {
    slug: string;
    title: LocalizedText;
    defaultLanguage: string;
    phase: ConferencePhase;
    /** A practice conference (spec 07): marked in the list. */
    practice?: boolean;
  }[];
};

/**
 * The conferences a person manages, newest first: where "Manage conference" in the main menu
 * leads when there is more than one to choose from (spec 03, §1.9). Each with its name, its
 * phase in words, and the way to its own "Manage conference".
 *
 * It is also where "Organizer sign-in" on the front page leads: nobody signed in is shown the
 * sign-in form here, and signing in leaves them here. Someone who manages one conference is
 * taken to that conference's own page.
 */
export function ManagedPage() {
  const { lang, t } = useT();
  const mine = useApi<Managed>("/api/me/conferences");

  if (!mine) return <p role="status">{t("loading")}</p>;
  if (nobodySignedIn(mine)) {
    return <SignInHere title={t("managedTitle")} why={t("managedNeedSignIn")} />;
  }
  // One conference to manage: its own page, as the main menu's entry leads to it. The list
  // is for choosing among several.
  const only = mine.ok && mine.data.conferences.length === 1 ? mine.data.conferences[0] : null;
  if (only) return <Navigate to={`/${lang}/c/${only.slug}/manage`} replace />;
  return (
    <>
      <PageHeading title={t("managedTitle")}>{t("managedTitle")}</PageHeading>
      {!mine.ok ? (
        <p role="alert">{t("errorGeneric")}</p>
      ) : mine.data.conferences.length === 0 ? (
        <p>{t("managedNone")}</p>
      ) : (
        <ul className="cards">
          {mine.data.conferences.map((k) => (
            <li key={k.slug} className="card">
              <h2>
                <Link to={`/${lang}/c/${k.slug}/manage`}>
                  <Localized text={k.title} fallback={k.defaultLanguage} />
                </Link>
                <PracticeBadge shown={k.practice} />
              </h2>
              <p className="meta">{t(phaseKey(k.phase))}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
