import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { closedToModerator } from "@/lib/moderator-access";

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/login") || pathname.startsWith("/api/webhooks/") || pathname.startsWith("/api/orders/website")) return NextResponse.next();

  const token = req.cookies.get("asteera_session")?.value;
  if (token) {
    try {
      const { payload } = await jwtVerify(token, new TextEncoder().encode(process.env.AUTH_SECRET ?? "dev-only-secret-change-me"));
      if (String(payload.role ?? "").toLowerCase() !== "moderator" || !closedToModerator(pathname)) return NextResponse.next();
      if (pathname.startsWith("/api/")) return NextResponse.json({ ok: false, error: "Not allowed" }, { status: 403 });
      const url = req.nextUrl.clone();
      url.pathname = "/moderator-orders";
      // keep only the message of the action that led here
      for (const k of [...url.searchParams.keys()]) if (k !== "ok" && k !== "error") url.searchParams.delete(k);
      const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
      const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "http";
      return NextResponse.redirect(host ? new URL(url.pathname + url.search, `${proto}://${host}`) : url);
    } catch {
      /* fall through to redirect */
    }
  }
  const fwdHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const fwdProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "http";
  const baseUrl = fwdHost ? `${fwdProto}://${fwdHost}` : req.url;
  return NextResponse.redirect(new URL("/login", baseUrl));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest\\.webmanifest|sw\\.js|icon-192\\.png|icon-512\\.png|apple-touch-icon\\.png|products/).*)"],
};
