/*
 * Runs before pages render. Signed-out visitors to a private page get a real redirect to sign in,
 * instead of a streamed page that redirects itself. (The pages still check the session properly:
 * this only looks at whether the cookie is there.)
 */
import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "aimg_session";

export function proxy(req: NextRequest) {
  if (req.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/sign-in";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/create", "/my-images", "/account", "/billing", "/billing/:path*", "/review"],
};
