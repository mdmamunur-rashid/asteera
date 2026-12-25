import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { touchPresence } from "@/lib/presence";

export const dynamic = "force-dynamic";

/** Heartbeat from every signed-in browser tab. */
export async function POST() {
  const s = await getSession();
  if (!s) return NextResponse.json({ ok: false }, { status: 401 });
  touchPresence(s.uid, s.name, s.role);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
