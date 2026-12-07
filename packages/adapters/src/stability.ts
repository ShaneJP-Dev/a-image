/*
 * Image generation with Stability AI's Stable Image API.
 * POST {base}/v2beta/stable-image/generate/{model} with a multipart form; the reply is the image itself.
 */
import { ASPECT_SIZES, GenerationError, type AspectRatio, type GeneratedImage, type ImageGenerator } from "@a-image/core";
import { imageSize } from "./image-size.js";

export interface StabilityOptions {
  apiKey: string;
  /** core (fast, cheapest), ultra (highest quality) or sd3. */
  model?: "core" | "ultra" | "sd3";
  outputFormat?: "png" | "jpeg" | "webp";
  baseUrl?: string;
  timeoutMs?: number;
  /** Swappable for tests. */
  fetch?: typeof fetch;
}

export class StabilityGenerator implements ImageGenerator {
  readonly name: string;
  constructor(private readonly o: StabilityOptions) {
    this.name = `stability-${o.model ?? "core"}`;
  }

  async generate(req: { prompt: string; aspect: AspectRatio; seed?: number }): Promise<GeneratedImage> {
    const model = this.o.model ?? "core";
    const format = this.o.outputFormat ?? "png";
    const form = new FormData();
    form.set("prompt", req.prompt);
    form.set("aspect_ratio", req.aspect);
    form.set("output_format", format);
    if (req.seed !== undefined) form.set("seed", String(req.seed));

    const url = `${this.o.baseUrl ?? "https://api.stability.ai"}/v2beta/stable-image/generate/${model}`;
    let res: Response;
    try {
      res = await (this.o.fetch ?? fetch)(url, {
        method: "POST",
        headers: { authorization: `Bearer ${this.o.apiKey}`, accept: "image/*" },
        body: form,
        signal: AbortSignal.timeout(this.o.timeoutMs ?? 60_000),
      });
    } catch (e) {
      throw new GenerationError("transient", `Couldn't reach Stability AI: ${(e as Error).message}`);
    }

    if (res.ok) {
      if (res.headers.get("finish-reason") === "CONTENT_FILTERED") {
        await res.body?.cancel();
        throw new GenerationError("rejected", "The image provider's safety filter blocked this image.");
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const contentType = res.headers.get("content-type")?.split(";")[0]?.trim() || `image/${format}`;
      const size = imageSize(bytes) ?? ASPECT_SIZES[req.aspect];
      return { bytes, contentType, width: size.width, height: size.height, model: this.name };
    }

    const text = await res.text().catch(() => "");
    const detail = describeError(text);
    if (res.status === 403 && /moderation/i.test(text)) {
      throw new GenerationError("rejected", "The image provider's safety filter refused this prompt.");
    }
    if (res.status === 429 || res.status >= 500) {
      throw new GenerationError("transient", `Stability AI is busy or unavailable (${res.status})${detail}`);
    }
    if (res.status === 401 || res.status === 402 || res.status === 403) {
      throw new GenerationError("fatal", `Stability AI refused our credentials or account (${res.status}): check the API key and credit balance${detail}`);
    }
    throw new GenerationError("fatal", `Stability AI rejected the request (${res.status})${detail}`);
  }
}

/** Pulls a readable message out of Stability's JSON error body, without echoing anything huge. */
function describeError(text: string): string {
  try {
    const j = JSON.parse(text) as { name?: string; errors?: string[]; message?: string };
    const msg = [j.name, ...(j.errors ?? []), j.message].filter(Boolean).join(": ");
    return msg ? `: ${msg.slice(0, 300)}` : "";
  } catch {
    return text ? `: ${text.slice(0, 200)}` : "";
  }
}
