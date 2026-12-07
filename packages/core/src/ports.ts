/*
 * Ports: the outside services A-Image depends on. Each has a local implementation
 * (development and tests) and an AWS/Stripe implementation (production).
 */
import type { PromptVerdict } from "./prompt-policy.js";
import type { AspectRatio, GenerationJob, Plan, User } from "./types.js";

export interface GeneratedImage {
  bytes: Uint8Array;
  contentType: string;
  width: number;
  height: number;
  /** Which model made it, e.g. "amazon.nova-canvas-v1:0" or "local-placeholder". */
  model: string;
}

/** Bedrock in production. */
export interface ImageGenerator {
  readonly name: string;
  generate(req: { prompt: string; aspect: AspectRatio; seed?: number }): Promise<GeneratedImage>;
}

export interface StoredObject { bytes: Uint8Array; contentType: string }

/** S3 in production. */
export interface ObjectStorage {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<StoredObject | undefined>;
  delete(key: string): Promise<void>;
  /** A short-lived URL the browser can fetch directly, or undefined to stream through the API. */
  signedUrl(key: string, expiresInSeconds: number): Promise<string | undefined>;
}

export interface ImageVerdict {
  verdict: "approved" | "flagged";
  /** Why, e.g. Rekognition moderation labels. */
  labels: string[];
}

/** Bedrock Guardrails + Rekognition in production. */
export interface ContentModerator {
  readonly name: string;
  checkPrompt(prompt: string): Promise<PromptVerdict>;
  checkImage(image: StoredObject): Promise<ImageVerdict>;
}

export interface ReceivedJob {
  job: GenerationJob;
  /** 1 on first delivery. */
  attempt: number;
  /** Done: remove it from the queue. */
  ack(): Promise<void>;
  /** Not done: deliver it again after a delay. */
  retry(delayMs: number): Promise<void>;
}

/** SQS in production. */
export interface JobQueue {
  readonly name: string;
  enqueue(job: GenerationJob): Promise<void>;
  /** Waits up to waitMs for a job; undefined if none arrived. */
  receive(opts: { waitMs: number }): Promise<ReceivedJob | undefined>;
}

export interface BillingEvent {
  type: "plan_changed";
  userId: string;
  plan: Plan;
  customerId?: string;
}

/** Stripe in production. */
export interface Payments {
  readonly name: string;
  createCheckout(user: Pick<User, "id" | "email" | "stripeCustomerId">, urls: { success: string; cancel: string }): Promise<{ url: string }>;
  /** Verifies and interprets a webhook; undefined for events we ignore. */
  parseWebhook(rawBody: Buffer, signature: string | undefined): Promise<BillingEvent | undefined>;
}
