/* Server-side helpers: the session cookie and calls to the API with the signed-in user's token. */
import { cookies } from "next/headers";
import { cache } from "react";
import type { Me } from "./types";

/** httpOnly cookie holding the API token, so page scripts can never read it. */
export const SESSION_COOKIE = "aimg_session";
/** Where this server reaches the API. */
export const API_URL = (process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "");

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number };

export async function serverApi<T>(path: string): Promise<ApiResult<T>> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  try {
    const res = await fetch(`${API_URL}${path}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
      cache: "no-store",
    });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, status: 503 };
  }
}

/** The signed-in user, or null. Cached so the layout and the page share one request. */
export const getMe = cache(async (): Promise<Me | null> => {
  if (!(await cookies()).get(SESSION_COOKIE)) return null;
  const res = await serverApi<Me>("/v1/me");
  return res.ok ? res.data : null;
});

/** Only same-site relative paths, so a sign-in link can't bounce people to another site. */
export function safeNext(next: string | string[] | undefined, fallback = "/create"): string {
  const n = Array.isArray(next) ? next[0] : next;
  return n && n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") ? n : fallback;
}

/** Seconds until a JWT expires (it's only decoded to size the cookie; the API verifies it). */
export function secondsUntilExpiry(token: string, fallback = 7 * 24 * 3600): number {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: number };
    if (typeof payload.exp === "number") return Math.max(0, payload.exp - Math.floor(Date.now() / 1000));
  } catch { /* fall through */ }
  return fallback;
}

/** Requests that change something must come from our own pages. */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") === "same-origin";
  // A cross-site page can't set X-Forwarded-Host without a CORS preflight, which we never allow.
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
