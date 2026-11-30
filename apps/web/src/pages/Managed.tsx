import type { ConferencePhase, LocalizedText } from "@elochair/schema";
import { Link } from "react-router";
import { useT } from "../i18n";
import { phaseKey } from "../labels";
import { nobodySignedIn, SignInHere } from "../signIn";
import { Localized, PageHeading } from "../ui";
import { useApi } from "../useApi";

type Managed = {
  conferences: {
    slug: string;
    title: LocalizedText;
    defaultLanguage: string;
    phase: ConferencePhase;
  }[];
};

/**
 * The conferences a person manages, newest first: where "Manage conference" in the main menu
 * leads when there is more than one to choose from (spec 03, §1.9). Each with its name, its
 * phase in words, and the way to its own "Manage conference".
 */
export function ManagedPage() {
  const { lang, t } = useT();
  const mine = useApi<Managed>("/api/me/conferences");

  if (!mine) return <p role="status">{t("loading")}</p>;
  if (nobodySignedIn(mine)) {
    return <SignInHere title={t("managedTitle")} why={t("managedNeedSignIn")} />;
  }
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
              </h2>
              <p className="meta">{t(phaseKey(k.phase))}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
