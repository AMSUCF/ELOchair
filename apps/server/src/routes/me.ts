import {
  isPractice,
  projectManaged,
  projectMenu,
  projectSelf,
  projectSubmission,
} from "@elochair/policy";
import {
  AnswerInvitationInput,
  isCallOpen,
  NotificationChoicesInput,
  ProfileInput,
  ProfileNameInput,
} from "@elochair/schema";
import { and, eq, exists, inArray, sql } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { getCookie } from "hono/cookie";
import { audit } from "../audit";
import { endActing, SESSION_COOKIE } from "../auth";
import type { AppEnv } from "../context";
import { conferences, contributions, people, submissions } from "../db/schema";
import {
  type ConferenceRow,
  getConferenceById,
  getPerson,
  listConferences,
  loadSubmissionRecords,
  rememberSiteLanguage,
} from "../repo";
import { readEmailChoices, saveEmailChoices } from "../services/notifications";
import { myReviews } from "../services/reviews";
import { ownCapCount } from "../services/submissions";
import { person, Refusal, siteLanguage, writer } from "./common";
import { answerInvitation } from "./invitations";

/** Your submissions (and invitations), grouped with what you need to know about each call. */
async function mine(c: Context<AppEnv>, statuses: ("invited" | "confirmed")[]) {
  const viewer = person(c);
  const deps = c.get("deps");
  const rows = await deps.db
    .select({ submissionId: contributions.submissionId, conferenceId: submissions.conferenceId })
    .from(contributions)
    .innerJoin(submissions, eq(submissions.id, contributions.submissionId))
    .where(
      and(eq(contributions.personId, viewer.personId), inArray(contributions.status, statuses)),
    );
  const byConference = new Map<string, Set<string>>();
  for (const r of rows)
    byConference.set(
      r.conferenceId,
      (byConference.get(r.conferenceId) ?? new Set()).add(r.submissionId),
    );
  const conferences = (await listConferences(deps.db)).filter((k) => byConference.has(k.id));
  const now = deps.now();
  const items = [];
  for (const k of conferences) {
    // A test person's proposals are test proposals, at its own conference (spec 04).
    const records = await loadSubmissionRecords(
      deps.db,
      k as ConferenceRow,
      undefined,
      viewer.testOf === k.id ? "test" : "real",
    );
    const wanted = byConference.get(k.id) ?? new Set();
    const capCount = ownCapCount(records, viewer.personId, null);
    for (const r of records.filter((x) => wanted.has(x.submission.id))) {
      const submission = projectSubmission(viewer, r);
      if (!submission) continue;
      items.push({
        conference: {
          slug: k.slug,
          title: k.config.title,
          timezone: k.config.timezone,
          submissionsClose: k.config.deadlines.submissionsClose,
          callOpen: isCallOpen(k.config, k.phase, now),
          presenterCap:
            k.config.rules.presenterCap && capCount !== null
              ? { count: capCount, max: k.config.rules.presenterCap.max }
              : null,
          // What is of a practice conference is marked among a person's own (spec 07).
          ...(isPractice(k) ? { practice: true as const } : {}),
        },
        submission,
      });
    }
  }
  return items;
}

// (Every answer under /api/me says `Cache-Control: no-store`: app.ts, where the routes are hung.)
export const meRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const viewer = c.get("viewer");
    const { db } = c.get("deps");
    if (viewer.kind === "public") return c.json({ error: "unauthenticated" }, 401);

    const conferences = await listConferences(db);
    const slugs = new Map(conferences.map((k) => [k.id, k.slug]));
    const byId = new Map(conferences.map((k) => [k.id, k]));
    if (viewer.kind === "agent") {
      return c.json({
        kind: "agent",
        tier: viewer.tier,
        conference: slugs.get(viewer.conferenceId) ?? null,
        ownerId: viewer.owner.personId,
      });
    }
    const p = await getPerson(db, viewer.personId);
    return c.json({
      kind: "person",
      person: p && projectSelf(viewer, p),
      siteAdmin: viewer.siteAdmin,
      // Each role of theirs, with what the account page calls it: the conference by its
      // title, and what the role is for (a reviewer's committees, a track chair's tracks) by
      // their names. Their own roles, at conferences they hold one at: nothing else is read.
      roles: viewer.grants.map((g) => {
        const config = byId.get(g.conferenceId)?.config;
        const named =
          g.role === "reviewer"
            ? config?.reviewPools
            : g.role === "track_chair"
              ? config?.tracks
              : undefined;
        return {
          conference: slugs.get(g.conferenceId) ?? null,
          role: g.role,
          scope: g.scope,
          ...(byId.get(g.conferenceId)?.practiceOf ? { practice: true as const } : {}),
          ...(config
            ? {
                title: config.title,
                defaultLanguage: config.defaultLanguage,
                scopeNames: g.scope.map((key) => ({
                  key,
                  name: named?.find((x) => x.key === key)?.name ?? null,
                })),
              }
            : {}),
        };
      }),
      // Test people (spec 04): the conference this person is a test person of, and whether
      // this is a chair's session acting as them. A page reads the first to know that the
      // call does not bind them there; the frame reads the second, from /menu.
      testOf: viewer.testOf ? (slugs.get(viewer.testOf) ?? null) : null,
      acting: viewer.acting ? { conference: slugs.get(viewer.acting.conferenceId) ?? null } : null,
    });
  })
  // What the page's frame asks about whoever is looking, signed in or not (projectMenu): who
  // is signed in, for the link to their account, and whether the main menu offers "My
  // submissions" (they are on a proposal, or invited to one: what that page lists) and "My
  // reviews". The public and an agent are told that nobody is signed in, and nothing is read.
  // It is asked on every page, so a person costs one read: the two fields the frame shows of
  // them, and whether there is any proposal of theirs.
  // It also says what "Manage conference" in the menu leads to. For that, someone who holds a
  // role that manages (a chair, an admin, a track chair, a site admin) costs one read more:
  // each conference's address and phase, from which the projection keeps theirs. Nobody else
  // causes that read.
  .get("/menu", async (c) => {
    const viewer = c.get("viewer");
    if (viewer.kind !== "person") return c.json(projectMenu(viewer, null, { submissions: false }));
    const { db } = c.get("deps");
    const theirs = db
      .select({ one: sql`1` })
      .from(contributions)
      .where(
        and(
          eq(contributions.personId, people.id),
          inArray(contributions.status, ["invited", "confirmed"]),
        ),
      );
    const [own] = await db
      .select({
        id: people.id,
        displayName: people.displayName,
        email: people.email,
        submissions: sql<boolean>`${exists(theirs)}`,
      })
      .from(people)
      .where(eq(people.id, viewer.personId));
    const mayManage =
      viewer.siteAdmin ||
      viewer.grants.some((g) => ["admin", "chair", "track_chair"].includes(g.role));
    const all = mayManage
      ? await db
          .select({
            id: conferences.id,
            slug: conferences.slug,
            phase: conferences.phase,
            practiceOf: conferences.practiceOf,
          })
          .from(conferences)
      : [];
    return c.json(
      projectMenu(viewer, own ?? null, {
        submissions: own?.submissions === true,
        conferences: all,
        actingAt: viewer.acting ? await getConferenceById(db, viewer.acting.conferenceId) : null,
      }),
    );
  })
  // "Return to yourself" (spec 04): the session stops acting as a test person, and is its
  // own person's again. For the acting session itself, which is the test person here; for
  // anyone else there is nothing to end.
  .post("/acting/end", async (c) => {
    const viewer = c.get("viewer");
    const token = getCookie(c, SESSION_COOKIE);
    if (viewer.kind !== "person" || !viewer.acting || !token) {
      throw new Refusal(409, "not_acting");
    }
    const deps = c.get("deps");
    const was = await endActing(deps.db, token);
    if (was) {
      await audit(deps.db, viewer, {
        action: "test_person.acting_ended",
        conferenceId: viewer.acting.conferenceId,
        targetType: "person",
        targetId: was,
        details: { reason: "returned" },
      });
    }
    return c.body(null, 204);
  })
  // The conferences the person manages, for the list that "Manage conference" leads to
  // (projectManaged). In person: an agent manages nothing, and is refused as the public is.
  .get("/conferences", async (c) =>
    c.json(projectManaged(person(c), await listConferences(c.get("deps").db))),
  )
  .get("/submissions", async (c) => c.json({ items: await mine(c, ["invited", "confirmed"]) }))
  .get("/invitations", async (c) => c.json({ items: await mine(c, ["invited"]) }))
  // "My reviews" (spec 03, §1.4): the person's own assignments, at each conference where they
  // review and reviewers can read. In person: an agent has no reviews, and reads nobody's.
  .get("/reviews", async (c) =>
    c.json({ conferences: await myReviews(c.get("deps").db, person(c)) }),
  )
  // The person's own choices about the emails of the review phase (spec 03, §1.7), at each
  // conference where they review or chair. In person: an agent gets no email and has no choice
  // to see (401, as for the public) or to make (403 `agents_read_only`).
  .get("/notifications", async (c) =>
    c.json({ conferences: await readEmailChoices(c.get("deps").db, person(c)) }),
  )
  .put("/notifications/:slug", async (c) => {
    const viewer = writer(c);
    const input = NotificationChoicesInput.parse(await c.req.json());
    return c.json(await saveEmailChoices(c.get("deps"), viewer, c.req.param("slug"), input));
  })
  .post("/invitations/:submissionId/answer", async (c) => {
    const viewer = writer(c);
    const input = AnswerInvitationInput.parse(await c.req.json());
    const answer = await answerInvitation(c.get("deps"), {
      submissionId: c.req.param("submissionId"),
      personId: viewer.personId,
      input,
      acting: viewer.acting,
      // Answered in the app, by the person themself (or as the test person a chair views as,
      // whose row it then is).
      language: { own: true, page: siteLanguage(c), invitation: null },
    });
    return c.json({ answer });
  })
  // The name alone (review of pull request 68, RC-github---amsucf-elochair-68-007). The start
  // form asks someone whose account has no name for it. It used to send the whole profile
  // back as the page had been shown it, and so put back whatever was saved since in another
  // tab. One field is written here; the rest of the row is not read from the request at all.
  .put("/profile/name", async (c) => {
    const viewer = writer(c);
    const { displayName } = ProfileNameInput.parse(await c.req.json());
    const { db } = c.get("deps");
    const before = await getPerson(db, viewer.personId);
    await db.update(people).set({ displayName }).where(eq(people.id, viewer.personId));
    // Their own request, signed in as them: the language of the page is remembered.
    await rememberSiteLanguage(db, viewer.personId, siteLanguage(c));
    const after = await getPerson(db, viewer.personId);
    await audit(db, viewer, {
      action: "person.profile_updated",
      targetType: "person",
      targetId: viewer.personId,
      details: { changed: before?.displayName === after?.displayName ? [] : ["displayName"] },
    });
    return c.json(after && projectSelf(viewer, after));
  })
  .put("/profile", async (c) => {
    const viewer = writer(c);
    const input = ProfileInput.parse(await c.req.json());
    const { db } = c.get("deps");
    const before = await getPerson(db, viewer.personId);
    await db
      .update(people)
      .set({
        displayName: input.displayName,
        affiliation: input.affiliation,
        country: input.country,
        languages: input.languages,
        pronouns: input.pronouns,
        orcid: input.orcid,
        bios: input.bios,
      })
      .where(eq(people.id, viewer.personId));
    // The language of the page the profile was saved on is the language of their mail where
    // the languages they list name none of the three (mailLanguageFor in packages/schema).
    await rememberSiteLanguage(db, viewer.personId, siteLanguage(c));
    const after = await getPerson(db, viewer.personId);
    const changed =
      before && after
        ? (Object.keys(input) as (keyof typeof input)[]).filter(
            (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]),
          )
        : [];
    await audit(db, viewer, {
      action: "person.profile_updated",
      targetType: "person",
      targetId: viewer.personId,
      details: { changed },
    });
    return c.json(after && projectSelf(viewer, after));
  });
