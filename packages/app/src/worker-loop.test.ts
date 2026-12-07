import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ImageGenerator } from "@a-image/core";
import { createTestDatabase } from "@a-image/db";
import { createLocalServices } from "./local-services.js";
import { requestGeneration, type JobOutcome } from "./use-cases.js";
import { runWorker } from "./worker-loop.js";

test("the worker loop processes jobs in parallel, retries failures and stops cleanly", async () => {
  const testDb = await createTestDatabase();
  const { services, database } = await createLocalServices({ databaseUrl: testDb.url, storageDir: mkdtempSync(join(tmpdir(), "aimg-w-")) });
  let calls = 0;
  const flaky: ImageGenerator = {
    name: "flaky",
    async generate(req) {
      calls++;
      if (req.prompt.includes("flaky") && calls % 2 === 1) throw new Error("throttled");
      return { bytes: new TextEncoder().encode("<svg/>"), contentType: "image/svg+xml", width: 1, height: 1, model: "test" };
    },
  };
  const s = { ...services, generator: flaky };
  const user = await s.repo.upsertUser({ authSubject: randomUUID(), email: "w@x.com", displayName: "W" });
  for (const p of ["one fox", "two foxes", "a flaky fox"]) await requestGeneration(s, user, { prompt: p, aspect: "1:1" });

  const outcomes: JobOutcome["kind"][] = [];
  const worker = runWorker(s, { concurrency: 2, waitMs: 50, retryDelayMs: () => 0, onOutcome: (o) => outcomes.push(o.kind) });
  for (let i = 0; i < 100 && outcomes.filter((k) => k === "succeeded").length < 3; i++) await new Promise((r) => setTimeout(r, 20));
  await worker.stop();

  assert.equal(outcomes.filter((k) => k === "succeeded").length, 3);
  assert.ok(outcomes.includes("retry"), "the flaky job was retried");
  assert.equal(worker.busy(), 0);
  await database.close();
  await testDb.drop();
});
