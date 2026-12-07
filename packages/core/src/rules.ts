/* Business rules: plans, quotas, visibility and what the public gallery may show. */
import { DomainError } from "./errors.js";
import type { AspectRatio, Image, Plan, User, Visibility } from "./types.js";

export interface PlanRules {
  /** Images a user may request per UTC day. */
  dailyLimit: number;
  /** Visibility when the user doesn't choose. */
  defaultVisibility: Visibility;
  /** Free images always go public: that's the deal for not paying. */
  canBePrivate: boolean;
}

export const PLANS: Record<Plan, PlanRules> = {
  free: { dailyLimit: 10, defaultVisibility: "public", canBePrivate: false },
  pro: { dailyLimit: 200, defaultVisibility: "private", canBePrivate: true },
};

/** Distinct open reports that hide an image until an admin reviews it. */
export const AUTO_HIDE_REPORTS = 3;

export const ASPECT_SIZES: Record<AspectRatio, { width: number; height: number }> = {
  "1:1": { width: 1024, height: 1024 },
  "16:9": { width: 1280, height: 720 },
  "9:16": { width: 720, height: 1280 },
};

const EXTENSIONS: Record<string, string> = {
  "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/svg+xml": ".svg",
};
export const extensionFor = (contentType: string): string => EXTENSIONS[contentType] ?? ".bin";
/** Where an image's file lives in storage: images/<user>/<image>.<ext>. */
export const storageKeyFor = (userId: string, imageId: string, contentType: string): string =>
  `images/${userId}/${imageId}${extensionFor(contentType)}`;

export function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function assertCanGenerate(user: Pick<User, "plan" | "bannedAt">, usedToday: number): void {
  if (user.bannedAt) throw new DomainError("banned", "This account has been suspended.");
  const limit = PLANS[user.plan].dailyLimit;
  if (usedToday >= limit) {
    throw new DomainError("quota_exceeded", `You've used all ${limit} images for today.`, {
      limit,
      used: usedToday,
      upgrade: user.plan === "free",
    });
  }
}

/** Works out where a new image goes, refusing private images on the free plan. */
export function resolveVisibility(plan: Plan, requested?: Visibility): Visibility {
  const rules = PLANS[plan];
  if (!requested) return rules.defaultVisibility;
  if (requested === "private" && !rules.canBePrivate) {
    throw new DomainError("forbidden", "Private images are part of the Pro plan. Free images are shared in the public gallery.");
  }
  return requested;
}

/** Can this image change visibility? Free images must stay public. */
export function assertCanChangeVisibility(plan: Plan, to: Visibility): void {
  resolveVisibility(plan, to);
}

/** The single rule for whether an image appears in the public gallery. */
export function isPubliclyListed(image: Pick<Image, "visibility" | "moderation">, owner: Pick<User, "bannedAt">): boolean {
  return image.visibility === "public" && image.moderation === "approved" && owner.bannedAt === null;
}

/** Who may see an image's details and file. */
export function canView(
  image: Pick<Image, "userId" | "visibility" | "moderation">,
  owner: Pick<User, "bannedAt">,
  viewer: Pick<User, "id" | "role"> | null,
): boolean {
  if (viewer?.role === "admin") return true;
  if (viewer && viewer.id === image.userId) return image.moderation !== "removed";
  return isPubliclyListed(image, owner);
}
