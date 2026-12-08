/* The v1 HTTP routes. Each one validates input, calls a use case and shapes the response. */
import {
  applyBillingEvent, banUser, changeVisibility, deleteAccount, deleteImage, getViewableImage, quotaFor,
  reportImage, REPORT_REASONS, requestGeneration, reviewImage, reviewQueue, startCheckout,
} from "@a-image/app";
import { DomainError, isPubliclyListed } from "@a-image/core";
import { z } from "zod";
import type { Ctx, ZodApp } from "./app.js";
import { generationView, imageView, userView, verifyFileSignature } from "./dto.js";

const idParams = z.object({ id: z.uuid() });
const pageQuery = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(24),
});
const secured = [{ bearer: [] }];

export function registerRoutes(app: ZodApp, ctx: Ctx): void {
  const { services: s, config: cfg, metrics } = ctx;

  // ---------- generations ----------

  app.post("/v1/generations", {
    schema: {
      tags: ["generations"], security: secured,
      summary: "Request an image. Free images are public; Pro images are private unless shared.",
      body: z.object({
        prompt: z.string(),
        aspect: z.enum(["1:1", "16:9", "9:16"]).default("1:1"),
        visibility: z.enum(["public", "private"]).optional(),
      }),
    },
  }, async (req, reply) => {
    const user = await ctx.requireUser(req);
    try {
      const { generation, quota } = await requestGeneration(s, user, req.body);
      metrics.generationRequests.inc({ plan: user.plan, outcome: "accepted" });
      return reply.status(202).send({ generation: generationView(generation), quota });
    } catch (e) {
      const outcome = e instanceof DomainError
        ? ({ prompt_blocked: "blocked", quota_exceeded: "quota_exceeded" } as Record<string, string>)[e.code] ?? "rejected"
        : "error";
      metrics.generationRequests.inc({ plan: user.plan, outcome });
      throw e;
    }
  });

  app.get("/v1/generations/:id", {
    schema: { tags: ["generations"], security: secured, summary: "Check on a generation; includes the image once it's ready.", params: idParams },
  }, async (req) => {
    const user = await ctx.requireUser(req);
    const g = await s.repo.getGeneration(req.params.id);
    if (!g || (g.userId !== user.id && user.role !== "admin")) throw new DomainError("not_found", "Generation not found.");
    const image = g.status === "succeeded" ? await s.repo.getImageByGeneration(g.id) : undefined;
    const view = image && image.moderation !== "removed"
      ? imageView(cfg, s.now(), user, image, { listed: isPubliclyListed(image, user), prompt: g.prompt })
      : undefined;
    return { generation: generationView(g, view) };
  });

  // ---------- gallery and images ----------

  app.get("/v1/gallery", {
    schema: { tags: ["images"], summary: "The public gallery, newest first.", querystring: pageQuery },
  }, async (req) => {
    const page = await s.repo.listGallery({ limit: req.query.limit, cursor: req.query.cursor });
    const now = s.now();
    return {
      items: page.items.map((i) => imageView(cfg, now, null, i.image, { listed: true, prompt: i.prompt, owner: i.owner })),
      nextCursor: page.nextCursor,
    };
  });

  app.get("/v1/images/:id", {
    schema: { tags: ["images"], summary: "One image, if you're allowed to see it.", params: idParams },
  }, async (req) => {
    const viewer = await ctx.currentUser(req);
    const { image, owner, prompt } = await getViewableImage(s, viewer, req.params.id);
    return {
      image: imageView(cfg, s.now(), viewer, image, {
        listed: isPubliclyListed(image, owner), prompt, owner: { id: owner.id, displayName: owner.displayName },
      }),
    };
  });

  app.get("/v1/images/:id/file", {
    schema: {
      tags: ["images"], summary: "The image file. Public images need nothing; others need a signed link.",
      params: idParams, querystring: z.object({ exp: z.string().optional(), sig: z.string().optional() }),
    },
  }, async (req, reply) => {
    const now = s.now();
    let found;
    if (verifyFileSignature(cfg, req.params.id, req.query.exp, req.query.sig, now)) {
      found = await s.repo.getImageWithOwner(req.params.id);
      if (!found) throw new DomainError("not_found", "Image not found.");
    } else {
      const viewer = await ctx.currentUser(req).catch(() => null);
      found = await getViewableImage(s, viewer, req.params.id);
    }
    const redirect = await s.storage.signedUrl(found.image.storageKey, 300);
    if (redirect) return reply.redirect(redirect);
    const file = await s.storage.get(found.image.storageKey);
    if (!file) throw new DomainError("not_found", "Image not found.");
    const listed = isPubliclyListed(found.image, found.owner);
    return reply
      .header("Content-Type", file.contentType)
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
      .header("Cross-Origin-Resource-Policy", "cross-origin")
      // Short public cache so a takedown takes effect within minutes.
      .header("Cache-Control", listed ? "public, max-age=300" : "private, max-age=3600")
      .send(Buffer.from(file.bytes));
  });

  app.patch("/v1/images/:id", {
    schema: {
      tags: ["images"], security: secured, summary: "Share or hide one of your images (Pro).",
      params: idParams, body: z.object({ visibility: z.enum(["public", "private"]) }),
    },
  }, async (req) => {
    const user = await ctx.requireUser(req);
    const image = await changeVisibility(s, user, req.params.id, req.body.visibility);
    return { image: imageView(cfg, s.now(), user, image, { listed: isPubliclyListed(image, user) }) };
  });

  app.delete("/v1/images/:id", {
    schema: { tags: ["images"], security: secured, summary: "Delete one of your images.", params: idParams },
  }, async (req, reply) => {
    await deleteImage(s, await ctx.requireUser(req), req.params.id);
    return reply.status(204).send();
  });

  app.post("/v1/images/:id/reports", {
    schema: {
      tags: ["images"], security: secured, summary: "Report a gallery image. Three reports hide it until reviewed.",
      params: idParams, body: z.object({ reason: z.enum(REPORT_REASONS) }),
    },
  }, async (req, reply) => {
    const result = await reportImage(s, await ctx.requireUser(req), req.params.id, req.body.reason);
    metrics.reports.inc({ hidden: String(result.hidden) });
    return reply.status(202).send({ received: true });
  });

  // ---------- account ----------

  app.get("/v1/me", {
    schema: { tags: ["account"], security: secured, summary: "Your account, plan and today's usage." },
  }, async (req) => {
    const user = await ctx.requireUser(req);
    return { user: userView(user), quota: await quotaFor(s, user) };
  });

  app.get("/v1/me/images", {
    schema: { tags: ["account"], security: secured, summary: "Your images, newest first.", querystring: pageQuery },
  }, async (req) => {
    const user = await ctx.requireUser(req);
    const page = await s.repo.listUserImages(user.id, { limit: req.query.limit, cursor: req.query.cursor });
    const now = s.now();
    return {
      items: page.items.map(({ image, prompt }) => imageView(cfg, now, user, image, { listed: isPubliclyListed(image, user), prompt })),
      nextCursor: page.nextCursor,
    };
  });

  app.get("/v1/me/export", {
    schema: { tags: ["account"], security: secured, summary: "Download everything we store about you (POPIA / GDPR)." },
  }, async (req, reply) => {
    const user = await ctx.requireUser(req);
    const data = await s.repo.exportUser(user.id);
    return reply.header("Content-Disposition", 'attachment; filename="a-image-export.json"').send({ exportedAt: s.now(), ...data });
  });

  app.delete("/v1/me", {
    schema: { tags: ["account"], security: secured, summary: "Delete your account, images and data for good." },
  }, async (req, reply) => {
    await deleteAccount(s, await ctx.requireUser(req));
    return reply.status(204).send();
  });

  // ---------- moderation (admins) ----------

  app.get("/v1/admin/review", {
    schema: { tags: ["admin"], security: secured, summary: "Images waiting for a moderator." },
  }, async (req) => {
    const admin = await ctx.requireUser(req);
    const items = await reviewQueue(s, admin);
    const now = s.now();
    return {
      items: items.map((i) => ({
        image: imageView(cfg, now, admin, i.image, { listed: false, prompt: i.prompt }),
        owner: i.owner,
        openReports: i.openReports,
        reasons: i.reasons,
      })),
    };
  });

  app.post("/v1/admin/images/:id/decision", {
    schema: {
      tags: ["admin"], security: secured, summary: "Approve (publish) or remove an image.",
      params: idParams, body: z.object({ decision: z.enum(["approve", "remove"]) }),
    },
  }, async (req) => {
    const admin = await ctx.requireUser(req);
    const image = await reviewImage(s, admin, req.params.id, req.body.decision);
    metrics.reviewDecisions.inc({ decision: req.body.decision });
    return { image: imageView(cfg, s.now(), admin, image, { listed: false }) };
  });

  app.post("/v1/admin/users/:id/ban", {
    schema: { tags: ["admin"], security: secured, summary: "Suspend an account; its images leave the gallery.", params: idParams },
  }, async (req, reply) => {
    await banUser(s, await ctx.requireUser(req), req.params.id);
    return reply.status(204).send();
  });

  // ---------- billing ----------

  app.post("/v1/billing/checkout", {
    schema: { tags: ["billing"], security: secured, summary: "Start upgrading to Pro; returns the checkout page to open." },
  }, async (req) => {
    const user = await ctx.requireUser(req);
    return startCheckout(s, user, { success: `${cfg.WEB_URL}/billing/success`, cancel: `${cfg.WEB_URL}/billing` });
  });

  app.post("/v1/billing/webhook", {
    schema: { tags: ["billing"], summary: "Payment provider webhook (signed)." },
  }, async (req, reply) => {
    const signature = req.headers["stripe-signature"] ?? req.headers["x-webhook-signature"];
    let event;
    try {
      event = await s.payments.parseWebhook(req.rawBody ?? Buffer.alloc(0), Array.isArray(signature) ? signature[0] : signature);
    } catch (e) {
      req.log.warn({ err: e }, "rejected webhook");
      return reply.status(400).send({ error: { code: "invalid_signature", message: "Webhook signature check failed." } });
    }
    if (event) await applyBillingEvent(s, event);
    return { received: true };
  });

  // ---------- local development ----------

  if (ctx.auth.issueDevToken) {
    const issue = ctx.auth.issueDevToken;
    app.post("/v1/dev/login", {
      schema: {
        tags: ["dev"], summary: "Development only: get a token for any email.",
        body: z.object({ email: z.email(), name: z.string().min(1).max(60).optional() }),
      },
    }, async (req) => ({ token: await issue(req.body.email, req.body.name) }));
  }
}
