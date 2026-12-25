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
  const dropdowns: Record<string, string[]> = {};
  if (b.dropdowns && typeof b.dropdowns === "object") {
    for (const [k, v] of Object.entries(b.dropdowns as Record<string, unknown>).slice(0, 200)) {
      if (!keyOk(k) || !Array.isArray(v)) continue;
      const list = [...new Set(v.map((x) => String(x).trim().slice(0, 80)).filter(Boolean))].slice(0, 100);
      if (list.length) dropdowns[k] = list;
    }
  }
  await setSetting(SHEET_LAYOUT_KEY, JSON.stringify({ order, hidden, custom, dropdowns }));
  return NextResponse.json({ ok: true });
}
