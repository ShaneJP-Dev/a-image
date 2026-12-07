/*
 * Local stand-ins for the cloud services, so A-Image runs and tests with nothing installed.
 * Production swaps each one for its AWS/Stripe counterpart behind the same interface.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import {
  ASPECT_SIZES, checkPromptPolicy,
  type AspectRatio, type BillingEvent, type ContentModerator, type GeneratedImage, type ImageGenerator,
  type ImageVerdict, type ObjectStorage, type Payments, type Plan, type PromptVerdict, type StoredObject,
} from "@a-image/core";

const escapeXml = (s: string) =>
  s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]!));

function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if ((line + " " + word).trim().length > width) { if (line) lines.push(line); line = word; }
    else line = (line + " " + word).trim();
  }
  if (line) lines.push(line);
  return lines.slice(0, 6);
}

/** Draws a colourful placeholder (SVG) from the prompt, instead of calling Bedrock. */
export class PlaceholderGenerator implements ImageGenerator {
  readonly name = "local-placeholder";
  constructor(private readonly opts: { delayMs?: number } = {}) {}

  async generate(req: { prompt: string; aspect: AspectRatio; seed?: number }): Promise<GeneratedImage> {
    if (this.opts.delayMs) await new Promise((r) => setTimeout(r, this.opts.delayMs));
    const { width, height } = ASPECT_SIZES[req.aspect];
    const h = createHash("sha256").update(`${req.prompt}|${req.seed ?? 0}`).digest();
    const hue1 = h[0]! * 360 / 256, hue2 = (hue1 + 60 + h[1]! / 2) % 360;
    const lines = wrap(req.prompt, Math.round(width / 34));
    const fontSize = Math.round(width / 22);
    const startY = height / 2 - ((lines.length - 1) * fontSize * 1.3) / 2;
    const text = lines.map((l, i) =>
      `<text x="50%" y="${(startY + i * fontSize * 1.3).toFixed(0)}" text-anchor="middle">${escapeXml(l)}</text>`).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
      `<stop offset="0" stop-color="hsl(${hue1.toFixed(0)} 75% 55%)"/><stop offset="1" stop-color="hsl(${hue2.toFixed(0)} 75% 40%)"/>` +
      `</linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>` +
      `<g font-family="system-ui, sans-serif" font-size="${fontSize}" font-weight="700" fill="#fff">${text}</g>` +
      `<text x="50%" y="${height - fontSize}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="${Math.round(fontSize / 2.2)}" fill="#ffffffaa">A-Image local placeholder</text></svg>`;
    return { bytes: new TextEncoder().encode(svg), contentType: "image/svg+xml", width, height, model: this.name };
  }
}

const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml" };

/** Stores files in a folder, instead of S3. */
export class DiskStorage implements ObjectStorage {
  private readonly root: string;
  constructor(root: string) { this.root = resolve(root); }

  private pathFor(key: string): string {
    if (!/^[a-z0-9][a-z0-9/._-]*$/i.test(key) || key.includes("..")) throw new Error(`Invalid storage key: ${key}`);
    const p = resolve(this.root, key);
    if (!p.startsWith(this.root + sep)) throw new Error(`Invalid storage key: ${key}`);
    return p;
  }

  async put(key: string, bytes: Uint8Array, _contentType?: string): Promise<void> {
    const p = this.pathFor(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, bytes);
  }

  async get(key: string): Promise<StoredObject | undefined> {
    try {
      const bytes = await readFile(this.pathFor(key));
      const ext = key.slice(key.lastIndexOf(".")).toLowerCase();
      return { bytes, contentType: TYPES[ext] ?? "application/octet-stream" };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw e;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }

  async signedUrl(): Promise<string | undefined> {
    return undefined; // served through the API instead
  }
}

/**
 * Prompt check with the core policy; image check is a no-op locally (production uses Rekognition).
 * To try the review queue locally, put FLAG-ME in a prompt: the placeholder draws the prompt
 * into the image, and this moderator flags images containing that text.
 */
export class LocalModerator implements ContentModerator {
  readonly name = "local";
  async checkPrompt(prompt: string): Promise<PromptVerdict> { return checkPromptPolicy(prompt); }
  async checkImage(image: StoredObject): Promise<ImageVerdict> {
    const flagged = image.contentType === "image/svg+xml" && /FLAG-ME/i.test(new TextDecoder().decode(image.bytes));
    return flagged ? { verdict: "flagged", labels: ["local_test_flag"] } : { verdict: "approved", labels: [] };
  }
}

/** Pretend checkout: no money moves. The webhook body is plain JSON signed with a shared secret. */
export class FakePayments implements Payments {
  readonly name = "fake";
  constructor(private readonly opts: { secret: string }) {}

  async createCheckout(user: { id: string }, urls: { success: string; cancel: string }): Promise<{ url: string }> {
    const u = new URL(urls.success);
    u.searchParams.set("fake_checkout", user.id);
    return { url: u.toString() };
  }

  async parseWebhook(rawBody: Buffer, signature: string | undefined): Promise<BillingEvent | undefined> {
    const a = Buffer.from(signature ?? ""), b = Buffer.from(this.opts.secret);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Error("Invalid webhook signature");
    const body = JSON.parse(rawBody.toString("utf8")) as { userId?: string; plan?: Plan; customerId?: string };
    if (!body.userId || (body.plan !== "free" && body.plan !== "pro")) return undefined;
    return { type: "plan_changed", userId: body.userId, plan: body.plan, customerId: body.customerId };
  }
}
