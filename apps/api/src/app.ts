/* Builds the HTTP API: setup, errors, sign-in, health and metrics. Routes live in routes.ts. */
import cors from "@fastify/cors";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import Fastify, {
  type FastifyBaseLogger, type FastifyInstance, type FastifyRequest,
  type RawReplyDefaultExpression, type RawRequestDefaultExpression, type RawServerDefault,
} from "fastify";
import {
  hasZodFastifySchemaValidationErrors, jsonSchemaTransform, serializerCompiler, validatorCompiler, type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { DomainError, HTTP_STATUS, type User } from "@a-image/core";
import type { Services } from "@a-image/app";
import type { Authenticator, Identity } from "./auth.js";
import type { Config } from "./config.js";
import type { Metrics } from "./metrics.js";
import { registerRoutes } from "./routes.js";

declare module "fastify" {
  interface FastifyRequest { rawBody?: Buffer }
}

export type ZodApp = FastifyInstance<RawServerDefault, RawRequestDefaultExpression, RawReplyDefaultExpression, FastifyBaseLogger, ZodTypeProvider>;

export interface AppDeps {
  services: Services;
  config: Config;
  auth: Authenticator;
  metrics: Metrics;
  /** Readiness check, e.g. a database ping. */
  ping(): Promise<void>;
}

export interface Ctx extends AppDeps {
  /** The signed-in user, or null for anonymous requests. Throws on a bad token. */
  currentUser(req: FastifyRequest): Promise<User | null>;
  requireUser(req: FastifyRequest): Promise<User>;
}

export async function buildApp(deps: AppDeps): Promise<ZodApp> {
  const { config, services, metrics } = deps;
  const app = Fastify({
    logger: config.LOG_LEVEL === "silent" ? false : { level: config.LOG_LEVEL },
    trustProxy: true,
    bodyLimit: 64 * 1024,
  }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Keep the raw JSON body: Stripe signs the exact bytes it sends.
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (req, body, done) => {
    req.rawBody = body as Buffer;
    if (!(body as Buffer).length) return done(null, undefined);
    try {
      done(null, JSON.parse((body as Buffer).toString("utf8")));
    } catch {
      done(new DomainError("validation", "The request body isn't valid JSON."), undefined);
    }
  });

  await app.register(cors, { origin: [config.WEB_URL] });
  await app.register(swagger, {
    openapi: {
      info: {
        title: "A-Image API",
        version: "0.1.0",
        description: "AI image generation. Free images are shared in the public gallery; Pro images stay private.",
      },
      components: { securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" } } },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: "/docs" });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof DomainError) {
      return reply.status(HTTP_STATUS[err.code]).send({
        error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
      });
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.status(400).send({
        error: {
          code: "validation",
          message: "Some fields are missing or invalid.",
          details: { issues: err.validation.map((v) => ({ field: v.instancePath.replace(/^\//, "").replace(/\//g, "."), message: v.message })) },
        },
      });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.status(status).send({ error: { code: "bad_request", message: (err as Error).message } });
    }
    req.log.error(err);
    return reply.status(500).send({ error: { code: "internal", message: "Something went wrong on our side. Please try again." } });
  });

  app.addHook("onResponse", async (req, reply) => {
    metrics.httpDuration.observe(
      { method: req.method, route: req.routeOptions.url ?? "unmatched", status: String(reply.statusCode) },
      reply.elapsedTime / 1000,
    );
  });

  async function currentUser(req: FastifyRequest): Promise<User | null> {
    const header = req.headers.authorization;
    if (!header) return null;
    const token = /^Bearer\s+(.+)$/i.exec(header)?.[1];
    if (!token) throw new DomainError("unauthenticated", "Send your token as: Authorization: Bearer <token>.");
    let id: Identity;
    try {
      id = await deps.auth.verify(token);
    } catch {
      throw new DomainError("unauthenticated", "Your session is invalid or has expired. Please sign in again.");
    }
    let user = await services.repo.upsertUser({ authSubject: id.subject, email: id.email, displayName: id.name });
    if (user.role !== "admin" && id.emailVerified && config.adminEmails.has(id.email)) {
      await services.repo.setRole(user.id, "admin");
      user = { ...user, role: "admin" };
    }
    return user;
  }

  async function requireUser(req: FastifyRequest): Promise<User> {
    const user = await currentUser(req);
    if (!user) throw new DomainError("unauthenticated", "Please sign in.");
    return user;
  }

  // Kubernetes probes and Prometheus scraping.
  app.get("/healthz", { schema: { hide: true } }, async () => ({ ok: true }));
  app.get("/readyz", { schema: { hide: true } }, async (req, reply) => {
    try {
      await deps.ping();
      return { ok: true };
    } catch (e) {
      req.log.warn({ err: e }, "readiness check failed");
      return reply.status(503).send({ ok: false });
    }
  });
  app.get("/metrics", { schema: { hide: true } }, async (_req, reply) =>
    reply.type(metrics.registry.contentType).send(await metrics.registry.metrics()));

  registerRoutes(app, { ...deps, currentUser, requireUser });
  return app;
}
