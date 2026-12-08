import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { createLocalServices, processGeneration, type Services } from "@a-image/app";
import { createTestDatabase, type Database, type TestDatabase } from "@a-image/db";
import { buildApp, type ZodApp } from "./app.js";
import { devAuthenticator } from "./auth.js";
import { loadConfig } from "./config.js";
import { createMetrics } from "./metrics.js";

let app: ZodApp;
let s: Services;
let database: Database;
let testDb: TestDatabase;

before(async () => {
  testDb = await createTestDatabase();
  const config = loadConfig({ LOG_LEVEL: "silent", ADMIN_EMAILS: "admin@a-image.test", WEBHOOK_SECRET: "whsec_test" });
  ({ services: s, database } = await createLocalServices({
    databaseUrl: testDb.url, storageDir: mkdtempSync(join(tmpdir(), "aimg-api-")), webhookSecret: "whsec_test",
  }));
  app = await buildApp({ services: s, config, auth: await devAuthenticator(), metrics: createMetrics(), ping: () => database.ping() });
});
after(async () => { await app.close(); await database.close(); await testDb.drop(); });

let n = 0;
async function login(email = `user${++n}@a-image.test`): Promise<{ auth: Record<string, string>; email: string }> {
  const res = await app.inject({ method: "POST", url: "/v1/dev/login", payload: { email } });
  assert.equal(res.statusCode, 200, res.body);
  return { auth: { authorization: `Bearer ${res.json().token}` }, email };
}

async function drain() {
  const out = [];
  for (;;) {
    const got = await s.queue.receive({ waitMs: 0 });
    if (!got) return out;
    out.push(await processGeneration(s, got.job, got.attempt));
    await got.ack();
  }
}

async function generate(auth: Record<string, string>, prompt: string, extra: Record<string, unknown> = {}) {
  const res = await app.inject({ method: "POST", url: "/v1/generations", headers: auth, payload: { prompt, ...extra } });
  assert.equal(res.statusCode, 202, res.body);
  await drain();
  const g = await app.inject({ method: "GET", url: `/v1/generations/${res.json().generation.id}`, headers: auth });
  return g.json().generation;
}

describe("operations", () => {
  test("health, readiness, metrics and OpenAPI docs", async () => {
    assert.equal((await app.inject("/healthz")).statusCode, 200);
    assert.equal((await app.inject("/readyz")).statusCode, 200);
    const metrics = (await app.inject("/metrics")).body;
    assert.match(metrics, /http_request_duration_seconds_bucket/);
    const docs = (await app.inject("/docs/json")).json();
    assert.ok(docs.paths["/v1/generations"]?.post, "OpenAPI documents the routes");
  });
});

describe("signing in", () => {
  test("requires a valid token", async () => {
    assert.equal((await app.inject({ method: "POST", url: "/v1/generations", payload: { prompt: "a fox" } })).statusCode, 401);
    const bad = await app.inject({ method: "GET", url: "/v1/me", headers: { authorization: "Bearer not-a-token" } });
    assert.equal(bad.statusCode, 401);
    assert.match(bad.json().error.message, /sign in again/);
  });
});

describe("generating", () => {
  test("a free user's image goes to the public gallery, served with safe headers", async () => {
    const { auth } = await login();
    const g = await generate(auth, "A lighthouse at dawn", { aspect: "16:9" });
    assert.equal(g.status, "succeeded");
    assert.equal(g.image.visibility, "public");
    assert.equal(g.image.moderation.status, "approved");

    const gallery = (await app.inject("/v1/gallery?limit=50")).json();
    const item = gallery.items.find((i: { id: string }) => i.id === g.image.id);
    assert.equal(item.prompt, "A lighthouse at dawn");
    assert.equal(item.moderation, undefined, "moderation details aren't public");

    const file = await app.inject(new URL(item.url).pathname);
    assert.equal(file.statusCode, 200);
    assert.equal(file.headers["content-type"], "image/svg+xml");
    assert.equal(file.headers["x-content-type-options"], "nosniff");
    assert.match(String(file.headers["content-security-policy"]), /sandbox/);
  });

  test("explains what's wrong: validation, plan limits, blocked prompts", async () => {
    const { auth } = await login();
    const short = await app.inject({ method: "POST", url: "/v1/generations", headers: auth, payload: { prompt: "hi" } });
    assert.equal(short.statusCode, 400);
    assert.match(short.json().error.message, /at least 3 characters/);
    const aspect = await app.inject({ method: "POST", url: "/v1/generations", headers: auth, payload: { prompt: "a fox", aspect: "4:3" } });
    assert.equal(aspect.statusCode, 400);
    const priv = await app.inject({ method: "POST", url: "/v1/generations", headers: auth, payload: { prompt: "a fox", visibility: "private" } });
    assert.equal(priv.statusCode, 403);
    const blocked = await app.inject({ method: "POST", url: "/v1/generations", headers: auth, payload: { prompt: "nsfw anime" } });
    assert.equal(blocked.statusCode, 422);
    assert.equal(blocked.json().error.details.category, "sexual");
  });
});

describe("private images", () => {
  test("only the owner can see them, through an expiring signed link", async () => {
    const owner = await login();
    // Upgrade through the (fake) payment webhook, exactly as Stripe would.
    const me = (await app.inject({ method: "GET", url: "/v1/me", headers: owner.auth })).json();
    const hook = await app.inject({
      method: "POST", url: "/v1/billing/webhook", headers: { "x-webhook-signature": "whsec_test", "content-type": "application/json" },
      payload: JSON.stringify({ userId: me.user.id, plan: "pro" }),
    });
    assert.equal(hook.statusCode, 200);
    assert.equal((await app.inject({ method: "GET", url: "/v1/me", headers: owner.auth })).json().user.plan, "pro");

    const g = await generate(owner.auth, "a private sketch");
    assert.equal(g.image.visibility, "private");
    const mine = (await app.inject({ method: "GET", url: "/v1/me/images", headers: owner.auth })).json();
    assert.equal(mine.items[0].prompt, "a private sketch", "My images shows each image's prompt");
    const url = new URL(g.image.url);
    assert.ok(url.searchParams.get("sig"), "private images get signed links");
    assert.equal((await app.inject(url.pathname + url.search)).statusCode, 200, "the signed link works without a token");

    const tampered = `${url.pathname}?exp=${url.searchParams.get("exp")}&sig=AAAA`;
    assert.equal((await app.inject(tampered)).statusCode, 404);
    const stranger = await login();
    assert.equal((await app.inject({ method: "GET", url: `/v1/images/${g.image.id}`, headers: stranger.auth })).statusCode, 404);
    assert.equal((await app.inject({ method: "GET", url: `/v1/images/${g.image.id}` })).statusCode, 404);

    const shared = await app.inject({ method: "PATCH", url: `/v1/images/${g.image.id}`, headers: owner.auth, payload: { visibility: "public" } });
    assert.equal(shared.json().image.visibility, "public");
    assert.equal((await app.inject(`/v1/images/${g.image.id}`)).statusCode, 200);
  });

  test("bad webhook signatures are rejected", async () => {
    const res = await app.inject({
      method: "POST", url: "/v1/billing/webhook", headers: { "x-webhook-signature": "nope", "content-type": "application/json" },
      payload: JSON.stringify({ userId: "x", plan: "pro" }),
    });
    assert.equal(res.statusCode, 400);
  });
});

describe("moderation", () => {
  test("reports hide an image; only admins can review; approving brings it back", async () => {
    const owner = await login();
    const g = await generate(owner.auth, "a crowded market");
    for (let i = 0; i < 3; i++) {
      const r = await app.inject({ method: "POST", url: `/v1/images/${g.image.id}/reports`, headers: (await login()).auth, payload: { reason: "spam" } });
      assert.equal(r.statusCode, 202);
    }
    assert.equal((await app.inject(`/v1/images/${g.image.id}`)).statusCode, 404, "hidden from the public");
    assert.equal((await app.inject({ method: "GET", url: "/v1/admin/review", headers: owner.auth })).statusCode, 403);

    const admin = await login("admin@a-image.test");
    const queue = (await app.inject({ method: "GET", url: "/v1/admin/review", headers: admin.auth })).json();
    const item = queue.items.find((i: { image: { id: string } }) => i.image.id === g.image.id);
    assert.equal(item.openReports, 3);
    const decided = await app.inject({ method: "POST", url: `/v1/admin/images/${g.image.id}/decision`, headers: admin.auth, payload: { decision: "approve" } });
    assert.equal(decided.statusCode, 200);
    assert.equal((await app.inject(`/v1/images/${g.image.id}`)).statusCode, 200);
  });
});

describe("your data", () => {
  test("export everything, then delete the account and its files", async () => {
    const { auth } = await login();
    const g = await generate(auth, "a short-lived fox");
    const exp = await app.inject({ method: "GET", url: "/v1/me/export", headers: auth });
    assert.match(String(exp.headers["content-disposition"]), /attachment/);
    assert.equal(exp.json().images[0].id, g.image.id);
    assert.equal((await app.inject({ method: "DELETE", url: "/v1/me", headers: auth })).statusCode, 204);
    assert.equal((await app.inject(new URL(g.image.url).pathname)).statusCode, 404);
  });
});
