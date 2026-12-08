/* The shapes the A-Image API sends back (see apps/api/src/dto.ts and routes.ts). */

export type Plan = "free" | "pro";
export type Role = "user" | "admin";
export type Visibility = "public" | "private";
export type Aspect = "1:1" | "16:9" | "9:16";
export type ModerationStatus = "pending" | "approved" | "flagged" | "removed";
export type GenerationStatus = "queued" | "running" | "succeeded" | "failed" | "blocked";

export interface ImageView {
  id: string;
  url: string;
  width: number;
  height: number;
  visibility: Visibility;
  createdAt: string;
  publishedAt: string | null;
  prompt?: string;
  owner?: { id: string; displayName: string };
  /** Only sent to the image's owner and to admins. */
  moderation?: { status: ModerationStatus; labels: string[] };
}

export interface Quota { used: number; limit: number; resetsAt: string }

export interface Me {
  user: { id: string; email: string; displayName: string; plan: Plan; role: Role };
  quota: Quota;
}

export interface GenerationView {
  id: string;
  prompt: string;
  aspect: Aspect;
  visibility: Visibility;
  status: GenerationStatus;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  image?: ImageView;
}

export interface Page<T> { items: T[]; nextCursor: string | null }

export interface ReviewItem {
  image: ImageView;
  owner: { id: string; displayName: string; email: string };
  openReports: number;
  reasons: string[];
}

export const REPORT_REASONS = [
  ["sexual", "Sexual content"],
  ["violence", "Violence or gore"],
  ["hate", "Hate"],
  ["harassment", "Harassment or bullying"],
  ["spam", "Spam"],
  ["copyright", "Copyright"],
  ["other", "Something else"],
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number][0];
