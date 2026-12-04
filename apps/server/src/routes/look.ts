import { canEditLook, projectLook, seesConference } from "@elochair/policy";
import { LookInput } from "@elochair/schema";
import { Hono } from "hono";
import type { AppEnv } from "../context";
import { getConference } from "../repo";
import { loadLookRecord, saveLook } from "../services/look";
import { Refusal, writer } from "./common";
import { chairInPerson } from "./conferences";

/*
 * A conference's look (spec 06, step 3), mounted at /api/conferences/:slug/look.
 *
 * - GET /   the look its pages wear, for everyone who may see the conference
 * - PUT /   change it: a chair of the conference in person, never an agent
 *
 * Who may do which is packages/policy/src/page.ts (projectLook, canEditLook).
 */
export const lookRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const k = await getConference(c.get("deps").db, c.req.param("slug") ?? "");
    const viewer = c.get("viewer");
    // A draft conference does not exist for people who cannot see it.
    if (!k || !seesConference(viewer, k)) throw new Refusal(404, "not_found");
    const view = projectLook(viewer, await loadLookRecord(c.get("deps").db, k));
    if (!view) throw new Refusal(404, "not_found");
    return c.json(view);
  })
  .put("/", async (c) => {
    const { viewer, k } = await chairInPerson(c);
    if (!canEditLook(viewer, k.id)) throw new Refusal(403, "forbidden");
    writer(c);
    const deps = c.get("deps");
    const input = LookInput.parse(await c.req.json());
    await saveLook(deps.db, viewer, k, input, deps.now());
    const view = projectLook(viewer, await loadLookRecord(deps.db, k));
    if (!view) throw new Refusal(403, "forbidden");
    return c.json(view);
  });
