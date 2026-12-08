/* Every query the app runs, in one place. Returns plain domain objects from @a-image/core. */
import type { AspectRatio, Generation, GenerationStatus, Image, ModerationStatus, Plan, Report, Role, User, Visibility } from "@a-image/core";
import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "./client.js";
import { generations, images, reports, users } from "./schema.js";

export interface Page<T> { items: T[]; nextCursor: string | null }
export interface GalleryItem { image: Image; owner: { id: string; displayName: string }; prompt: string }
export interface UserImageItem { image: Image; prompt: string }
export interface ReviewItem { image: Image; prompt: string; owner: Pick<User, "id" | "displayName" | "email">; openReports: number; reasons: string[] }

const COUNTED: GenerationStatus[] = ["queued", "running", "succeeded"];

function encodeCursor(at: Date, id: string): string {
  return Buffer.from(`${at.toISOString()}|${id}`).toString("base64url");
}
function decodeCursor(cursor: string | undefined): { at: Date; id: string } | undefined {
  if (!cursor) return undefined;
  const [at, id] = Buffer.from(cursor, "base64url").toString().split("|");
  const date = new Date(at ?? "");
  return id && !Number.isNaN(date.getTime()) ? { at: date, id } : undefined;
}

export class Repo {
  constructor(private readonly db: Db) {}

  // ---------- users ----------

  async upsertUser(input: { authSubject: string; email: string; displayName: string }): Promise<User> {
    const [row] = await this.db.insert(users).values(input)
      .onConflictDoUpdate({ target: users.authSubject, set: { email: input.email } })
      .returning();
    return row!;
  }

  async getUser(id: string): Promise<User | undefined> {
    return (await this.db.select().from(users).where(eq(users.id, id)))[0];
  }

  async findUserByCustomerId(customerId: string): Promise<User | undefined> {
    return (await this.db.select().from(users).where(eq(users.stripeCustomerId, customerId)))[0];
  }

  async setPlan(userId: string, plan: Plan, customerId?: string): Promise<void> {
    await this.db.update(users).set({ plan, ...(customerId ? { stripeCustomerId: customerId } : {}) }).where(eq(users.id, userId));
  }

  async setRole(userId: string, role: Role): Promise<void> {
    await this.db.update(users).set({ role }).where(eq(users.id, userId));
  }

  async banUser(userId: string, now: Date): Promise<void> {
    await this.db.update(users).set({ bannedAt: now }).where(eq(users.id, userId));
  }

  async storageKeysForUser(userId: string): Promise<string[]> {
    const rows = await this.db.select({ key: images.storageKey }).from(images).where(eq(images.userId, userId));
    return rows.map((r) => r.key);
  }

  /** Deletes the account and everything in it; returns the stored files to delete. */
  async deleteUser(userId: string): Promise<string[]> {
    const keys = await this.db.select({ key: images.storageKey }).from(images).where(eq(images.userId, userId));
    await this.db.delete(users).where(eq(users.id, userId));
    return keys.map((k) => k.key);
  }

  // ---------- generations ----------

  async createGeneration(g: {
    userId: string; prompt: string; aspect: AspectRatio; visibility: Visibility;
    status?: GenerationStatus; error?: string | null;
  }): Promise<Generation> {
    const [row] = await this.db.insert(generations).values(g).returning();
    return row!;
  }

  /** Requests that count towards the daily quota: blocked prompts and our own failures don't. */
  async countGenerationsSince(userId: string, since: Date): Promise<number> {
    const [row] = await this.db.select({ n: count() }).from(generations).where(and(
      eq(generations.userId, userId),
      inArray(generations.status, COUNTED),
      sql`${generations.createdAt} >= ${since}`,
    ));
    return row?.n ?? 0;
  }

  async getGeneration(id: string): Promise<Generation | undefined> {
    return (await this.db.select().from(generations).where(eq(generations.id, id)))[0];
  }

  /** Marks a generation as running; undefined if it's already finished (a duplicate delivery). */
  async startGeneration(id: string, now: Date): Promise<Generation | undefined> {
    const [row] = await this.db.update(generations)
      .set({ status: "running", startedAt: now, attempts: sql`${generations.attempts} + 1` })
      .where(and(eq(generations.id, id), inArray(generations.status, ["queued", "running"])))
      .returning();
    return row;
  }

  async finishGeneration(id: string, status: "succeeded" | "failed" | "blocked", now: Date, error: string | null = null): Promise<void> {
    await this.db.update(generations).set({ status, finishedAt: now, error }).where(eq(generations.id, id));
  }

  async requeueGeneration(id: string, error: string): Promise<void> {
    await this.db.update(generations).set({ status: "queued", error }).where(eq(generations.id, id));
  }

  // ---------- images ----------

  async createImage(img: {
    id?: string; generationId: string; userId: string; storageKey: string; contentType: string;
    width: number; height: number; model: string; visibility: Visibility;
  }): Promise<Image> {
    const [row] = await this.db.insert(images).values(img).returning();
    return row!;
  }

  async getImageWithOwner(id: string): Promise<{ image: Image; owner: User; prompt: string } | undefined> {
    const [row] = await this.db.select({ image: images, owner: users, prompt: generations.prompt }).from(images)
      .innerJoin(users, eq(users.id, images.userId))
      .innerJoin(generations, eq(generations.id, images.generationId))
      .where(eq(images.id, id));
    return row;
  }

  async getImageByGeneration(generationId: string): Promise<Image | undefined> {
    return (await this.db.select().from(images).where(eq(images.generationId, generationId)))[0];
  }

  /** Public gallery: newest first, only what isPubliclyListed allows. */
  async listGallery(opts: { limit: number; cursor?: string }): Promise<Page<GalleryItem>> {
    const c = decodeCursor(opts.cursor);
    const rows = await this.db.select({ image: images, owner: { id: users.id, displayName: users.displayName }, prompt: generations.prompt })
      .from(images).innerJoin(users, eq(users.id, images.userId))
      .innerJoin(generations, eq(generations.id, images.generationId))
      .where(and(
        eq(images.visibility, "public"), eq(images.moderation, "approved"), isNull(users.bannedAt),
        c ? sql`(${images.publishedAt}, ${images.id}) < (${c.at}, ${c.id})` : undefined,
      ))
      .orderBy(desc(images.publishedAt), desc(images.id))
      .limit(opts.limit + 1);
    const items = rows.slice(0, opts.limit);
    const last = items.at(-1);
    return { items, nextCursor: rows.length > opts.limit && last ? encodeCursor(last.image.publishedAt!, last.image.id) : null };
  }

  /** A user's own images, newest first; removed images are hidden from them too. */
  async listUserImages(userId: string, opts: { limit: number; cursor?: string }): Promise<Page<UserImageItem>> {
    const c = decodeCursor(opts.cursor);
    const rows = await this.db.select({ image: images, prompt: generations.prompt })
      .from(images).innerJoin(generations, eq(generations.id, images.generationId))
      .where(and(
        eq(images.userId, userId),
        sql`${images.moderation} <> 'removed'`,
        c ? sql`(${images.createdAt}, ${images.id}) < (${c.at}, ${c.id})` : undefined,
      ))
      .orderBy(desc(images.createdAt), desc(images.id)).limit(opts.limit + 1);
    const items = rows.slice(0, opts.limit);
    const last = items.at(-1);
    return { items, nextCursor: rows.length > opts.limit && last ? encodeCursor(last.image.createdAt, last.image.id) : null };
  }

  /** Records a moderation decision. An image is published the first time it is public and approved. */
  async setModeration(id: string, moderation: ModerationStatus, labels: string[], now: Date): Promise<Image | undefined> {
    const [row] = await this.db.update(images).set({
      moderation,
      moderationLabels: labels,
      publishedAt: sql`case when ${moderation} = 'approved' and ${images.visibility} = 'public'
        then coalesce(${images.publishedAt}, ${now}) else ${images.publishedAt} end`,
    }).where(eq(images.id, id)).returning();
    return row;
  }

  async setVisibility(id: string, visibility: Visibility, now: Date): Promise<Image | undefined> {
    const [row] = await this.db.update(images).set({
      visibility,
      publishedAt: sql`case when ${visibility} = 'public' and ${images.moderation} = 'approved'
        then coalesce(${images.publishedAt}, ${now}) else ${images.publishedAt} end`,
    }).where(eq(images.id, id)).returning();
    return row;
  }

  /** Deletes an image record; returns its storage key so the file can be deleted too. */
  async deleteImage(id: string): Promise<string | undefined> {
    const [row] = await this.db.delete(images).where(eq(images.id, id)).returning({ key: images.storageKey });
    return row?.key;
  }

  /** Images waiting for a human: flagged by the AI check or by user reports. */
  async listReviewQueue(limit: number): Promise<ReviewItem[]> {
    const rows = await this.db.select({
      image: images,
      prompt: generations.prompt,
      owner: { id: users.id, displayName: users.displayName, email: users.email },
    }).from(images).innerJoin(users, eq(users.id, images.userId))
      .innerJoin(generations, eq(generations.id, images.generationId))
      .where(eq(images.moderation, "flagged")).orderBy(images.createdAt).limit(limit);
    if (!rows.length) return [];
    const open = await this.db.select({ imageId: reports.imageId, reason: reports.reason }).from(reports)
      .where(and(eq(reports.status, "open"), inArray(reports.imageId, rows.map((r) => r.image.id))));
    return rows.map((r) => {
      const mine = open.filter((o) => o.imageId === r.image.id);
      return { ...r, openReports: mine.length, reasons: mine.map((o) => o.reason) };
    });
  }

  // ---------- reports ----------

  /** One report per person per image; returns how many open reports the image now has. */
  async addReport(imageId: string, reporterId: string, reason: string): Promise<{ created: boolean; openReports: number }> {
    const inserted = await this.db.insert(reports).values({ imageId, reporterId, reason })
      .onConflictDoNothing().returning({ id: reports.id });
    const [row] = await this.db.select({ n: count() }).from(reports)
      .where(and(eq(reports.imageId, imageId), eq(reports.status, "open")));
    return { created: inserted.length > 0, openReports: row?.n ?? 0 };
  }

  async resolveReports(imageId: string, status: "actioned" | "dismissed", adminId: string, now: Date): Promise<number> {
    const rows = await this.db.update(reports).set({ status, resolvedBy: adminId, resolvedAt: now })
      .where(and(eq(reports.imageId, imageId), eq(reports.status, "open"))).returning({ id: reports.id });
    return rows.length;
  }

  // ---------- privacy ----------

  /** Everything stored about a user (POPIA / GDPR access request). */
  async exportUser(userId: string): Promise<{ user: User | undefined; generations: Generation[]; images: Image[]; reports: Report[] }> {
    const [user, gens, imgs, reps] = await Promise.all([
      this.getUser(userId),
      this.db.select().from(generations).where(eq(generations.userId, userId)).orderBy(generations.createdAt),
      this.db.select().from(images).where(eq(images.userId, userId)).orderBy(images.createdAt),
      this.db.select().from(reports).where(eq(reports.reporterId, userId)).orderBy(reports.createdAt),
    ]);
    return { user, generations: gens, images: imgs, reports: reps };
  }
}
