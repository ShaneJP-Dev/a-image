/* What the API sends back. Moderation details are only shown to the owner and admins. */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Generation, Image, User } from "@a-image/core";
import type { Config } from "./config.js";

const SIGNED_URL_TTL_S = 60 * 60;

function signature(secret: string, imageId: string, exp: number): string {
  return createHmac("sha256", secret).update(`${imageId}.${exp}`).digest("base64url");
}

/** Public gallery images get a plain, cacheable URL; anything else gets a link that expires in an hour. */
export function fileUrl(cfg: Config, imageId: string, listed: boolean, now: Date): string {
  const base = `${cfg.PUBLIC_API_URL}/v1/images/${imageId}/file`;
  if (listed) return base;
  const exp = Math.floor(now.getTime() / 1000) + SIGNED_URL_TTL_S;
  return `${base}?exp=${exp}&sig=${signature(cfg.FILE_URL_SECRET, imageId, exp)}`;
}

export function verifyFileSignature(cfg: Config, imageId: string, exp: string | undefined, sig: string | undefined, now: Date): boolean {
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) * 1000 < now.getTime()) return false;
  const expected = Buffer.from(signature(cfg.FILE_URL_SECRET, imageId, Number(exp)));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export interface ImageView {
  id: string;
  url: string;
  width: number;
  height: number;
  visibility: Image["visibility"];
  createdAt: string;
  publishedAt: string | null;
  prompt?: string;
  owner?: { id: string; displayName: string };
  moderation?: { status: Image["moderation"]; labels: string[] };
}

export function imageView(
  cfg: Config, now: Date, viewer: Pick<User, "id" | "role"> | null, image: Image,
  extra: { listed: boolean; prompt?: string; owner?: { id: string; displayName: string } },
): ImageView {
  const privileged = viewer && (viewer.id === image.userId || viewer.role === "admin");
  return {
    id: image.id,
    url: fileUrl(cfg, image.id, extra.listed, now),
    width: image.width,
    height: image.height,
    visibility: image.visibility,
    createdAt: image.createdAt.toISOString(),
    publishedAt: image.publishedAt?.toISOString() ?? null,
    ...(extra.prompt !== undefined ? { prompt: extra.prompt } : {}),
    ...(extra.owner ? { owner: extra.owner } : {}),
    ...(privileged ? { moderation: { status: image.moderation, labels: image.moderationLabels } } : {}),
  };
}

export function generationView(g: Generation, image?: ImageView) {
  return {
    id: g.id,
    prompt: g.prompt,
    aspect: g.aspect,
    visibility: g.visibility,
    status: g.status,
    error: g.status === "failed" ? "Something went wrong making this image. It didn't count towards your daily limit." : null,
    createdAt: g.createdAt.toISOString(),
    finishedAt: g.finishedAt?.toISOString() ?? null,
    ...(image ? { image } : {}),
  };
}

export const userView = (u: User) => ({ id: u.id, email: u.email, displayName: u.displayName, plan: u.plan, role: u.role });
