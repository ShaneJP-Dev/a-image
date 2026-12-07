import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { storageKeyFor } from "@a-image/core";
import { DiskStorage, FakePayments, LocalModerator, PlaceholderGenerator } from "./local.js";

test("placeholder images match the aspect ratio and escape the prompt", async () => {
  const img = await new PlaceholderGenerator().generate({ prompt: `<script>alert("x")</script> & a fox`, aspect: "16:9" });
  const svg = new TextDecoder().decode(img.bytes);
  assert.equal(img.width, 1280);
  assert.equal(img.height, 720);
  assert.equal(img.contentType, "image/svg+xml");
  assert.ok(!svg.includes("<script>"), "prompt text must never become markup");
  assert.ok(svg.includes("&lt;script&gt;"));
});

test("disk storage round-trips files and refuses paths outside its folder", async () => {
  const s = new DiskStorage(mkdtempSync(join(tmpdir(), "aimg-")));
  const key = storageKeyFor("u1", "i1", "image/png");
  assert.equal(key, "images/u1/i1.png");
  await s.put(key, new Uint8Array([1, 2, 3]), "image/png");
  const got = await s.get(key);
  assert.deepEqual([...got!.bytes], [1, 2, 3]);
  assert.equal(got!.contentType, "image/png");
  await s.delete(key);
  await s.delete(key);
  assert.equal(await s.get(key), undefined);
  await assert.rejects(s.put("../escape.png", new Uint8Array(), "image/png"), /Invalid storage key/);
  await assert.rejects(s.get("/etc/passwd"), /Invalid storage key/);
});

test("local moderator applies the prompt policy and the FLAG-ME test marker", async () => {
  const m = new LocalModerator();
  assert.equal((await m.checkPrompt("a nude portrait")).allowed, false);
  const gen = new PlaceholderGenerator();
  const ok = await gen.generate({ prompt: "a calm lake", aspect: "1:1" });
  const flag = await gen.generate({ prompt: "please FLAG-ME", aspect: "1:1" });
  assert.equal((await m.checkImage(ok)).verdict, "approved");
  assert.deepEqual(await m.checkImage(flag), { verdict: "flagged", labels: ["local_test_flag"] });
});

test("fake payments: checkout returns to the app, webhooks need the secret", async () => {
  const p = new FakePayments({ secret: "dev-secret" });
  const { url } = await p.createCheckout({ id: "u1" }, { success: "http://localhost:3000/billing/done", cancel: "http://x/c" });
  assert.equal(new URL(url).searchParams.get("fake_checkout"), "u1");
  const body = Buffer.from(JSON.stringify({ userId: "u1", plan: "pro" }));
  assert.deepEqual(await p.parseWebhook(body, "dev-secret"), { type: "plan_changed", userId: "u1", plan: "pro", customerId: undefined });
  await assert.rejects(p.parseWebhook(body, "wrong"), /Invalid webhook signature/);
});
