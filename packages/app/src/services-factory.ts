/*
 * Builds the services from configuration, so the same code runs fully local (npm run dev, tests)
 * or on AWS (S3, SQS, Bedrock, Stability AI). Each piece is chosen independently:
 *
 *   STORAGE=disk|s3          S3_BUCKET
 *   QUEUE=postgres|sqs       SQS_QUEUE_URL
 *   GENERATOR=placeholder|stability   STABILITY_API_KEY, STABILITY_MODEL
 *   MODERATOR=local|bedrock  BEDROCK_MODERATION_MODEL
 *   AWS_REGION               the project's Region (eu-north-1)
 *
 * AWS credentials come from the standard chain: environment, a named profile (AWS_PROFILE),
 * or the pod's IAM role on EKS.
 */
import {
  awsClients, BedrockModerator, DiskStorage, FakePayments, LocalModerator, PlaceholderGenerator,
  S3Storage, SqsJobQueue, StabilityGenerator,
} from "@a-image/adapters";
import { openDatabase, PostgresJobQueue, Repo, type Database } from "@a-image/db";
import type { Services } from "./use-cases.js";

export interface ServicesConfig {
  databaseUrl: string;
  migrate?: boolean;
  awsRegion: string;
  storage: { kind: "disk"; dir: string } | { kind: "s3"; bucket: string };
  queue: { kind: "postgres" } | { kind: "sqs"; queueUrl: string };
  generator: { kind: "placeholder"; delayMs?: number } | { kind: "stability"; apiKey: string; model: "core" | "ultra" | "sd3" };
  moderator: { kind: "local" } | { kind: "bedrock"; modelId: string };
  webhookSecret: string;
}

export const DEFAULT_MODERATION_MODEL = "amazon.nova-lite-v1:0";

/** Reads ServicesConfig from environment variables, listing everything missing at once. */
export function servicesConfigFromEnv(
  env: NodeJS.ProcessEnv,
  defaults: { databaseUrl?: string; storageDir?: string; webhookSecret?: string; migrate?: boolean } = {},
): ServicesConfig {
  const problems: string[] = [];
  const pick = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
    const v = (env[name] ?? fallback) as T;
    if (!allowed.includes(v)) problems.push(`${name} must be one of ${allowed.join(", ")} (got "${v}")`);
    return v;
  };
  const need = (name: string, why: string): string => {
    const v = env[name];
    if (!v) problems.push(`${name} is required ${why}`);
    return v ?? "";
  };

  const storageKind = pick("STORAGE", ["disk", "s3"] as const, "disk");
  const queueKind = pick("QUEUE", ["postgres", "sqs"] as const, "postgres");
  const generatorKind = pick("GENERATOR", ["placeholder", "stability"] as const, "placeholder");
  const moderatorKind = pick("MODERATOR", ["local", "bedrock"] as const, "local");
  const model = pick("STABILITY_MODEL", ["core", "ultra", "sd3"] as const, "core");

  const cfg: ServicesConfig = {
    databaseUrl: env.DATABASE_URL ?? defaults.databaseUrl ?? "pglite:./.data/db",
    migrate: defaults.migrate,
    awsRegion: env.AWS_REGION ?? "eu-north-1",
    storage: storageKind === "s3"
      ? { kind: "s3", bucket: need("S3_BUCKET", "when STORAGE=s3") }
      : { kind: "disk", dir: env.STORAGE_DIR ?? defaults.storageDir ?? "./.data/files" },
    queue: queueKind === "sqs" ? { kind: "sqs", queueUrl: need("SQS_QUEUE_URL", "when QUEUE=sqs") } : { kind: "postgres" },
    generator: generatorKind === "stability"
      ? { kind: "stability", apiKey: need("STABILITY_API_KEY", "when GENERATOR=stability"), model }
      : { kind: "placeholder" },
    moderator: moderatorKind === "bedrock"
      ? { kind: "bedrock", modelId: env.BEDROCK_MODERATION_MODEL ?? DEFAULT_MODERATION_MODEL }
      : { kind: "local" },
    webhookSecret: env.WEBHOOK_SECRET ?? defaults.webhookSecret ?? "dev-webhook-secret",
  };
  if (problems.length) throw new Error("Invalid service configuration:\n" + problems.map((p) => `  - ${p}`).join("\n"));
  return cfg;
}

export async function createServices(cfg: ServicesConfig): Promise<{ services: Services; database: Database }> {
  const database = await openDatabase(cfg.databaseUrl);
  if (cfg.migrate !== false) await database.migrate();

  const usesAws = cfg.storage.kind === "s3" || cfg.queue.kind === "sqs" || cfg.moderator.kind === "bedrock";
  const aws = usesAws ? awsClients(cfg.awsRegion) : undefined;

  const services: Services = {
    repo: new Repo(database.db),
    queue: cfg.queue.kind === "sqs" ? new SqsJobQueue({ client: aws!.sqs, queueUrl: cfg.queue.queueUrl }) : new PostgresJobQueue(database.db),
    storage: cfg.storage.kind === "s3" ? new S3Storage({ client: aws!.s3, bucket: cfg.storage.bucket }) : new DiskStorage(cfg.storage.dir),
    generator: cfg.generator.kind === "stability"
      ? new StabilityGenerator({ apiKey: cfg.generator.apiKey, model: cfg.generator.model })
      : new PlaceholderGenerator({ delayMs: cfg.generator.delayMs }),
    moderator: cfg.moderator.kind === "bedrock" ? new BedrockModerator({ client: aws!.bedrock, modelId: cfg.moderator.modelId }) : new LocalModerator(),
    payments: new FakePayments({ secret: cfg.webhookSecret }),
    now: () => new Date(),
  };
  return { services, database };
}

/** Describes the chosen setup for startup logs, without secrets. */
export function describeServices(cfg: ServicesConfig): Record<string, string> {
  return {
    database: cfg.databaseUrl.startsWith("pglite:") ? "pglite" : "postgres",
    storage: cfg.storage.kind === "s3" ? `s3://${cfg.storage.bucket}` : `disk:${cfg.storage.dir}`,
    queue: cfg.queue.kind === "sqs" ? "sqs" : "postgres",
    generator: cfg.generator.kind === "stability" ? `stability-${cfg.generator.model}` : "placeholder",
    moderator: cfg.moderator.kind === "bedrock" ? `bedrock:${cfg.moderator.modelId}` : "local",
    region: cfg.awsRegion,
  };
}
