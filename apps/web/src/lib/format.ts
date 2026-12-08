/* Plain-words helpers shared by pages: shapes, dates, quota and image status. */
import type { Aspect, ImageView, Quota } from "./types";

export const SHAPES = [
  { aspect: "1:1", name: "Square", slug: "square", w: 1, h: 1 },
  { aspect: "16:9", name: "Wide", slug: "wide", w: 16, h: 9 },
  { aspect: "9:16", name: "Tall", slug: "tall", w: 9, h: 16 },
] as const satisfies readonly { aspect: Aspect; name: string; slug: string; w: number; h: number }[];
export type Shape = (typeof SHAPES)[number];

export const shapeByAspect = (a: Aspect): Shape => SHAPES.find((s) => s.aspect === a) ?? SHAPES[0];
export const shapeBySlug = (slug: string | undefined): Shape | undefined => SHAPES.find((s) => s.slug === slug);
export function shapeOf(width: number, height: number): Shape {
  const r = width / height;
  return r > 1.2 ? SHAPES[1] : r < 0.83 ? SHAPES[2] : SHAPES[0];
}

export const imagesLeft = (q: Quota): number => Math.max(0, q.limit - q.used);
export const leftLabel = (q: Quota, short = false): string => {
  const left = imagesLeft(q);
  return left === 0 ? (short ? "None left" : "None left today") : short ? `${left} left` : `${left} left today`;
};

/** "02:00" in the viewer's own time zone. Call from the browser only. */
export const localTime = (iso: string): string => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function madeOn(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export type BadgeStatus = "Public" | "Private" | "In review" | "Pro";
/** What an owner sees on their own image. */
export function badgeFor(image: ImageView): BadgeStatus {
  if (image.moderation && image.moderation.status !== "approved") return "In review";
  return image.visibility === "private" ? "Private" : "Public";
}

/** Same-site download link: goes through our proxy, which adds the session and a file name. */
export function downloadHref(image: ImageView): string {
  const params = new URLSearchParams();
  try {
    const signed = new URL(image.url);
    for (const k of ["exp", "sig"]) { const v = signed.searchParams.get(k); if (v) params.set(k, v); }
  } catch { /* a relative or odd URL: the session alone is enough for the owner */ }
  params.set("download", "1");
  return `/api/v1/images/${image.id}/file?${params.toString()}`;
}

/** "Today, 09:41", "Yesterday", "6 Dec" or "6 Dec 2025", in the viewer's time zone. Call from the browser only. */
export function relativeDay(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return `Today, ${localTime(iso)}`;
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() && { year: "numeric" }) });
}
