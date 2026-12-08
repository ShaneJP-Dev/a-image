/*
 * Signing in and out. The API token lives in an httpOnly cookie, never in page scripts.
 * Today sign-in uses the API's development login; Cognito replaces just this file later.
 */
import { NextResponse, type NextRequest } from "next/server";
import { API_URL, isSameOrigin, secondsUntilExpiry, SESSION_COOKIE } from "@/lib/server";

const fail = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status });

export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return fail(403, "forbidden", "Sign in from the A-Image site.");
  const body = (await req.json().catch(() => null)) as { email?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return fail(400, "validation", "Enter an email address like name@example.com.");
  }
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/dev/login`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }), cache: "no-store",
    });
  } catch {
    return fail(503, "unavailable", "We couldn't reach A-Image. Please try again in a moment.");
  }
  if (res.status === 404) return fail(501, "unavailable", "Email sign-in isn't switched on here yet.");
  if (!res.ok) return fail(res.status, "error", "We couldn't sign you in. Please try again.");
  const { token } = (await res.json()) as { token: string };
  const out = new NextResponse(null, { status: 204 });
  out.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: secondsUntilExpiry(token),
  });
  return out;
}

export async function DELETE(req: NextRequest) {
  if (!isSameOrigin(req)) return fail(403, "forbidden", "Sign out from the A-Image site.");
  const out = new NextResponse(null, { status: 204 });
  out.cookies.delete(SESSION_COOKIE);
  return out;
}
