import assert from "node:assert/strict";
import { test } from "node:test";
import { GenerationError } from "@a-image/core";
import { imageSize } from "./image-size.js";
import { StabilityGenerator } from "./stability.js";

/** A minimal PNG header for a w x h image (enough for imageSize). */
function fakePng(w: number, h: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dv = new DataView(b.buffer);
  dv.setUint32(16, w);
  dv.setUint32(20, h);
  return b;
}

function stub(res: () => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init! });
    return res();
  }) as typeof fetch;
  return { f, calls };
}

const kindOf = (kind: string) => (e: unknown) => e instanceof GenerationError && e.kind === kind;

test("sends the prompt as a multipart form and returns the image with its real size", async () => {
  const { f, calls } = stub(() => new Response(fakePng(1344, 768), { headers: { "content-type": "image/png", "finish-reason": "SUCCESS" } }));
  const gen = new StabilityGenerator({ apiKey: "sk-test", fetch: f });
  const img = await gen.generate({ prompt: "a lighthouse at dawn", aspect: "16:9", seed: 7 });

  assert.equal(calls[0]!.url, "https://api.stability.ai/v2beta/stable-image/generate/core");
  assert.equal((calls[0]!.init.headers as Record<string, string>).authorization, "Bearer sk-test");
  const form = calls[0]!.init.body as FormData;
  assert.equal(form.get("prompt"), "a lighthouse at dawn");
  assert.equal(form.get("aspect_ratio"), "16:9");
  assert.equal(form.get("output_format"), "png");
  assert.equal(form.get("seed"), "7");
  assert.deepEqual([img.width, img.height, img.contentType, img.model], [1344, 768, "image/png", "stability-core"]);
});

test("the provider's content filter means rejected, never retried", async () => {
  const filtered = stub(() => new Response(fakePng(1, 1), { headers: { "content-type": "image/png", "finish-reason": "CONTENT_FILTERED" } }));
  await assert.rejects(new StabilityGenerator({ apiKey: "k", fetch: filtered.f }).generate({ prompt: "x", aspect: "1:1" }), kindOf("rejected"));

  const moderated = stub(() => new Response(JSON.stringify({ name: "content_moderation", errors: ["flagged"] }), { status: 403 }));
  await assert.rejects(new StabilityGenerator({ apiKey: "k", fetch: moderated.f }).generate({ prompt: "x", aspect: "1:1" }), kindOf("rejected"));
});

test("rate limits, outages and network errors are temporary; bad keys and bad requests are fatal", async () => {
  const gen = (r: () => Response) => new StabilityGenerator({ apiKey: "k", fetch: stub(r).f });
  await assert.rejects(gen(() => new Response("{}", { status: 429 })).generate({ prompt: "x", aspect: "1:1" }), kindOf("transient"));
  await assert.rejects(gen(() => new Response("{}", { status: 503 })).generate({ prompt: "x", aspect: "1:1" }), kindOf("transient"));
  await assert.rejects(gen(() => new Response('{"name":"unauthorized"}', { status: 401 })).generate({ prompt: "x", aspect: "1:1" }),
    (e: unknown) => e instanceof GenerationError && e.kind === "fatal" && /API key/.test(e.message));
  await assert.rejects(gen(() => new Response('{"errors":["aspect_ratio: invalid"]}', { status: 400 })).generate({ prompt: "x", aspect: "1:1" }),
    (e: unknown) => e instanceof GenerationError && e.kind === "fatal" && /aspect_ratio/.test(e.message));

  const offline = new StabilityGenerator({ apiKey: "k", fetch: (async () => { throw new TypeError("fetch failed"); }) as typeof fetch });
  await assert.rejects(offline.generate({ prompt: "x", aspect: "1:1" }), kindOf("transient"));
});

test("reads image sizes from PNG, JPEG and WebP headers", () => {
  assert.deepEqual(imageSize(fakePng(1024, 1024)), { width: 1024, height: 1024 });
  // JPEG: SOI, an APP0 segment, then SOF0 with height 768 and width 1344
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x03, 0x00, 0x05, 0x40, 0x03, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(imageSize(jpeg), { width: 1344, height: 768 });
  // WebP VP8X: canvas 1280 x 720 stored minus one in 24-bit little-endian fields
  const webp = new Uint8Array(30);
  webp.set([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBPVP8X")]);
  webp.set([0xff, 0x04, 0x00, 0xcf, 0x02, 0x00], 24);
  assert.deepEqual(imageSize(webp), { width: 1280, height: 720 });
  assert.equal(imageSize(new TextEncoder().encode("<svg/>")), undefined);
});
