import type { ChairSubmission } from "@elochair/policy";
import { projectSubmission } from "@elochair/policy";
import { Hono } from "hono";
import { z } from "zod";
import { audit } from "../audit";
import type { AppEnv } from "../context";
import { loadSubmissionRecords } from "../repo";
import { termsToReconcile, workFormats, workOf, worksCsv, worksIn } from "../services/works";
import { Refusal } from "./common";
import { chairInPerson } from "./conferences";

/*
 * "Works for The NEXT" (spec 08, §3), mounted at /api/conferences/:slug/works.
 *
 * - GET /          how many works there are to export, and the terms people typed that are
 *                  in no list, for the chairs or the archive to reconcile
 * - GET /export    the works, as JSON or as CSV, under ELMS's own field names
 *
 * For the conference's chairs, in person: never an agent, never a track chair. What a chair
 * may not see of a proposal (their own, one they have a conflict with) is not in it, because
 * it is built from what the policy hands a chair (projectSubmission), and from nothing else.
 */

const Asked = z.object({
  format: z.enum(["json", "csv"]).default("json"),
  which: z.enum(["all", "accepted"]).default("all"),
});

export const worksRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const { viewer, k } = await chairInPerson(c);
    const proposals = await chairs(c.get("deps").db, viewer, k);
    const all = worksIn(k.config, proposals, "all");
    return c.json({
      view: "works",
      formats: workFormats(k.config),
      works: { all: all.length, accepted: worksIn(k.config, proposals, "accepted").length },
      reconcile: termsToReconcile(all.map((p) => workOf(k.config, p))),
    });
  })
  .get("/export", async (c) => {
    const { viewer, k } = await chairInPerson(c);
    const asked = Asked.safeParse(c.req.query());
    if (!asked.success) throw new Refusal(400, "invalid");
    const { format, which } = asked.data;
    const { db } = c.get("deps");
    const works = worksIn(k.config, await chairs(db, viewer, k), which).map((p) =>
      workOf(k.config, p),
    );
    // What was asked for and how many works: never a word of any.
    await audit(db, viewer, {
      action: "works.exported",
      conferenceId: k.id,
      targetType: "conference",
      targetId: k.id,
      details: { format, which, works: works.length },
    });
    c.header("Cache-Control", "no-store");
    c.header("Content-Disposition", `attachment; filename="${k.slug}-works-${which}.${format}"`);
    if (format === "csv") {
      c.header("Content-Type", "text/csv; charset=utf-8");
      return c.body(worksCsv(k.config, works));
    }
    return c.json({
      schema: "ELMS (The NEXT), as read 2026-12-04",
      conference: k.slug,
      which,
      works,
    });
  });

/** Every proposal of the conference as this chair is given it; none they may not see. */
async function chairs(
  db: AppEnv["Variables"]["deps"]["db"],
  viewer: Parameters<typeof projectSubmission>[0],
  k: Awaited<ReturnType<typeof chairInPerson>>["k"],
): Promise<ChairSubmission[]> {
  const records = await loadSubmissionRecords(db, k);
  return records
    .map((rec) => projectSubmission(viewer, rec))
    .filter((p): p is ChairSubmission => p?.view === "chair");
}
