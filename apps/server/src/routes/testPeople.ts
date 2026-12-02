import { mayActAsTestPerson } from "@elochair/policy";
import { SendDecisionsInput } from "@elochair/schema";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { z } from "zod";
import { audit } from "../audit";
import { beginActing, SESSION_COOKIE } from "../auth";
import type { AppEnv } from "../context";
import type { Db } from "../db/client";
import { sendConfirmation, sendDecisions } from "../services/decisions";
import { stillChair } from "../services/roles";
import {
  ensureTestPeople,
  KEPT_MAIL_PAGE,
  keptMail,
  listTestPeople,
  resetTestData,
  testDataCounts,
} from "../services/testPeople";
import { idParam, Refusal, writer } from "./common";
import { chairInPerson } from "./conferences";

/*
 * Test people (spec 04), under /api/conferences/:slug/test-people. Every route is for a chair
 * of that conference, in person (chairInPerson: the chair and admin roles and the site admins,
 * one group): 404 for a draft conference the person cannot see, 403 for anyone else, an agent
 * of either tier among them. A session that is acting as a test person is that test person,
 * who chairs nothing: it is refused here like anyone else, until it has returned to itself
 * (POST /api/me/acting/end, in routes/me.ts).
 */

const Offset = z.coerce.number().int().min(0).max(100_000).default(0);

export const testPeopleRoutes = new Hono<AppEnv>()
  // The page: the conference's test people (made on the first visit), how much test data
  // there is, and the first page of the mail kept for them.
  .get("/", async (c) => {
    const { viewer, k } = await chairInPerson(c);
    const { db } = c.get("deps");
    const testPeople = await ensureTestPeople(db, k, viewer);
    return c.json({
      view: "test_people",
      people: testPeople,
      counts: await testDataCounts(db, k),
      mail: await keptMail(db, k, 0),
      mailPageSize: KEPT_MAIL_PAGE,
    });
  })
  .get("/mail", async (c) => {
    const { k } = await chairInPerson(c);
    return c.json(await keptMail(c.get("deps").db, k, Offset.parse(c.req.query("offset"))));
  })
  // "View as": this session acts as the test person from now on, on every page, until it
  // returns to itself. Checked here, and again on every request while it lasts (auth.ts).
  .post("/:personId/act", async (c) => {
    const { viewer, k } = await chairInPerson(c);
    writer(c);
    const deps = c.get("deps");
    const personId = idParam(c.req.param("personId"));
    // Among the test people that are there: the page makes them, and this makes nobody.
    const target = (await listTestPeople(deps.db, k)).find((p) => p.id === personId);
    // Another conference's test person, a real person, nobody: none of them is here.
    if (!target || !mayActAsTestPerson(viewer, k.id)) throw new Refusal(404, "not_found");
    const token = getCookie(c, SESSION_COOKIE);
    if (!token) throw new Refusal(401, "unauthenticated");
    // Written because the caller is a chair: read again under the roles lock, in the
    // transaction that writes it (stillChair), so that a chair removed meanwhile begins nothing.
    await deps.db.transaction(async (txRaw) => {
      const tx = txRaw as unknown as Db;
      await stillChair(tx, viewer, k.id);
      if (!(await beginActing(tx, token, target.id))) throw new Refusal(401, "unauthenticated");
      await audit(tx, viewer, {
        action: "test_person.acting_began",
        conferenceId: k.id,
        targetType: "person",
        targetId: target.id,
      });
    });
    return c.json({ acting: { id: target.id, name: target.name, conference: k.slug } });
  })
  // "Send the test decisions": the decisions recorded on the conference's test proposals, in a
  // step of their own. It is the real send's code with the test world as its input
  // (services/decisions.ts): it never counts, lists or sends a real decision, the real send on
  // the Decisions page never one of these, and neither takes the other's token. Whatever the
  // phase. First what it would do now (the numbers, the three emails as they will read, and
  // the token a send has to name), then the send itself.
  .get("/decisions", async (c) => {
    const { viewer, k } = await chairInPerson(c);
    const view = await sendConfirmation(c.get("deps").db, viewer, k, "test");
    if (!view) throw new Refusal(403, "forbidden");
    return c.json(view);
  })
  .post("/decisions/send", async (c) => {
    const { viewer, k } = await chairInPerson(c);
    writer(c);
    const input = SendDecisionsInput.parse(await c.req.json());
    return c.json(
      await sendDecisions(c.get("deps"), viewer, k, { token: input.token, world: "test" }),
    );
  })
  // Remove the conference's test data. The page says first what will go (the counts above).
  .post("/reset", async (c) => {
    const { viewer, k } = await chairInPerson(c);
    writer(c);
    const { db, files, now } = c.get("deps");
    return c.json(await resetTestData(db, k, viewer, { files, now: now() }));
  });
