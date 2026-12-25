import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { markSeen, unreadFor } from "@/lib/issue-pings";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

/** GET -> unread "knocks" for the signed-in user. POST {ids?} -> mark them (or all) as seen. */
export async function GET() {
  const s = await getSession();
  if (!s) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await unreadFor(s.name)) }, { headers: NO_STORE });
}

export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ ok: false }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { ids?: unknown };
  const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : undefined;
  await markSeen(s.name, ids);
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
