import { Link } from "react-router";
import { useT } from "../i18n";
import { PageHeading } from "../ui";

/**
 * An address under a language that names no page of the app. It says so, and offers the front
 * page: before, such an address was shown the front page without a word, and a broken link
 * looked like the wrong link (the user tests of 2026-12-04, problem 6). The address stays as
 * it was typed, so that it can be read and corrected.
 */
export function NotFoundPage() {
  const { lang, t } = useT();
  return (
    <>
      <PageHeading>{t("notFoundTitle")}</PageHeading>
      <p>{t("notFoundText")}</p>
      <p>
        <Link className="block-link" to={`/${lang}/`}>
          {t("notFoundHome")}
        </Link>
      </p>
    </>
  );
}
