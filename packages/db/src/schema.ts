/* Database tables. Migrations are generated from this file with `npm run db:generate -w @a-image/db`. */
import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const planEnum = pgEnum("plan", ["free", "pro"]);
export const roleEnum = pgEnum("role", ["user", "admin"]);
export const visibilityEnum = pgEnum("visibility", ["public", "private"]);
export const aspectEnum = pgEnum("aspect", ["1:1", "16:9", "9:16"]);
export const generationStatusEnum = pgEnum("generation_status", ["queued", "running", "succeeded", "failed", "blocked"]);
export const moderationEnum = pgEnum("moderation_status", ["pending", "approved", "flagged", "removed"]);
export const reportStatusEnum = pgEnum("report_status", ["open", "actioned", "dismissed"]);

const ts = (name: string) => timestamp(name, { withTimezone: true });

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  authSubject: text("auth_subject").notNull().unique(),
  email: text("email").notNull(),
  displayName: text("display_name").notNull(),
  plan: planEnum("plan").notNull().default("free"),
  role: roleEnum("role").notNull().default("user"),
  stripeCustomerId: text("stripe_customer_id").unique(),
  bannedAt: ts("banned_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const generations = pgTable("generations", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  prompt: text("prompt").notNull(),
  aspect: aspectEnum("aspect").notNull(),
  visibility: visibilityEnum("visibility").notNull(),
  status: generationStatusEnum("status").notNull().default("queued"),
  error: text("error"),
  attempts: integer("attempts").notNull().default(0),
  createdAt: ts("created_at").notNull().defaultNow(),
  startedAt: ts("started_at"),
  finishedAt: ts("finished_at"),
}, (t) => [index("generations_user_created_idx").on(t.userId, t.createdAt)]);

export const images = pgTable("images", {
  id: uuid("id").primaryKey().defaultRandom(),
  generationId: uuid("generation_id").notNull().unique().references(() => generations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  storageKey: text("storage_key").notNull().unique(),
  contentType: text("content_type").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  model: text("model").notNull(),
  visibility: visibilityEnum("visibility").notNull(),
  moderation: moderationEnum("moderation").notNull().default("pending"),
  moderationLabels: jsonb("moderation_labels").$type<string[]>().notNull().default([]),
  publishedAt: ts("published_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [
  index("images_user_created_idx").on(t.userId, t.createdAt),
  // The public gallery query reads only this slice, newest first.
  index("images_gallery_idx").on(t.publishedAt.desc(), t.id.desc())
    .where(sql`${t.visibility} = 'public' and ${t.moderation} = 'approved'`),
  index("images_moderation_idx").on(t.moderation),
]);

export const reports = pgTable("reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  imageId: uuid("image_id").notNull().references(() => images.id, { onDelete: "cascade" }),
  reporterId: uuid("reporter_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),
  status: reportStatusEnum("status").notNull().default("open"),
  createdAt: ts("created_at").notNull().defaultNow(),
  resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
  resolvedAt: ts("resolved_at"),
}, (t) => [
  uniqueIndex("reports_one_per_reporter_idx").on(t.imageId, t.reporterId),
  index("reports_status_idx").on(t.status),
]);

/** The local job queue (production uses SQS instead). */
export const jobs = pgTable("jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  payload: jsonb("payload").notNull(),
  attempts: integer("attempts").notNull().default(0),
  availableAt: ts("available_at").notNull().defaultNow(),
  lockedUntil: ts("locked_until"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("jobs_available_idx").on(t.availableAt)]);
