import type { ConferenceConfig } from "@elochair/schema";
import { seesConference } from "./page";
import { actingPerson, type Viewer } from "./viewer";

/*
 * A practice conference (spec 07): a copy of a conference in which its chairs and committee
 * try the whole thing. It is a conference like any other in everything a person may read or do
 * inside it; nothing here, and nothing anywhere else in the policy, gives or takes a permission
 * because a conference is one. What being one means is three things, decided here:
 *
 * - it is HIDDEN from every list and menu for whoever holds no role in it (listsConference),
 *   and reached by its address by whoever could see a normal conference in that phase
 *   (seesConference, which does not look at it);
 * - it never stands for the site: it is not counted among the public conferences
 *   (singleConference in packages/schema), and "Manage conference" does not open it straight
 *   away (projectMenu);
 * - whoever is shown anything of it is told that it is one (projectPractice, and `practice:
 *   true` on what the projections of a person's own lists say of it).
 *
 * `practiceOf` is the id of the conference it was copied from. It is written once, by the
 * command that makes a practice conference, and is no setting.
 */

/** What is read of a conference here. */
export type PracticeGlance = { id: string; phase: string; practiceOf?: string | null };

export const isPractice = (conference: { practiceOf?: string | null }): boolean =>
  conference.practiceOf !== null && conference.practiceOf !== undefined;

/**
 * Whether the viewer holds a role in the conference: any role (a chair, an admin, a track
 * chair, a reviewer), or they are a site admin, who runs every conference, or one of its test
 * people (spec 04), who exist there and nowhere else. An agent is its token's conference's:
 * its owner's role there, and nothing at any other.
 */
function holdsRoleAt(viewer: Viewer, conferenceId: string): boolean {
  if (viewer.kind === "agent" && viewer.conferenceId !== conferenceId) return false;
  const person = actingPerson(viewer);
  if (!person) return false;
  if (person.testOf) return person.testOf === conferenceId;
  return person.siteAdmin || person.grants.some((grant) => grant.conferenceId === conferenceId);
}

/**
 * Whether a conference is in the lists and menus the viewer is shown: the list of
 * conferences, the front page, any index. A conference they may not see is in none. A
 * practice conference is in them only for whoever holds a role in it, and is marked there.
 *
 * It says nothing about what may be opened: an address is answered by seesConference.
 */
export function listsConference(viewer: Viewer, conference: PracticeGlance): boolean {
  if (!seesConference(viewer, conference)) return false;
  return !isPractice(conference) || holdsRoleAt(viewer, conference.id);
}

/**
 * What a screen that belongs to a conference is told about its being a practice conference,
 * for the banner every such screen has: that it is one, and where the real conference is.
 * For whoever may see the conference; null for whoever may not.
 *
 * `source` is the conference it was copied from, as the caller read it. It is named only to
 * someone who may see it (a real conference that is still a draft is not given away by its
 * copy), and only if it is that conference and a real one.
 */
export type PracticeView =
  | { view: "practice"; practice: false }
  | {
      view: "practice";
      practice: true;
      of: { slug: string; title: ConferenceConfig["title"]; defaultLanguage: string } | null;
    };

export function projectPractice(
  viewer: Viewer,
  conference: PracticeGlance,
  source: (PracticeGlance & { slug: string; config: ConferenceConfig }) | null,
): PracticeView | null {
  if (!seesConference(viewer, conference)) return null;
  if (!isPractice(conference)) return { view: "practice", practice: false };
  const real =
    source &&
    source.id === conference.practiceOf &&
    !isPractice(source) &&
    seesConference(viewer, source)
      ? source
      : null;
  return {
    view: "practice",
    practice: true,
    of: real
      ? {
          slug: real.slug,
          title: { ...real.config.title },
          defaultLanguage: real.config.defaultLanguage,
        }
      : null,
  };
}
