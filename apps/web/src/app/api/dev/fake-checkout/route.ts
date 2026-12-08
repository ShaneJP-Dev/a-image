/*
 * Development only: completes the API's pretend checkout by sending the webhook a real payment
 * provider would send. It's switched off in production, where Stripe sends the webhook itself.
 */
import { NextResponse, type NextRequest } from "next/server";
import { API_URL, isSameOrigin, SESSION_COOKIE } from "@/lib/server";
import type { Me } from "@/lib/types";

export async function POST(req: NextRequest) {
  const secret = process.env.NODE_ENV === "production" ? undefined : (process.env.DEV_WEBHOOK_SECRET ?? "dev-webhook-secret");
  if (!secret) return NextResponse.json({ error: { code: "not_found", message: "Not found." } }, { status: 404 });
  if (!isSameOrigin(req)) return NextResponse.json({ error: { code: "forbidden", message: "Forbidden." } }, { status: 403 });
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const { userId } = (await req.json().catch(() => ({}))) as { userId?: string };
  const me = token ? await fetch(`${API_URL}/v1/me`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" }) : null;
  if (!me?.ok) return NextResponse.json({ error: { code: "unauthenticated", message: "Sign in first." } }, { status: 401 });
  const { user } = (await me.json()) as Me;
  if (user.id !== userId) return NextResponse.json({ error: { code: "forbidden", message: "That checkout isn't yours." } }, { status: 403 });
  const hook = await fetch(`${API_URL}/v1/billing/webhook`, {
    method: "POST", headers: { "content-type": "application/json", "x-webhook-signature": secret },
    body: JSON.stringify({ userId: user.id, plan: "pro" }), cache: "no-store",
  });
  return new NextResponse(null, { status: hook.ok ? 204 : 502 });
}
