import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { beforeEach, describe, test } from "node:test";
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { DeleteObjectCommand, GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { ChangeMessageVisibilityCommand, DeleteMessageCommand, ReceiveMessageCommand, SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";
import { sdkStreamMixin } from "@smithy/util-stream";
import { mockClient } from "aws-sdk-client-mock";
import { BedrockModerator, parseModerationReply, S3Storage, SqsJobQueue } from "./aws.js";

const creds = { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "secret" };

describe("S3 storage", () => {
  const client = new S3Client({ region: "eu-north-1", credentials: creds });
  const s3 = mockClient(client);
  const storage = new S3Storage({ client, bucket: "a-image-test" });
  beforeEach(() => s3.reset());

  test("puts, gets and deletes objects in the bucket", async () => {
    s3.on(PutObjectCommand).resolves({});
    s3.on(GetObjectCommand).resolves({ Body: sdkStreamMixin(Readable.from([Buffer.from([1, 2, 3])])), ContentType: "image/png" });
    s3.on(DeleteObjectCommand).resolves({});

    await storage.put("images/u/i.png", new Uint8Array([1, 2, 3]), "image/png");
    assert.deepEqual(s3.commandCalls(PutObjectCommand)[0]!.args[0].input, {
      Bucket: "a-image-test", Key: "images/u/i.png", Body: new Uint8Array([1, 2, 3]), ContentType: "image/png",
    });
    const got = await storage.get("images/u/i.png");
    assert.deepEqual([...got!.bytes], [1, 2, 3]);
    assert.equal(got!.contentType, "image/png");
    await storage.delete("images/u/i.png");
    assert.equal(s3.commandCalls(DeleteObjectCommand).length, 1);
  });

  test("a missing object is undefined, not an error", async () => {
    s3.on(GetObjectCommand).rejects(new NoSuchKey({ message: "not found", $metadata: {} }));
    assert.equal(await storage.get("nope.png"), undefined);
  });

  test("presigned links point at the object in eu-north-1 and expire", async () => {
    const url = new URL(await storage.signedUrl("images/u/i.png", 300));
    assert.match(url.hostname, /a-image-test\.s3\.eu-north-1\.amazonaws\.com/);
    assert.equal(url.pathname, "/images/u/i.png");
    assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
    assert.ok(url.searchParams.get("X-Amz-Signature"));
  });
});

describe("SQS queue", () => {
  const client = new SQSClient({ region: "eu-north-1", credentials: creds });
  const sqs = mockClient(client);
  const queueUrl = "https://sqs.eu-north-1.amazonaws.com/123456789012/a-image-jobs";
  const queue = new SqsJobQueue({ client, queueUrl });
  beforeEach(() => sqs.reset());

  test("enqueues jobs as JSON", async () => {
    sqs.on(SendMessageCommand).resolves({ MessageId: "m1" });
    await queue.enqueue({ generationId: "g1" });
    assert.deepEqual(sqs.commandCalls(SendMessageCommand)[0]!.args[0].input, { QueueUrl: queueUrl, MessageBody: '{"generationId":"g1"}' });
  });

  test("long-polls, reports the attempt, acks by deleting and retries by delaying", async () => {
    sqs.on(ReceiveMessageCommand).resolves({
      Messages: [{ MessageId: "m1", ReceiptHandle: "rh-1", Body: '{"generationId":"g1"}', Attributes: { ApproximateReceiveCount: "2" } }],
    });
    sqs.on(DeleteMessageCommand).resolves({});
    sqs.on(ChangeMessageVisibilityCommand).resolves({});

    const got = await queue.receive({ waitMs: 60_000 });
    const input = sqs.commandCalls(ReceiveMessageCommand)[0]!.args[0].input;
    assert.equal(input.WaitTimeSeconds, 20, "capped at SQS's 20-second long poll");
    assert.equal(input.MaxNumberOfMessages, 1);
    assert.deepEqual(got?.job, { generationId: "g1" });
    assert.equal(got?.attempt, 2);

    await got!.retry(4_500);
    assert.deepEqual(sqs.commandCalls(ChangeMessageVisibilityCommand)[0]!.args[0].input, { QueueUrl: queueUrl, ReceiptHandle: "rh-1", VisibilityTimeout: 5 });
    await got!.ack();
    assert.deepEqual(sqs.commandCalls(DeleteMessageCommand)[0]!.args[0].input, { QueueUrl: queueUrl, ReceiptHandle: "rh-1" });
  });

  test("an empty poll returns undefined; a malformed message throws so it reaches the dead-letter queue", async () => {
    sqs.on(ReceiveMessageCommand).resolvesOnce({}).resolvesOnce({ Messages: [{ MessageId: "bad", ReceiptHandle: "rh", Body: "not json" }] });
    assert.equal(await queue.receive({ waitMs: 0 }), undefined);
    await assert.rejects(queue.receive({ waitMs: 0 }));
    assert.equal(sqs.commandCalls(DeleteMessageCommand).length, 0);
  });
});

describe("Bedrock moderation", () => {
  const client = new BedrockRuntimeClient({ region: "eu-north-1", credentials: creds });
  const bedrock = mockClient(client);
  const moderator = new BedrockModerator({ client, modelId: "amazon.nova-lite-v1:0" });
  const png = { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), contentType: "image/png" };
  const reply = (text: string) => ({ output: { message: { role: "assistant" as const, content: [{ text }] } }, stopReason: "end_turn" as const, usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 }, metrics: { latencyMs: 1 } });
  beforeEach(() => bedrock.reset());

  test("sends the image to Nova Lite with a capped reply length and approves safe images", async () => {
    bedrock.on(ConverseCommand).resolves(reply('{"safe": true, "categories": [], "reason": "a landscape"}'));
    assert.deepEqual(await moderator.checkImage(png), { verdict: "approved", labels: [] });
    const input = bedrock.commandCalls(ConverseCommand)[0]!.args[0].input;
    assert.equal(input.modelId, "amazon.nova-lite-v1:0");
    assert.equal(input.inferenceConfig?.maxTokens, 200);
    assert.equal(input.messages?.[0]?.content?.[0]?.image?.format, "png");
  });

  test("flags unsafe images with their categories, ignoring anything unexpected", async () => {
    bedrock.on(ConverseCommand).resolves(reply('Sure: {"safe": false, "categories": ["violence", "made_up"], "reason": "gore"}'));
    assert.deepEqual(await moderator.checkImage(png), { verdict: "flagged", labels: ["violence"] });
  });

  test("fails closed: unclear replies and unsupported formats go to a human", async () => {
    assert.deepEqual(parseModerationReply("I can't help with that."), { verdict: "flagged", labels: ["moderation_unreadable"] });
    assert.deepEqual(parseModerationReply('{"safe": "maybe"}'), { verdict: "flagged", labels: ["moderation_unreadable"] });
    assert.deepEqual(parseModerationReply('{"safe": true, "categories": ["sexual"]}'), { verdict: "flagged", labels: ["sexual"] });
    assert.deepEqual(await moderator.checkImage({ bytes: new Uint8Array(), contentType: "image/svg+xml" }), { verdict: "flagged", labels: ["unsupported_format"] });
    assert.equal(bedrock.commandCalls(ConverseCommand).length, 0);
  });

  test("the prompt check uses the platform policy without calling Bedrock", async () => {
    assert.equal((await moderator.checkPrompt("a nude portrait")).allowed, false);
    assert.equal(bedrock.commandCalls(ConverseCommand).length, 0);
  });
});
