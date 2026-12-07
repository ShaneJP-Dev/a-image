/*
 * Use cases: everything A-Image does, independent of HTTP or queues.
 * The API and the worker are thin layers that call these.
 */
import { randomUUID } from "node:crypto";
import {
  assertCanChangeVisibility, assertCanGenerate, AUTO_HIDE_REPORTS, canView, cleanPrompt, DomainError, GenerationError,
  isPubliclyListed, PLANS, resolveVisibility, startOfUtcDay, storageKeyFor,
  type AspectRatio, type BillingEvent, type ContentModerator, type Generation, type GenerationJob, type Image,
  type ImageGenerator, type JobQueue, type ObjectStorage, type Payments, type User, type Visibility,
} from "@a-image/core";
import type { Repo } from "@a-image/db";

export interface Services {
  repo: Repo;
  queue: JobQueue;
  storage: ObjectStorage;
  generator: ImageGenerator;
  moderator: ContentModerator;
  payments: Payments;
  now(): Date;
}

export const REPORT_REASONS = ["sexual", "violence", "hate", "harassment", "spam", "copyright", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export interface Quota { used: number; limit: number; resetsAt: Date }

const DAY = 24 * 60 * 60 * 1000;

export async function quotaFor(s: Services, user: User): Promise<Quota> {
  const dayStart = startOfUtcDay(s.now());
  return {
    used: await s.repo.countGenerationsSince(user.id, dayStart),
    limit: PLANS[user.plan].dailyLimit,
    resetsAt: new Date(dayStart.getTime() + DAY),
  };
}

function assertAdmin(user: User): void {
  if (user.role !== "admin") throw new DomainError("forbidden", "Admins only.");
}

// ---------- generating ----------

export async function requestGeneration(
  s: Services, user: User, input: { prompt: string; aspect: AspectRatio; visibility?: Visibility },
): Promise<{ generation: Generation; quota: Quota }> {
  const prompt = cleanPrompt(input.prompt);
  const visibility = resolveVisibility(user.plan, input.visibility);
  const quota = await quotaFor(s, user);
  assertCanGenerate(user, quota.used);

  const verdict = await s.moderator.checkPrompt(prompt);
  if (!verdict.allowed) {
    // Kept for abuse review, but doesn't count towards the quota.
    await s.repo.createGeneration({ userId: user.id, prompt, aspect: input.aspect, visibility, status: "blocked", error: verdict.category ?? "policy" });
    throw new DomainError("prompt_blocked", verdict.message ?? "This prompt isn't allowed.", { category: verdict.category });
  }

  const generation = await s.repo.createGeneration({ userId: user.id, prompt, aspect: input.aspect, visibility });
  try {
    await s.queue.enqueue({ generationId: generation.id });
  } catch (e) {
    await s.repo.finishGeneration(generation.id, "failed", s.now(), "could not be queued");
    throw e;
  }
  return { generation, quota: { ...quota, used: quota.used + 1 } };
}

export type JobOutcome =
  | { kind: "succeeded"; imageId: string; moderation: "approved" | "flagged" }
  | { kind: "retry"; delayMs: number; error: string }
  | { kind: "failed"; error: string }
  | { kind: "blocked"; error: string }
  | { kind: "skipped"; reason: string };

export const backoffMs = (attempt: number): number => Math.min(60_000, 2_000 * 2 ** (attempt - 1));

/** Runs one generation job: generate → store → moderate → publish or hold. Safe to run twice. */
export async function processGeneration(
  s: Services, job: GenerationJob, attempt: number, opts: { maxAttempts?: number } = {},
): Promise<JobOutcome> {
  const maxAttempts = opts.maxAttempts ?? 3;
  const gen = await s.repo.getGeneration(job.generationId);
  if (!gen) return { kind: "skipped", reason: "generation not found" };
  if (gen.status === "succeeded" || gen.status === "failed" || gen.status === "blocked") {
    return { kind: "skipped", reason: `already ${gen.status}` };
  }
  const owner = await s.repo.getUser(gen.userId);
  if (!owner || owner.bannedAt) {
    await s.repo.finishGeneration(gen.id, "failed", s.now(), "account unavailable");
    return { kind: "failed", error: "account unavailable" };
  }
  await s.repo.startGeneration(gen.id, s.now());

  try {
    // A previous attempt may have stored the image before crashing: carry on from there.
    let image = await s.repo.getImageByGeneration(gen.id);
    let file;
    if (!image) {
      const out = await s.generator.generate({ prompt: gen.prompt, aspect: gen.aspect });
      const id = randomUUID();
      const storageKey = storageKeyFor(gen.userId, id, out.contentType);
      await s.storage.put(storageKey, out.bytes, out.contentType);
      image = await s.repo.createImage({
        id, generationId: gen.id, userId: gen.userId, storageKey, contentType: out.contentType,
        width: out.width, height: out.height, model: out.model, visibility: gen.visibility,
      });
      file = { bytes: out.bytes, contentType: out.contentType };
    } else {
      file = await s.storage.get(image.storageKey);
      if (!file) throw new Error("stored image is missing");
    }

    const verdict = await s.moderator.checkImage(file);
    const moderation = verdict.verdict === "approved" ? "approved" : "flagged";
    await s.repo.setModeration(image.id, moderation, verdict.labels, s.now());
    await s.repo.finishGeneration(gen.id, "succeeded", s.now());
    return { kind: "succeeded", imageId: image.id, moderation };
  } catch (e) {
    const error = ((e as Error).message || String(e)).slice(0, 500);
    if (e instanceof GenerationError && e.kind === "rejected") {
      // The provider's safety filter refused it: like a blocked prompt, it doesn't use up the quota.
      await s.repo.finishGeneration(gen.id, "blocked", s.now(), error);
      return { kind: "blocked", error };
    }
    if (e instanceof GenerationError && e.kind === "fatal") {
      await s.repo.finishGeneration(gen.id, "failed", s.now(), error);
      return { kind: "failed", error };
    }
    if (attempt < maxAttempts) {
      await s.repo.requeueGeneration(gen.id, error);
      return { kind: "retry", delayMs: backoffMs(attempt), error };
    }
    await s.repo.finishGeneration(gen.id, "failed", s.now(), error);
    return { kind: "failed", error };
  }
}

// ---------- viewing and managing images ----------

export async function getViewableImage(s: Services, viewer: User | null, imageId: string) {
  const found = await s.repo.getImageWithOwner(imageId);
  if (!found || !canView(found.image, found.owner, viewer)) throw new DomainError("not_found", "Image not found.");
  return found;
}

async function getOwnImage(s: Services, user: User, imageId: string): Promise<Image> {
  const found = await s.repo.getImageWithOwner(imageId);
  const allowed = found && (found.image.userId === user.id || user.role === "admin") && found.image.moderation !== "removed";
  if (!found || !allowed) throw new DomainError("not_found", "Image not found.");
  return found.image;
}

export async function changeVisibility(s: Services, user: User, imageId: string, visibility: Visibility): Promise<Image> {
  const image = await getOwnImage(s, user, imageId);
  assertCanChangeVisibility(user.plan, visibility);
  return (await s.repo.setVisibility(image.id, visibility, s.now()))!;
}

export async function deleteImage(s: Services, user: User, imageId: string): Promise<void> {
  const image = await getOwnImage(s, user, imageId);
  await s.storage.delete(image.storageKey);
  await s.repo.deleteImage(image.id);
}

// ---------- reports and review ----------

export async function reportImage(s: Services, reporter: User, imageId: string, reason: ReportReason): Promise<{ hidden: boolean }> {
  if (reporter.bannedAt) throw new DomainError("banned", "This account has been suspended.");
  const found = await s.repo.getImageWithOwner(imageId);
  if (!found || !isPubliclyListed(found.image, found.owner)) throw new DomainError("not_found", "Image not found.");
  if (found.image.userId === reporter.id) throw new DomainError("validation", "You can't report your own image.");
  const { openReports } = await s.repo.addReport(imageId, reporter.id, reason);
  if (openReports >= AUTO_HIDE_REPORTS) {
    await s.repo.setModeration(imageId, "flagged", [...found.image.moderationLabels, "user_reports"], s.now());
    return { hidden: true };
  }
  return { hidden: false };
}

export async function reviewQueue(s: Services, admin: User, limit = 50) {
  assertAdmin(admin);
  return s.repo.listReviewQueue(limit);
}

export async function reviewImage(s: Services, admin: User, imageId: string, decision: "approve" | "remove"): Promise<Image> {
  assertAdmin(admin);
  const found = await s.repo.getImageWithOwner(imageId);
  if (!found) throw new DomainError("not_found", "Image not found.");
  const labels = found.image.moderationLabels.filter((l) => l !== "user_reports");
  const image = await s.repo.setModeration(imageId, decision === "approve" ? "approved" : "removed", labels, s.now());
  await s.repo.resolveReports(imageId, decision === "approve" ? "dismissed" : "actioned", admin.id, s.now());
  return image!;
}

export async function banUser(s: Services, admin: User, userId: string): Promise<void> {
  assertAdmin(admin);
  if (userId === admin.id) throw new DomainError("validation", "You can't ban yourself.");
  if (!(await s.repo.getUser(userId))) throw new DomainError("not_found", "User not found.");
  await s.repo.banUser(userId, s.now());
}

// ---------- account and billing ----------

/** POPIA / GDPR: delete every file first, so nothing personal is left behind if the database step fails. */
export async function deleteAccount(s: Services, user: User): Promise<void> {
  for (const key of await s.repo.storageKeysForUser(user.id)) await s.storage.delete(key);
  await s.repo.deleteUser(user.id);
}

export async function startCheckout(s: Services, user: User, urls: { success: string; cancel: string }): Promise<{ url: string }> {
  if (user.plan === "pro") throw new DomainError("conflict", "You're already on Pro.");
  return s.payments.createCheckout(user, urls);
}

/** Existing private images stay private after a downgrade; new ones follow the new plan. */
export async function applyBillingEvent(s: Services, event: BillingEvent): Promise<void> {
  if (!(await s.repo.getUser(event.userId))) return;
  await s.repo.setPlan(event.userId, event.plan, event.customerId);
}
