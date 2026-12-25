import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { setSetting } from "@/lib/settings";
import { SHEET_LAYOUT_KEY } from "@/lib/order-custom";

export const dynamic = "force-dynamic";

const keyOk = (k: unknown): k is string => typeof k === "string" && /^[A-Za-z0-9_]{1,60}$/.test(k);

/** POST { order: string[], hidden: string[], custom: {key,label}[] } — shared by everyone using the Order Sheet. */
export async function POST(req: NextRequest) {
  if (!(await getSession())) return NextResponse.json({ ok: false }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const order = Array.isArray(b.order) ? b.order.filter(keyOk).slice(0, 200) : [];
  const hidden = Array.isArray(b.hidden) ? b.hidden.filter(keyOk).slice(0, 200) : [];
  const custom = (Array.isArray(b.custom) ? b.custom : [])
    .map((c) => ({ key: String((c as { key?: unknown }).key ?? ""), label: String((c as { label?: unknown }).label ?? "").trim().slice(0, 60) }))
    .filter((c) => /^custom_[A-Za-z0-9_]{1,50}$/.test(c.key) && c.label)
    .slice(0, 50);
  await setSetting(SHEET_LAYOUT_KEY, JSON.stringify({ order, hidden, custom }));
  return NextResponse.json({ ok: true });
}
