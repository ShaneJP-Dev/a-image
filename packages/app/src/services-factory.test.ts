import assert from "node:assert/strict";
import { test } from "node:test";
import { describeServices, servicesConfigFromEnv } from "./services-factory.js";

test("defaults to everything local", () => {
  const cfg = servicesConfigFromEnv({});
  assert.deepEqual(describeServices(cfg), {
    database: "pglite", storage: "disk:./.data/files", queue: "postgres", generator: "placeholder", moderator: "local", region: "eu-north-1",
  });
});

test("switches each piece to AWS independently", () => {
  const cfg = servicesConfigFromEnv({
    DATABASE_URL: "postgres://x/y", STORAGE: "s3", S3_BUCKET: "a-image-images", QUEUE: "sqs",
    SQS_QUEUE_URL: "https://sqs.eu-north-1.amazonaws.com/1/q", GENERATOR: "stability", STABILITY_API_KEY: "sk-x",
    MODERATOR: "bedrock",
  });
  assert.deepEqual(describeServices(cfg), {
    database: "postgres", storage: "s3://a-image-images", queue: "sqs", generator: "stability-core",
    moderator: "bedrock:amazon.nova-lite-v1:0", region: "eu-north-1",
  });
  assert.ok(!JSON.stringify(describeServices(cfg)).includes("sk-x"), "secrets never appear in the description");
});

test("lists every missing or invalid setting at once", () => {
  assert.throws(() => servicesConfigFromEnv({ STORAGE: "s3", QUEUE: "sqs", GENERATOR: "stability", MODERATOR: "rekognition" }), (e: Error) =>
    /S3_BUCKET is required/.test(e.message) && /SQS_QUEUE_URL is required/.test(e.message) &&
    /STABILITY_API_KEY is required/.test(e.message) && /MODERATOR must be one of local, bedrock/.test(e.message));
});
