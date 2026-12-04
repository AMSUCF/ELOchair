import { useContext } from "react";
import { NavLink } from "react-router";
import type { Me } from "./api";
import { type MessageKey, useT } from "./i18n";
import { FrameMenu } from "./session";

/*
 * The management pages of a conference, and the one menu they share (spec 03, §1.9):
 * Manage conference · Submissions · Assignments · Decisions · People · Settings · Conference
 * page · Look · Works for The NEXT · Test users.
 *
 * It is navigation only. Each page asks the server what the person may see and do there, and
 * says so when the answer is no: the menu leaves out the pages a track chair cannot open, so
 * that nobody is led to a refusal, and decides nothing else.
 */

/**
 * Whether the person is one of the conference's chairs: the chair and admin roles and the site
 * admins, who are one group (isConferenceChair in packages/policy). A track chair is not.
 */
export function chairsConference(me: Me | null, slug: string): boolean {
  if (me?.kind !== "person") return false;
  return (
    me.siteAdmin ||
    me.roles.some((r) => r.conference === slug && (r.role === "admin" || r.role === "chair"))
  );
}

/** A page of the menu: where it is under the conference, and what it is called. */
const PAGES: { at: string; name: MessageKey; chairsOnly: boolean }[] = [
  { at: "manage", name: "manageTitle", chairsOnly: false },
  { at: "submissions", name: "submissionsTitle", chairsOnly: false },
  { at: "assignments", name: "manageAssignmentsLink", chairsOnly: true },
  { at: "decisions", name: "manageDecisionsLink", chairsOnly: true },
  { at: "people", name: "managePeopleLink", chairsOnly: true },
  { at: "settings", name: "manageSettingsLink", chairsOnly: true },
  // The conference's own page: the call, in sections (spec 06).
  { at: "page", name: "managePageLink", chairsOnly: true },
  // How the conference's pages look: its accent, its fonts, its logo (spec 06, step 3).
  { at: "look", name: "manageLookLink", chairsOnly: true },
  // What the artists said of their works, for the archive (spec 08).
  { at: "works", name: "worksTitle", chairsOnly: true },
  // The conference's test people, and what they made (spec 04).
  { at: "test-users", name: "testUsersTitle", chairsOnly: true },
];

/**
 * The menu, under the conference's name on each of its management pages. The page that is
 * open is marked (`aria-current="page"`, and a bar under it). A track chair has the first two
 * pages. Someone who manages more than one conference has a link to the list of them, last.
 */
export function ManageMenu({ slug, me }: { slug: string; me: Me | null }) {
  const { lang, t } = useT();
  const chairs = chairsConference(me, slug);
  const several = (useContext(FrameMenu)?.manages.count ?? 0) > 1;
  return (
    <nav className="manage-menu" aria-label={t("manageMenuLabel")}>
      {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the role with the markers */}
      <ul role="list">
        {PAGES.filter((page) => chairs || !page.chairsOnly).map((page) => (
          <li key={page.at}>
            <NavLink className="manage-link" to={`/${lang}/c/${slug}/${page.at}`} end>
              {t(page.name)}
            </NavLink>
          </li>
        ))}
        {several && (
          <li className="manage-menu-all">
            <NavLink className="manage-link" to={`/${lang}/manage`} end>
              {t("manageAllConferences")}
            </NavLink>
          </li>
        )}
      </ul>
    </nav>
  );
}
