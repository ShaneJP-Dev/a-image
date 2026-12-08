import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { randomUUID } from "node:crypto";
import { openDatabase, type Database } from "./client.js";
import { PostgresJobQueue } from "./queue.js";
import { createTestDatabase, type TestDatabase } from "./testing.js";
import { Repo } from "./repo.js";

let database: Database;
let testDb: TestDatabase;
let repo: Repo;
const now = new Date("2026-12-07T10:00:00Z");

before(async () => {
  testDb = await createTestDatabase();
  database = await openDatabase(testDb.url);
  await database.migrate();
  repo = new Repo(database.db);
});
after(async () => { await database.close(); await testDb.drop(); });

const newUser = (name = "Sam") => repo.upsertUser({ authSubject: randomUUID(), email: `${randomUUID()}@example.com`, displayName: name });

async function newImage(userId: string, visibility: "public" | "private" = "public") {
  const g = await repo.createGeneration({ userId, prompt: "a red fox", aspect: "1:1", visibility });
  return repo.createImage({ generationId: g.id, userId, storageKey: `img/${g.id}.png`, contentType: "image/png", width: 1024, height: 1024, model: "test", visibility });
}

describe("users", () => {
  test("upsert is idempotent per identity and keeps the plan", async () => {
    const sub = randomUUID();
    const a = await repo.upsertUser({ authSubject: sub, email: "a@x.com", displayName: "A" });
    await repo.setPlan(a.id, "pro", "cus_123");
    const b = await repo.upsertUser({ authSubject: sub, email: "new@x.com", displayName: "A" });
    assert.equal(b.id, a.id);
    assert.equal(b.plan, "pro");
    assert.equal(b.email, "new@x.com");
    assert.equal((await repo.findUserByCustomerId("cus_123"))?.id, a.id);
  });
});

describe("quota counting", () => {
  test("counts today's requests, not blocked prompts or our failures", async () => {
    const u = await newUser();
    await repo.createGeneration({ userId: u.id, prompt: "ok", aspect: "1:1", visibility: "public" });
    await repo.createGeneration({ userId: u.id, prompt: "bad", aspect: "1:1", visibility: "public", status: "blocked" });
    const failed = await repo.createGeneration({ userId: u.id, prompt: "oops", aspect: "1:1", visibility: "public" });
    await repo.finishGeneration(failed.id, "failed", now, "boom");
    assert.equal(await repo.countGenerationsSince(u.id, new Date(0)), 1);
    assert.equal(await repo.countGenerationsSince(u.id, new Date(Date.now() + 60_000)), 0);
  });
});

describe("gallery", () => {
  test("lists only public, approved images from active owners, newest first, with paging", async () => {
    const alice = await newUser("Alice");
    const banned = await newUser("Banned");
    const pub = [] as string[];
    for (let i = 0; i < 3; i++) {
      const img = await newImage(alice.id);
      await repo.setModeration(img.id, "approved", [], new Date(now.getTime() + i * 1000));
      pub.push(img.id);
    }
    const priv = await newImage(alice.id, "private");
    await repo.setModeration(priv.id, "approved", [], now);
    const flagged = await newImage(alice.id);
    await repo.setModeration(flagged.id, "flagged", ["Explicit"], now);
    const bannedImg = await newImage(banned.id);
    await repo.setModeration(bannedImg.id, "approved", [], now);
    await repo.banUser(banned.id, now);

    const first = await repo.listGallery({ limit: 2 });
    const second = await repo.listGallery({ limit: 2, cursor: first.nextCursor! });
    const ids = [...first.items, ...second.items].map((i) => i.image.id).filter((id) => pub.includes(id) || [priv.id, flagged.id, bannedImg.id].includes(id));
    assert.deepEqual(ids, [...pub].reverse());
    assert.equal(first.items[0]?.owner.displayName, "Alice");
  });

  test("an image is published once: the first time it is public and approved", async () => {
    const u = await newUser();
    const img = await newImage(u.id, "private");
    const approved = await repo.setModeration(img.id, "approved", [], now);
    assert.equal(approved?.publishedAt, null);
    const shared = await repo.setVisibility(img.id, "public", new Date("2026-12-08T00:00:00Z"));
    assert.equal(shared?.publishedAt?.toISOString(), "2026-12-08T00:00:00.000Z");
    const again = await repo.setVisibility(img.id, "public", new Date("2026-12-09T00:00:00Z"));
    assert.equal(again?.publishedAt?.toISOString(), "2026-12-08T00:00:00.000Z");
  });
});

describe("reports and review", () => {
  test("one report per person, counted, and flagged images appear in the review queue", async () => {
    const owner = await newUser();
    const img = await newImage(owner.id);
    const r1 = await newUser(); const r2 = await newUser();
    assert.deepEqual(await repo.addReport(img.id, r1.id, "spam"), { created: true, openReports: 1 });
    assert.deepEqual(await repo.addReport(img.id, r1.id, "again"), { created: false, openReports: 1 });
    assert.deepEqual(await repo.addReport(img.id, r2.id, "offensive"), { created: true, openReports: 2 });
    await repo.setModeration(img.id, "flagged", ["user_reports"], now);
    const queue = await repo.listReviewQueue(50);
    const item = queue.find((q) => q.image.id === img.id);
    assert.equal(item?.openReports, 2);
    assert.equal(item?.prompt, "a red fox", "moderators see what was asked for");
    assert.deepEqual(item?.reasons.sort(), ["offensive", "spam"]);
    const admin = await newUser();
    assert.equal(await repo.resolveReports(img.id, "dismissed", admin.id, now), 2);
  });
});

describe("privacy", () => {
  test("export includes everything; delete removes the account and returns its files", async () => {
    const u = await newUser();
    const img = await newImage(u.id);
    const data = await repo.exportUser(u.id);
    assert.equal(data.images[0]?.id, img.id);
    assert.equal(data.generations.length, 1);
    assert.deepEqual(await repo.deleteUser(u.id), [img.storageKey]);
    assert.equal(await repo.getUser(u.id), undefined);
    assert.equal((await repo.getImageWithOwner(img.id)), undefined);
  });
});

describe("postgres job queue", () => {
  test("delivers once, hides it while locked, and ack removes it", async () => {
    const q = new PostgresJobQueue(database.db, { pollMs: 10 });
    const id = randomUUID();
    await q.enqueue({ generationId: id });
    const got = await q.receive({ waitMs: 100 });
    assert.equal(got?.job.generationId, id);
    assert.equal(got?.attempt, 1);
    assert.equal(await q.receive({ waitMs: 30 }), undefined, "locked jobs aren't handed out twice");
    await got!.ack();
    assert.equal(await q.depth(), 0);
  });

  test("retry redelivers after the delay, and a dead worker's job comes back after the lock", async () => {
    const q = new PostgresJobQueue(database.db, { pollMs: 10, lockMs: 80 });
    await q.enqueue({ generationId: "g1" });
    const first = await q.receive({ waitMs: 100 });
    await first!.retry(60);
    assert.equal(await q.receive({ waitMs: 20 }), undefined);
    const second = await q.receive({ waitMs: 300 });
    assert.equal(second?.attempt, 2);
    // second worker "dies" without acking: the job reappears once its lock expires
    const third = await q.receive({ waitMs: 400 });
    assert.equal(third?.attempt, 3);
    await third!.ack();
  });
});
