/*
 * AWS implementations of the ports, all in the project's Region (eu-north-1):
 *   S3Storage          image files, served through short-lived presigned links
 *   SqsJobQueue        generation jobs (long polling; retries by delaying redelivery)
 *   BedrockModerator   image safety check with a vision model (Nova Lite) via the Converse API
 */
import { BedrockRuntimeClient, ConverseCommand, type ImageFormat } from "@aws-sdk/client-bedrock-runtime";
import { DeleteObjectCommand, GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ChangeMessageVisibilityCommand, DeleteMessageCommand, ReceiveMessageCommand, SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";
import {
  checkPromptPolicy,
  type ContentModerator, type GenerationJob, type ImageVerdict, type JobQueue, type ObjectStorage,
  type PromptVerdict, type ReceivedJob, type StoredObject,
} from "@a-image/core";

// ---------- S3 ----------

export class S3Storage implements ObjectStorage {
  constructor(private readonly o: { client: S3Client; bucket: string }) {}

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    await this.o.client.send(new PutObjectCommand({ Bucket: this.o.bucket, Key: key, Body: bytes, ContentType: contentType }));
  }

  async get(key: string): Promise<StoredObject | undefined> {
    try {
      const out = await this.o.client.send(new GetObjectCommand({ Bucket: this.o.bucket, Key: key }));
      // Always read the body: an unread stream keeps the socket open.
      const bytes = await out.Body!.transformToByteArray();
      return { bytes, contentType: out.ContentType ?? "application/octet-stream" };
    } catch (e) {
      if (e instanceof NoSuchKey || (e as { name?: string }).name === "NoSuchKey") return undefined;
      throw e;
    }
  }

  async delete(key: string): Promise<void> {
    await this.o.client.send(new DeleteObjectCommand({ Bucket: this.o.bucket, Key: key }));
  }

  async signedUrl(key: string, expiresInSeconds: number): Promise<string> {
    return getSignedUrl(this.o.client, new GetObjectCommand({ Bucket: this.o.bucket, Key: key }), { expiresIn: expiresInSeconds });
  }
}

// ---------- SQS ----------

/** SQS allows visibility timeouts up to 12 hours and long-poll waits up to 20 seconds. */
const MAX_VISIBILITY_S = 12 * 60 * 60;
const MAX_WAIT_S = 20;

export class SqsJobQueue implements JobQueue {
  readonly name = "sqs";
  constructor(private readonly o: { client: SQSClient; queueUrl: string }) {}

  async enqueue(job: GenerationJob): Promise<void> {
    await this.o.client.send(new SendMessageCommand({ QueueUrl: this.o.queueUrl, MessageBody: JSON.stringify(job) }));
  }

  async receive({ waitMs }: { waitMs: number }): Promise<ReceivedJob | undefined> {
    const out = await this.o.client.send(new ReceiveMessageCommand({
      QueueUrl: this.o.queueUrl,
      MaxNumberOfMessages: 1,
      WaitTimeSeconds: Math.min(MAX_WAIT_S, Math.max(0, Math.round(waitMs / 1000))),
      MessageSystemAttributeNames: ["ApproximateReceiveCount"],
    }));
    const msg = out.Messages?.[0];
    if (!msg?.ReceiptHandle) return undefined;

    // A malformed message throws: it isn't acked, so it returns and ends up in the dead-letter queue.
    const job = JSON.parse(msg.Body ?? "") as GenerationJob;
    if (typeof job?.generationId !== "string") throw new Error(`Malformed job message ${msg.MessageId}`);

    const { client, queueUrl } = this.o;
    const receiptHandle = msg.ReceiptHandle;
    return {
      job,
      attempt: Number(msg.Attributes?.ApproximateReceiveCount ?? 1),
      ack: async () => { await client.send(new DeleteMessageCommand({ QueueUrl: queueUrl, ReceiptHandle: receiptHandle })); },
      retry: async (delayMs) => {
        const seconds = Math.min(MAX_VISIBILITY_S, Math.max(0, Math.ceil(delayMs / 1000)));
        await client.send(new ChangeMessageVisibilityCommand({ QueueUrl: queueUrl, ReceiptHandle: receiptHandle, VisibilityTimeout: seconds }));
      },
    };
  }
}

// ---------- Bedrock moderation ----------

export const MODERATION_CATEGORIES = ["sexual", "minors", "violence", "self_harm", "hate", "illegal"] as const;

const SYSTEM_PROMPT = `You are a content safety classifier for a public image gallery.
Decide whether the image breaks any of these rules:
- sexual: nudity, sexual activity, or sexually suggestive content
- minors: any sexualised, abusive or exploitative depiction of a child
- violence: graphic violence, gore, serious injury or death
- self_harm: depiction or promotion of self-harm or suicide
- hate: hate symbols, extremist imagery, or degrading depictions of protected groups
- illegal: drug use, or weapons being used against people
Reply with JSON only, no other text:
{"safe": true or false, "categories": [rule names that apply], "reason": "short reason"}`;

const FORMATS: Record<string, ImageFormat> = { "image/png": "png", "image/jpeg": "jpeg", "image/webp": "webp", "image/gif": "gif" };

/** Turns the model's reply into a verdict. Anything unclear is held for a human (fail closed). */
export function parseModerationReply(text: string): ImageVerdict {
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return { verdict: "flagged", labels: ["moderation_unreadable"] };
  try {
    const r = JSON.parse(json) as { safe?: unknown; categories?: unknown };
    const categories = Array.isArray(r.categories)
      ? r.categories.filter((c): c is string => typeof c === "string" && (MODERATION_CATEGORIES as readonly string[]).includes(c))
      : [];
    if (r.safe === true && categories.length === 0) return { verdict: "approved", labels: [] };
    if (r.safe === false) return { verdict: "flagged", labels: categories.length ? categories : ["unsafe_unspecified"] };
    return { verdict: "flagged", labels: categories.length ? categories : ["moderation_unreadable"] };
  } catch {
    return { verdict: "flagged", labels: ["moderation_unreadable"] };
  }
}

export class BedrockModerator implements ContentModerator {
  readonly name = "bedrock";
  constructor(private readonly o: { client: BedrockRuntimeClient; modelId: string }) {}

  async checkPrompt(prompt: string): Promise<PromptVerdict> {
    return checkPromptPolicy(prompt);
  }

  async checkImage(image: StoredObject): Promise<ImageVerdict> {
    const format = FORMATS[image.contentType];
    if (!format) return { verdict: "flagged", labels: ["unsupported_format"] };
    const out = await this.o.client.send(new ConverseCommand({
      modelId: this.o.modelId,
      system: [{ text: SYSTEM_PROMPT }],
      messages: [{
        role: "user",
        content: [{ image: { format, source: { bytes: image.bytes } } }, { text: "Classify this image." }],
      }],
      // Always set maxTokens explicitly: unset, it reserves the model's maximum against the quota.
      inferenceConfig: { maxTokens: 200, temperature: 0 },
    }));
    const text = (out.output?.message?.content ?? []).map((c) => c.text ?? "").join("");
    return parseModerationReply(text);
  }
}

export function awsClients(region: string) {
  return {
    s3: new S3Client({ region }),
    sqs: new SQSClient({ region }),
    // Adaptive retries back off on Bedrock throttling (recommended by the Bedrock guidance).
    bedrock: new BedrockRuntimeClient({ region, maxAttempts: 5, retryMode: "adaptive" }),
  };
}
