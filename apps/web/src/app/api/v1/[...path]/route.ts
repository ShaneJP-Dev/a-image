/*
 * Forwards browser calls to the API, adding the token from the session cookie.
 * Pages call /api/v1/... on their own origin, so there's no token in JavaScript and no CORS.
 */
import { NextResponse, type NextRequest } from "next/server";
import { API_URL, isSameOrigin, SESSION_COOKIE } from "@/lib/server";

const BLOCKED = [/^dev\//, /^billing\/webhook$/]; // sign-in goes through /api/session; webhooks come from the payment provider
const PASS_BACK = ["content-type", "content-disposition", "cache-control", "location"];

type Ctx = { params: Promise<{ path: string[] }> };

async function forward(req: NextRequest, { params }: Ctx) {
  const { path } = await params;
  if (path.some((p) => p === "." || p === ".." || p.includes("/") || p.includes("\\"))) return notFound();
  const joined = path.join("/");
  if (BLOCKED.some((re) => re.test(joined))) return notFound();
  const mutating = req.method !== "GET" && req.method !== "HEAD";
  if (mutating && !isSameOrigin(req)) {
    return NextResponse.json({ error: { code: "forbidden", message: "That request didn't come from A-Image." } }, { status: 403 });
  }

  // ?download=1 on an image file: fetch it here and hand it back as a download with a sensible name.
  const search = new URLSearchParams(req.nextUrl.search);
  const download = /^images\/[0-9a-f-]{36}\/file$/.test(joined) && search.get("download") === "1";
  search.delete("download");
  const qs = search.toString();

  const headers = new Headers({ accept: "application/json" });
  const type = req.headers.get("content-type"); if (type) headers.set("content-type", type);
  const token = req.cookies.get(SESSION_COOKIE)?.value; if (token) headers.set("authorization", `Bearer ${token}`);

  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/${path.map(encodeURIComponent).join("/")}${qs ? `?${qs}` : ""}`, {
      method: req.method, headers, body: mutating ? await req.arrayBuffer() : undefined,
      redirect: download ? "follow" : "manual", cache: "no-store",
    });
  } catch {
    return NextResponse.json({ error: { code: "unavailable", message: "We couldn't reach A-Image. Please try again in a moment." } }, { status: 503 });
  }

  const out = new Headers();
  for (const h of PASS_BACK) { const v = res.headers.get(h); if (v) out.set(h, v); }
  if (download && res.ok) {
    const ext = (res.headers.get("content-type") ?? "").split("/")[1]?.replace("jpeg", "jpg").replace("svg+xml", "svg") || "png";
    out.set("content-disposition", `attachment; filename="a-image-${path[1]}.${ext}"`);
  }
  const reply = new NextResponse(res.status === 204 ? null : res.body, { status: res.status, headers: out });
  // The token was rejected (expired, or signed by a restarted dev API): forget it.
  if (res.status === 401 && token) reply.cookies.delete(SESSION_COOKIE);
  return reply;
}

function notFound() {
  return NextResponse.json({ error: { code: "not_found", message: "Not found." } }, { status: 404 });
}

export { forward as GET, forward as POST, forward as PATCH, forward as DELETE };
