import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { DomainError, GenerationError, PLANS, type ImageGenerator, type User } from "@a-image/core";
import { createTestDatabase, type Database, type TestDatabase } from "@a-image/db";
import { createLocalServices } from "./local-services.js";
import {
  applyBillingEvent, changeVisibility, deleteAccount, getViewableImage, processGeneration, reportImage,
  requestGeneration, reviewImage, type Services,
} from "./use-cases.js";

let s: Services;
let database: Database;
let testDb: TestDatabase;

before(async () => {
  testDb = await createTestDatabase();
  ({ services: s, database } = await createLocalServices({ databaseUrl: testDb.url, storageDir: mkdtempSync(join(tmpdir(), "aimg-")) }));
});
after(async () => { await database.close(); await testDb.drop(); });

const code = (c: string) => (e: unknown) => e instanceof DomainError && e.code === c;

async function user(plan: "free" | "pro" = "free", role: "user" | "admin" = "user"): Promise<User> {
  const u = await s.repo.upsertUser({ authSubject: randomUUID(), email: `${randomUUID()}@x.com`, displayName: "Tester" });
  if (plan !== "free") await s.repo.setPlan(u.id, plan);
  if (role !== "user") await s.repo.setRole(u.id, role);
  return (await s.repo.getUser(u.id))!;
}

/** Runs the queue the way the worker does, until it's empty. */
async function drain(svc: Services = s) {
  const outcomes = [];
  for (;;) {
    const got = await svc.queue.receive({ waitMs: 0 });
    if (!got) return outcomes;
    const out = await processGeneration(svc, got.job, got.attempt);
    outcomes.push(out);
    if (out.kind === "retry") await got.retry(0); else await got.ack();
  }
}

const inGallery = async (imageId: string) => (await s.repo.listGallery({ limit: 100 })).items.some((i) => i.image.id === imageId);

describe("free users", () => {
  test("their images are generated, checked and published to the gallery", async () => {
    const u = await user();
    const { generation, quota } = await requestGeneration(s, u, { prompt: "A lighthouse at dawn", aspect: "16:9" });
    assert.equal(generation.visibility, "public");
    assert.equal(quota.used, 1);
    const [out] = await drain();
    assert.equal(out?.kind, "succeeded");
    const imageId = (out as { imageId: string }).imageId;
    assert.ok(await inGallery(imageId));
    const { prompt, image } = await getViewableImage(s, null, imageId);
    assert.equal(prompt, "A lighthouse at dawn");
    assert.equal(image.width, 1280);
  });

  test("can't make images private", async () => {
    const u = await user();
    await assert.rejects(requestGeneration(s, u, { prompt: "a secret", aspect: "1:1", visibility: "private" }), code("forbidden"));
  });

  test("hit a daily limit, with an upgrade hint", async () => {
    const u = await user();
    for (let i = 0; i < PLANS.free.dailyLimit; i++) await requestGeneration(s, u, { prompt: `cat number ${i}`, aspect: "1:1" });
    await assert.rejects(requestGeneration(s, u, { prompt: "one more cat", aspect: "1:1" }),
      (e: unknown) => e instanceof DomainError && e.code === "quota_exceeded" && e.details?.upgrade === true);
    await drain();
  });

  test("blocked prompts are refused, recorded, and don't use up the quota", async () => {
    const u = await user();
    await assert.rejects(requestGeneration(s, u, { prompt: "a nude portrait", aspect: "1:1" }), code("prompt_blocked"));
    const { quota } = await requestGeneration(s, u, { prompt: "a red bicycle", aspect: "1:1" });
    assert.equal(quota.used, 1);
    await drain();
  });
});

describe("pro users", () => {
  test("images are private by default, and appear in the gallery only when shared", async () => {
    const u = await user("pro");
    await requestGeneration(s, u, { prompt: "a private sketch", aspect: "1:1" });
    const [out] = await drain();
    const imageId = (out as { imageId: string }).imageId;
    assert.equal(await inGallery(imageId), false);
    await assert.rejects(getViewableImage(s, null, imageId), code("not_found"));
    await assert.rejects(getViewableImage(s, await user(), imageId), code("not_found"));
    assert.ok(await getViewableImage(s, u, imageId));
    await changeVisibility(s, u, imageId, "public");
    assert.ok(await inGallery(imageId));
  });
});

describe("moderation", () => {
  test("flagged images wait for an admin; approve publishes, remove hides even from the owner", async () => {
    const u = await user();
    const admin = await user("free", "admin");
    await requestGeneration(s, u, { prompt: "test FLAG-ME one", aspect: "1:1" });
    await requestGeneration(s, u, { prompt: "test FLAG-ME two", aspect: "1:1" });
    const [a, b] = (await drain()) as { imageId: string; moderation: string }[];
    assert.equal(a?.moderation, "flagged");
    assert.equal(await inGallery(a!.imageId), false);
    await assert.rejects(reviewImage(s, u, a!.imageId, "approve"), code("forbidden"));
    await reviewImage(s, admin, a!.imageId, "approve");
    assert.ok(await inGallery(a!.imageId));
    await reviewImage(s, admin, b!.imageId, "remove");
    await assert.rejects(getViewableImage(s, u, b!.imageId), code("not_found"));
  });

  test("enough reports hide an image until reviewed; you can't report your own", async () => {
    const owner = await user();
    await requestGeneration(s, owner, { prompt: "a crowded market", aspect: "1:1" });
    const [out] = await drain();
    const imageId = (out as { imageId: string }).imageId;
    await assert.rejects(reportImage(s, owner, imageId, "spam"), code("validation"));
    assert.deepEqual(await reportImage(s, await user(), imageId, "spam"), { hidden: false });
    assert.deepEqual(await reportImage(s, await user(), imageId, "hate"), { hidden: false });
    assert.deepEqual(await reportImage(s, await user(), imageId, "other"), { hidden: true });
    assert.equal(await inGallery(imageId), false);
    const queue = await s.repo.listReviewQueue(100);
    assert.equal(queue.find((q) => q.image.id === imageId)?.openReports, 3);
  });
});

describe("worker resilience", () => {
  test("a failing generator is retried, then the job is marked failed", async () => {
    const failing: ImageGenerator = { name: "broken", generate: async () => { throw new Error("Bedrock throttled"); } };
    const svc = { ...s, generator: failing };
    const u = await user();
    const { generation } = await requestGeneration(svc, u, { prompt: "doomed", aspect: "1:1" });
    const kinds = (await drain(svc)).map((o) => o.kind);
    assert.deepEqual(kinds, ["retry", "retry", "failed"]);
    const g = await s.repo.getGeneration(generation.id);
    assert.equal(g?.status, "failed");
    assert.equal(g?.error, "Bedrock throttled");
  });

  test("a provider safety refusal is blocked at once and doesn't use the quota; fatal errors aren't retried", async () => {
    const u = await user();
    const refusing: ImageGenerator = { name: "refuses", generate: async () => { throw new GenerationError("rejected", "provider safety filter"); } };
    const { generation } = await requestGeneration({ ...s, generator: refusing }, u, { prompt: "edgy but allowed", aspect: "1:1" });
    assert.deepEqual((await drain({ ...s, generator: refusing })).map((o) => o.kind), ["blocked"]);
    assert.equal((await s.repo.getGeneration(generation.id))?.status, "blocked");
    assert.equal(await s.repo.countGenerationsSince(u.id, new Date(0)), 0);

    const misconfigured: ImageGenerator = { name: "bad-key", generate: async () => { throw new GenerationError("fatal", "invalid API key"); } };
    await requestGeneration({ ...s, generator: misconfigured }, u, { prompt: "a quiet harbour", aspect: "1:1" });
    assert.deepEqual((await drain({ ...s, generator: misconfigured })).map((o) => o.kind), ["failed"]);
  });

  test("a duplicate delivery is skipped", async () => {
    const u = await user();
    const { generation } = await requestGeneration(s, u, { prompt: "only once", aspect: "1:1" });
    await drain();
    assert.deepEqual(await processGeneration(s, { generationId: generation.id }, 2), { kind: "skipped", reason: "already succeeded" });
  });
});

describe("account and billing", () => {
  test("deleting an account removes its files and data", async () => {
    const u = await user();
    await requestGeneration(s, u, { prompt: "a short-lived fox", aspect: "1:1" });
    const [out] = await drain();
    const { image } = await getViewableImage(s, u, (out as { imageId: string }).imageId);
    assert.ok(await s.storage.get(image.storageKey));
    await deleteAccount(s, u);
    assert.equal(await s.storage.get(image.storageKey), undefined);
    assert.equal(await s.repo.getUser(u.id), undefined);
  });

  test("a billing event upgrades the plan", async () => {
    const u = await user();
    await applyBillingEvent(s, { type: "plan_changed", userId: u.id, plan: "pro", customerId: "cus_1" });
    assert.equal((await s.repo.getUser(u.id))?.plan, "pro");
  });
});
