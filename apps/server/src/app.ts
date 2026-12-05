import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PUBLIC, type Viewer } from "@elochair/policy";
import { ALIAS, isReservedSegment, visitorLanguage } from "@elochair/schema";
import { getConnInfo } from "@hono/node-server/conninfo";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { ZodError } from "zod";
import { audit } from "./audit";
import { SESSION_COOKIE, sessionViewer, tokenViewer } from "./auth";
import type { AppEnv, Deps, Exposure } from "./context";
import { mcpHandler } from "./mcp";
import { pageMeta, ROBOTS_HIDDEN, withMeta } from "./pageMeta";
import { conferenceByAlias } from "./repo";
import { assignmentRoutes } from "./routes/assignments";
import { authRoutes } from "./routes/auth";
import { Refusal } from "./routes/common";
import { conferenceRoutes } from "./routes/conferences";
import { authorDecisionRoutes, decisionRoutes } from "./routes/decisions";
import { FILE_PATH, fileRoutes, UPLOAD_PATH } from "./routes/files";
import { invitationRoutes } from "./routes/invitations";
import { lookRoutes } from "./routes/look";
import { meRoutes } from "./routes/me";
import { PAGE_DRAFT_PATH, PAGE_IMAGE_PATH, PAGE_UPLOAD_PATH, pageRoutes } from "./routes/page";
import { peopleRoutes, roleInvitationRoutes } from "./routes/people";
import { reviewRoutes } from "./routes/reviews";
import { submissionRoutes } from "./routes/submissions";
import { testRoutes } from "./routes/testing";
import { testPeopleRoutes } from "./routes/testPeople";
import { worksRoutes } from "./routes/works";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** The address of the preview of a conference's page, in each language of the site. */
const PREVIEW_DOCUMENT = /^\/(?:en|es|pt)\/c\/[^/]+\/page\/preview\/?$/;

function clientIp(c: Parameters<MiddlewareHandler<AppEnv>>[0], trustProxy: boolean): string {
  if (trustProxy) {
    const fwd = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
    if (fwd) return fwd;
  }
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown"; // app.request() in tests has no socket
  }
}

/**
 * Who is asking. Bearer tokens are agents; the session cookie is a person (public listener only).
 * Tier C (content) tokens are refused on the public listener: that is the technical half of
 * "content stays local". The internal listener is bound to loopback / the private network.
 */
function resolveViewer(deps: Deps, exposure: Exposure): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.set("deps", deps);
    c.set("exposure", exposure);
    c.set("clientIp", clientIp(c, deps.env.TRUST_PROXY));
    const now = deps.now();
    const auth = c.req.header("authorization");
    let viewer: Viewer = PUBLIC;

    if (auth?.startsWith("Bearer ")) {
      const agent = await tokenViewer(deps.db, auth.slice("Bearer ".length).trim(), now);
      if (!agent) return c.json({ error: "invalid_token" }, 401);
      if (agent.tier === "C" && exposure === "public") {
        await audit(deps.db, agent, {
          action: "agent.refused_tier_c_on_public",
          conferenceId: agent.conferenceId,
          details: { method: c.req.method, path: c.req.path },
        });
        return c.json(
          {
            error: "tier_c_internal_only",
            message:
              "Content-tier (C) tokens only work on the internal listener, for local models. Use a tier M token here.",
          },
          403,
        );
      }
      viewer = agent;
    } else if (exposure === "public") {
      const session = getCookie(c, SESSION_COOKIE);
      if (session) viewer = (await sessionViewer(deps.db, session, now)) ?? PUBLIC;
    } else {
      return c.json(
        { error: "token_required", message: "The internal listener only serves agents." },
        401,
      );
    }
    c.set("viewer", viewer);
    await next();
  };
}

/**
 * An upload: a request whose body is a file, and not JSON. A picture for a proposal (spec 05,
 * §1.5), and a picture for a conference's page (spec 06, §1.4).
 */
const isUpload = (c: { req: { method: string; path: string } }) =>
  c.req.method === "POST" && (UPLOAD_PATH.test(c.req.path) || PAGE_UPLOAD_PATH.test(c.req.path));

/**
 * Cookie-authenticated writes must come from the app's own origin and be JSON. An upload's
 * body is the file itself, sent as `application/octet-stream` and as nothing else: a kind of
 * body that no form on another site can send, and that a page elsewhere cannot send without
 * asking first, which this server never grants. What kind of file it is, is found by reading
 * it (services/images.ts); the header says nothing about that.
 */
function csrf(deps: Deps): MiddlewareHandler<AppEnv> {
  const allowed = new URL(deps.env.APP_ORIGIN).origin;
  return async (c, next) => {
    if (MUTATING.has(c.req.method) && c.get("viewer").kind !== "agent") {
      if (c.req.header("origin") !== allowed) return c.json({ error: "bad_origin" }, 403);
      const type = c.req.header("content-type");
      if (isUpload(c)) {
        if (type !== "application/octet-stream") {
          return c.json({ error: "octet_stream_required" }, 415);
        }
      } else if (!type?.startsWith("application/json")) {
        return c.json({ error: "json_required" }, 415);
      }
    }
    await next();
  };
}

/** Every agent request is recorded: who, which token and tier, what, and the outcome. */
function auditAgents(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    await next();
    const viewer = c.get("viewer");
    if (viewer?.kind === "agent") {
      await audit(c.get("deps").db, viewer, {
        action: "agent.request",
        conferenceId: viewer.conferenceId,
        details: { method: c.req.method, path: c.req.path, status: c.res.status },
      });
    }
  };
}

export function createApp(deps: Deps, exposure: Exposure) {
  const app = new Hono<AppEnv>();

  app.onError((err, c) => {
    if (err instanceof Refusal) return c.json({ error: err.code, ...err.extra }, err.status);
    if (err instanceof ZodError) {
      return c.json(
        {
          error: "invalid",
          issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
        400,
      );
    }
    if (err instanceof SyntaxError) return c.json({ error: "invalid_json" }, 400);
    if (err instanceof HTTPException) return err.getResponse();
    console.error(err);
    return c.json({ error: "internal" }, 500);
  });

  // A proposal's file (spec 05, §1.5) is never a page. Every answer from the address a file is
  // read from says so, a refusal too, and says it last, over the headers every other answer
  // gets below: nothing in it may be run, loaded or framed, it is kept by nothing on the way
  // and by no browser, no other site may embed it, and its kind is the one it is sent under.
  app.use(FILE_PATH, async (c, next) => {
    await next();
    c.res.headers.set(
      "Content-Security-Policy",
      "default-src 'none'; sandbox; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
    );
    c.res.headers.set("X-Content-Type-Options", "nosniff");
    c.res.headers.set("Cache-Control", "private, no-store");
    c.res.headers.set("Cross-Origin-Resource-Policy", "same-origin");
  });

  // A picture of a conference's page (spec 06, §1.4) is never a page either, and says so in
  // the same way. What differs is who may keep it: one that the published page uses is public,
  // and its route says how long it may be kept; every other answer from the address (a
  // refusal, a picture only a chair is given) is kept by nothing.
  app.use(PAGE_IMAGE_PATH, async (c, next) => {
    await next();
    c.res.headers.set(
      "Content-Security-Policy",
      "default-src 'none'; sandbox; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
    );
    c.res.headers.set("X-Content-Type-Options", "nosniff");
    const kept = c.res.headers.get("Cache-Control") ?? "";
    if (c.res.status >= 400 || !kept.startsWith("public")) {
      c.res.headers.set("Cache-Control", "private, no-store");
      c.res.headers.set("Cross-Origin-Resource-Policy", "same-origin");
    } else {
      // Set after the headers every answer gets (which say "same-origin"): a public picture
      // may be shown by whoever previews a link to the page.
      c.res.headers.set("Cross-Origin-Resource-Policy", "cross-origin");
    }
  });

  // The preview of a conference's page (spec 06, step 2) is shown inside the editor, in a
  // frame: the draft as a visitor will see it, at a phone's width or a wide screen's. Its
  // document, and no other answer of the app, may be framed, and only by the app itself.
  app.use("*", async (c, next) => {
    await next();
    if (c.req.method !== "GET" || !PREVIEW_DOCUMENT.test(c.req.path)) return;
    const policy = c.res.headers.get("Content-Security-Policy");
    if (policy?.includes("frame-ancestors 'none'")) {
      c.res.headers.set(
        "Content-Security-Policy",
        policy.replace("frame-ancestors 'none'", "frame-ancestors 'self'"),
      );
    }
  });

  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
      referrerPolicy: "no-referrer",
    }),
  );

  // Whether the server is up, and whether it is taking files: "ok", why not ("store_full",
  // "disk_low", "disk_unknown": services/fileStore.ts), or "off" where it keeps none. The
  // server is healthy either way; whoever watches it can tell that uploads are being refused.
  app.get("/healthz", async (c) =>
    c.json({ ok: true, exposure, files: deps.files ? await deps.files.room() : "off" }),
  );

  // What the server says about whoever asks (/api/me) is never to be kept by anything on the
  // way: the frame of every page asks GET /api/me/menu, at the same address for everyone, and
  // the answer has a name in it. Said here, before anything below can refuse, so that every
  // refusal says it too.
  app.use("/api/me/*", async (c, next) => {
    await next();
    c.res.headers.set("Cache-Control", "no-store");
  });

  // Request bodies: 64 KB, except whole conference configurations, a conference's page (the
  // whole call, in three languages) and a pasted list of reviewers, which carries up to 200
  // people with what was typed about each (256 KB). An
  // upload is the one request that neither limit is put on here, because this middleware would
  // read a body without a stated length into memory before anyone is asked who they are. An
  // upload's body is read by its route alone (readUpload in services/files.ts), and only once
  // the route knows that the person may add a file to that proposal now and has a place for
  // it: counted byte by byte against the field's own limit, never over the largest file the
  // app takes (FILES.maxMegabytes), and given up on if it does not arrive in time. An upload
  // that is refused before that has none of its body read.
  const small = bodyLimit({
    maxSize: 64 * 1024,
    onError: (c) => c.json({ error: "too_large" }, 413),
  });
  const large = bodyLimit({
    maxSize: 256 * 1024,
    onError: (c) => c.json({ error: "too_large" }, 413),
  });
  app.use("/api/*", (c, next) =>
    isUpload(c)
      ? next()
      : /^\/api\/conferences\/[^/]+\/(config(\/preview)?|people\/invitations\/list)$/.test(
            c.req.path,
          ) || PAGE_DRAFT_PATH.test(c.req.path)
        ? large(c, next)
        : small(c, next),
  );

  app.use("/api/*", resolveViewer(deps, exposure), csrf(deps), auditAgents());
  app.route("/api/auth", authRoutes);
  app.route("/api/me", meRoutes);
  app.route("/api/conferences", conferenceRoutes);
  app.route("/api/conferences/:slug/page", pageRoutes);
  app.route("/api/conferences/:slug/look", lookRoutes);
  app.route("/api/conferences/:slug/works", worksRoutes);
  app.route("/api/conferences/:slug/people", peopleRoutes);
  app.route("/api/conferences/:slug/test-people", testPeopleRoutes);
  app.route("/api/conferences/:slug/assignments", assignmentRoutes);
  app.route("/api/conferences/:slug/decisions", decisionRoutes);
  app.route("/api/submissions", submissionRoutes);
  app.route("/api/submissions", fileRoutes);
  app.route("/api/submissions", reviewRoutes);
  app.route("/api/submissions", authorDecisionRoutes);
  app.route("/api/invitations", invitationRoutes);
  app.route("/api/role-invitations", roleInvitationRoutes);
  app.all("/api/mcp", mcpHandler);
  if (deps.env.ENABLE_TEST_ENDPOINTS) app.route("/api/_test", testRoutes);
  app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));

  // A conference's short address ("/elo27": `aliases` in its configuration, aliases.ts). The
  // server answers it itself, with a redirect to the conference's page in the visitor's
  // language, so that it works in a link preview and without scripts; whatever was asked
  // after a "?" goes along. Only a single part of an address that has the form of a short
  // address and is none of the app's own words is looked up; a conference that is still a
  // draft is not found by it, as it is not found by its own address. Anything else falls
  // through to the app, which says that there is no such page.
  if (exposure === "public") {
    const short: MiddlewareHandler<AppEnv> = async (c, next) => {
      const alias = c.req.param("alias") ?? "";
      if (!ALIAS.test(alias) || isReservedSegment(alias)) return next();
      const k = await conferenceByAlias(deps.db, alias);
      if (!k) return next();
      const lang = visitorLanguage(c.req.header("accept-language"), k.config.defaultLanguage);
      // The language depends on who asks: nothing on the way keeps the answer for another.
      c.header("Cache-Control", "no-store");
      c.header("Vary", "Accept-Language");
      // A practice conference (spec 07) is not a crawler's to follow, by any of its addresses.
      if (k.practiceOf) c.header("X-Robots-Tag", ROBOTS_HIDDEN);
      return c.redirect(`/${lang}/c/${k.slug}${new URL(c.req.url).search}`, 302);
    };
    app.get("/:alias", short);
    app.get("/:alias/", short);
  }

  const dist = deps.env.WEB_DIST;
  if (exposure === "public" && dist) {
    // (This serveStatic has no onFound hook, so caching headers are set after it runs.)
    const cacheFor = (value: string, when: (contentType: string) => boolean) =>
      (async (c, next) => {
        await next();
        if (c.res.status === 200 && when(c.res.headers.get("content-type") ?? "")) {
          c.res.headers.set("Cache-Control", value);
        }
      }) as MiddlewareHandler<AppEnv>;
    // The app's document. For the front address and for a conference's page it says what the
    // page is (spec 06, §1.8): the title, one sentence, the page's one address and what a
    // shared link shows, from the published page. Whoever previews a link runs no script.
    let indexHtml: string | undefined;
    const document: MiddlewareHandler<AppEnv> = async (c) => {
      indexHtml ??= await readFile(join(dist, "index.html"), "utf8");
      const meta = await pageMeta(
        deps.db,
        new URL(deps.env.APP_ORIGIN).origin,
        new URL(c.req.url).pathname,
        c.req.header("accept-language"),
      ).catch((err) => {
        // The app is served all the same: what a preview shows is never worth a failed page.
        console.error("the page's description could not be written", err);
        return null;
      });
      // Always asked for again, so that new deployments and a newly published page reach people.
      c.header("Cache-Control", "no-cache");
      if (meta?.noindex) c.header("X-Robots-Tag", ROBOTS_HIDDEN);
      if (meta?.varies) c.header("Vary", "Accept-Language");
      return c.html(meta ? withMeta(indexHtml, meta) : indexHtml);
    };
    // The front address is a file to the static server (index.html): answered here first.
    app.get("/", document);
    // Hashed build assets never change: cache them for a year.
    app.use(
      "/assets/*",
      cacheFor("public, max-age=31536000, immutable", () => true),
    );
    app.use("/assets/*", serveStatic({ root: dist }));
    // A missing hashed asset is a 404, not the app shell (a stale page would parse HTML as JS).
    app.get("/assets/*", (c) => c.text("not found", 404));
    // The app shell must always be revalidated so new deployments reach people.
    app.use(
      "*",
      cacheFor("no-cache", (type) => type.startsWith("text/html")),
    );
    app.use("*", serveStatic({ root: dist }));
    // Single-page app: unknown paths get index.html so client-side routes work on refresh.
    app.get("*", document);
  }
  return app;
}
