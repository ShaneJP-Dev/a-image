/* API configuration from environment variables, validated at startup. */
import { z } from "zod";

const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().default("pglite:./.data/db"),
  DB_MIGRATE: bool.default(true),
  /** Run the worker inside the API process (local development with PGlite). */
  RUN_WORKER: bool.default(false),
  STORAGE_DIR: z.string().default("./.data/files"),
  /** Where browsers reach this API (used in image URLs). */
  PUBLIC_API_URL: z.url().default("http://localhost:4000"),
  /** The web app's origin (CORS and checkout return URLs). */
  WEB_URL: z.url().default("http://localhost:3000"),
  /** dev: tokens from POST /v1/dev/login. jwks: tokens from Cognito (or any OIDC provider). */
  AUTH_MODE: z.enum(["dev", "jwks"]).default("dev"),
  AUTH_JWKS_URL: z.url().optional(),
  AUTH_ISSUER: z.string().optional(),
  AUTH_AUDIENCE: z.string().optional(),
  /** Comma-separated emails that become admins when they sign in. */
  ADMIN_EMAILS: z.string().default(""),
  FILE_URL_SECRET: z.string().min(16).default("dev-file-url-secret-change-me"),
  WEBHOOK_SECRET: z.string().default("dev-webhook-secret"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
}).superRefine((e, ctx) => {
  if (e.AUTH_MODE === "jwks" && (!e.AUTH_JWKS_URL || !e.AUTH_ISSUER || !e.AUTH_AUDIENCE)) {
    ctx.addIssue({ code: "custom", message: "AUTH_MODE=jwks needs AUTH_JWKS_URL, AUTH_ISSUER and AUTH_AUDIENCE" });
  }
  if (e.NODE_ENV === "production") {
    if (e.AUTH_MODE === "dev") ctx.addIssue({ code: "custom", message: "Dev sign-in can't be used in production" });
    if (e.FILE_URL_SECRET.startsWith("dev-")) ctx.addIssue({ code: "custom", message: "Set a real FILE_URL_SECRET in production" });
  }
});

export type Config = z.infer<typeof Env> & { adminEmails: Set<string> };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    throw new Error("Invalid configuration:\n" + parsed.error.issues.map((i) => `  - ${i.path.join(".") || "env"}: ${i.message}`).join("\n"));
  }
  const adminEmails = new Set(parsed.data.ADMIN_EMAILS.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));
  return { ...parsed.data, adminEmails };
}
