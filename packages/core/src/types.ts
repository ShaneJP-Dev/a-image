/* The shapes everything else agrees on. */

export type Plan = "free" | "pro";
export type Role = "user" | "admin";
export type Visibility = "public" | "private";
export type AspectRatio = "1:1" | "16:9" | "9:16";

export type GenerationStatus = "queued" | "running" | "succeeded" | "failed" | "blocked";
/** pending → approved | flagged; an admin can later mark it removed. */
export type ModerationStatus = "pending" | "approved" | "flagged" | "removed";
export type ReportStatus = "open" | "actioned" | "dismissed";

export interface User {
  id: string;
  /** Subject from the identity provider (Cognito in production). */
  authSubject: string;
  email: string;
  displayName: string;
  plan: Plan;
  role: Role;
  stripeCustomerId: string | null;
  bannedAt: Date | null;
  createdAt: Date;
}

export interface Generation {
  id: string;
  userId: string;
  prompt: string;
  aspect: AspectRatio;
  visibility: Visibility;
  status: GenerationStatus;
  error: string | null;
  attempts: number;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

export interface Image {
  id: string;
  generationId: string;
  userId: string;
  storageKey: string;
  contentType: string;
  width: number;
  height: number;
  model: string;
  visibility: Visibility;
  moderation: ModerationStatus;
  moderationLabels: string[];
  /** When it first appeared in the public gallery; null if it never has. */
  publishedAt: Date | null;
  createdAt: Date;
}

export interface Report {
  id: string;
  imageId: string;
  reporterId: string;
  reason: string;
  status: ReportStatus;
  createdAt: Date;
  resolvedBy: string | null;
  resolvedAt: Date | null;
}

export interface GenerationJob {
  generationId: string;
}
