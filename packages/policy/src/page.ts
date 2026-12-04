import {
  type ConferenceLook,
  type ConferencePage,
  type FileKind,
  type LookBase,
  pageImageIds,
} from "@elochair/schema";
import { actingPerson, isConferenceChair, type PersonViewer, PUBLIC, type Viewer } from "./viewer";

/*
 * Who reads and writes a conference's own page (spec 06).
 *
 * - **Writing** is for the conference's chairs (with its admins and the site admins, one
 *   group), in person: the draft, publishing it, bringing back the previous page, adding a
 *   picture. Never an agent, whatever its tier and whoever it acts for; never a track chair,
 *   a reviewer or a test person.
 * - **The published page** is read by everyone who may see the conference at all: the public
 *   once the conference is no longer a draft, and an agent as the public. It is public
 *   content, like the conference's configuration.
 * - **The draft**, the page that was published before, and everything about who changed what
 *   are for the same chairs, in person, and nobody else: an agent is given the published page
 *   only.
 * - **A picture** is public only while a public conference shows it to everyone: its
 *   published page uses it, or its look has it as its logo. Only then is the answer the same
 *   for everyone, and only then may it be kept by a browser or by anything on the way. A chair
 *   in person is also given the pictures no published page uses (the draft's, the previous
 *   page's, one that was just added and is not placed yet), and whoever may see a draft
 *   conference the pictures of its page: each as an answer of their own, which nothing keeps
 *   (pageImageAccess).
 * - **The look** (spec 06, step 3) is read by everyone who may see the conference, and changed
 *   by the same chairs, in person.
 */

/** A chair of the conference, in person: who may change its page and read its draft. */
export function canEditPage(viewer: Viewer, conferenceId: string): viewer is PersonViewer {
  return viewer.kind === "person" && isConferenceChair(viewer, conferenceId);
}

/**
 * Whether a viewer may see a conference at all: a draft conference does not exist for anyone
 * but its chairs (and their agents, for that conference) and its test people.
 */
export function seesConference(viewer: Viewer, conference: { id: string; phase: string }): boolean {
  if (conference.phase !== "draft") return true;
  if (viewer.kind === "person" && viewer.testOf === conference.id) return true;
  if (viewer.kind === "agent" && viewer.conferenceId !== conference.id) return false;
  const person = actingPerson(viewer);
  return person !== null && isConferenceChair(person, conference.id);
}

/** What the server holds of a conference's page: its three pages, and the pictures. */
export type PageRecord = {
  conference: { id: string; phase: string };
  version: number;
  draft: ConferencePage;
  published: ConferencePage | null;
  previous: ConferencePage | null;
  publishedAt: string | null;
  draftSavedAt: string | null;
  /** Whether the draft is the published page, to the letter. */
  draftIsPublished: boolean;
  images: PageImage[];
  /** The picture the conference's look has as its logo, if it has one. */
  logo?: string | null;
};

/** A picture the conference added for its page, as the server holds it. */
export type PageImage = {
  id: string;
  kind: FileKind;
  bytes: number;
  width: number;
  height: number;
  /** What was written of it when it was added. */
  description: string;
  addedAt: string;
};

/** What a page is told of a picture so that it can keep its place before it has loaded. */
export type PagePictureSize = { width: number; height: number };

/** A conference's page as everyone is given it: the published page, and its pictures' sizes. */
export type PublicPageView = {
  page: ConferencePage | null;
  pictures: Record<string, PagePictureSize>;
};

const sizes = (
  page: ConferencePage | null,
  images: readonly PageImage[],
): Record<string, PagePictureSize> => {
  if (!page) return {};
  const used = new Set(pageImageIds(page));
  return Object.fromEntries(
    images.filter((i) => used.has(i.id)).map((i) => [i.id, { width: i.width, height: i.height }]),
  );
};

/**
 * The published page, for whoever may see the conference; null for whoever may not. An
 * allow-list: the page as it was published and, of each picture it uses, its width and its
 * height. Nothing of the draft, of the page before, of who wrote either, and nothing of a
 * picture the published page does not use.
 */
export function projectPublicPage(viewer: Viewer, rec: PageRecord): PublicPageView | null {
  if (!seesConference(viewer, rec.conference)) return null;
  return { page: rec.published, pictures: sizes(rec.published, rec.images) };
}

/** A picture as a chair is shown it in the editor. */
export type PageImageView = PageImage & {
  /** Where it is used: on the page being edited, on the public page, on the one before. */
  draft: boolean;
  published: boolean;
  previous: boolean;
};

/** The editor's view: the draft and what surrounds it, for a chair in person. */
export type PageDraftView = {
  version: number;
  draft: ConferencePage;
  published: ConferencePage | null;
  /** Whether there is a page from before the published one to bring back. */
  hasPrevious: boolean;
  publishedAt: string | null;
  draftSavedAt: string | null;
  draftIsPublished: boolean;
  images: PageImageView[];
};

/** The draft and what surrounds it, for a chair of the conference in person; null otherwise. */
export function projectPageDraft(viewer: Viewer, rec: PageRecord): PageDraftView | null {
  if (!canEditPage(viewer, rec.conference.id)) return null;
  const used = (page: ConferencePage | null) => new Set(page ? pageImageIds(page) : []);
  const [draft, published, previous] = [used(rec.draft), used(rec.published), used(rec.previous)];
  return {
    version: rec.version,
    draft: rec.draft,
    published: rec.published,
    hasPrevious: rec.previous !== null,
    publishedAt: rec.publishedAt,
    draftSavedAt: rec.draftSavedAt,
    draftIsPublished: rec.draftIsPublished,
    images: rec.images.map((i) => ({
      id: i.id,
      kind: i.kind,
      bytes: i.bytes,
      width: i.width,
      height: i.height,
      description: i.description,
      addedAt: i.addedAt,
      draft: draft.has(i.id),
      published: published.has(i.id),
      previous: previous.has(i.id),
    })),
  };
}

/**
 * How a viewer is given one picture of a conference's page:
 * - `public`: what someone with no session is given: the published page uses the picture, and
 *   the conference is public. The answer is then the same for everyone who asks, and only
 *   then may a browser, or whatever is on the way, keep it and show it to someone else.
 * - `private`: given to whoever asks, as their own answer, which is kept by nothing:
 *   - to a chair of the conference in person, every picture the conference holds (the
 *     draft's, the previous page's, one that was just added and is not placed yet);
 *   - to whoever may see a conference that is still a draft (its chairs, their agents for it,
 *     its test people), the pictures its published page uses.
 * - `none`: everyone else, and a picture that is not this conference's.
 *
 * Never `public` because of who asks: a picture of a draft conference that its chair is shown
 * must not be found in a cache by someone who is not.
 */
export type PageImageAccess = "public" | "private" | "none";
export function pageImageAccess(viewer: Viewer, rec: PageRecord, imageId: string): PageImageAccess {
  if (!rec.images.some((i) => i.id === imageId)) return "none";
  // Shown to everyone who may see the conference: a picture the published page uses, and
  // the logo of the conference's look, which is in the header of its pages.
  const shown =
    (rec.published ? pageImageIds(rec.published).includes(imageId) : false) || rec.logo === imageId;
  // Decided as for someone with no session, whoever is asking.
  if (shown && seesConference(PUBLIC, rec.conference)) return "public";
  if (canEditPage(viewer, rec.conference.id)) return "private";
  return shown && seesConference(viewer, rec.conference) ? "private" : "none";
}

/** A conference's look as the server holds it. */
export type LookRecord = {
  conference: { id: string; phase: string };
  /** The look the conference's own is laid over: the app's plain one, or one it ships. */
  base: LookBase;
  version: number;
  look: ConferenceLook;
  /** The logo, if the look names one that the conference holds. */
  logo: PageImage | null;
};

/** A conference's look as everyone is given it. */
export type LookView = {
  base: LookBase;
  version: number;
  look: ConferenceLook;
  /** The logo: its id, its size, and what it shows (its text alternative). */
  logo: { id: string; width: number; height: number; description: string } | null;
};

/**
 * The look of a conference, for whoever may see the conference; null for whoever may not. It
 * is what its pages wear, so it is as public as they are. An allow-list: the choices, and of
 * the logo what a page needs to show it.
 */
export function projectLook(viewer: Viewer, rec: LookRecord): LookView | null {
  if (!seesConference(viewer, rec.conference)) return null;
  return {
    base: rec.base,
    version: rec.version,
    look: rec.look,
    logo: rec.logo
      ? {
          id: rec.logo.id,
          width: rec.logo.width,
          height: rec.logo.height,
          description: rec.logo.description,
        }
      : null,
  };
}

/** A chair of the conference, in person: who may change its look. The page's own rule. */
export const canEditLook = canEditPage;
