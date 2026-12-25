import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { cleanFmt, setCellMeta } from "@/lib/order-cell-meta";

export const dynamic = "force-dynamic";

/** POST { cells: [{ id, key, fmt?, note? }] } — formatting and notes of order sheet cells. */
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ ok: false }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { cells?: { id?: unknown; key?: unknown; fmt?: unknown; note?: unknown }[] };
  const cells = Array.isArray(b.cells) ? b.cells.slice(0, 2000) : [];
  const out: { id: number; key: string; meta: unknown }[] = [];
  for (const c of cells) {
    const id = Number(c.id), key = String(c.key ?? "");
    if (!(id > 0) || !/^[A-Za-z0-9_]{1,60}$/.test(key)) continue;
    const meta = await setCellMeta(id, key, {
      ...(c.fmt !== undefined ? { fmt: cleanFmt(c.fmt) } : {}),
      ...(c.note !== undefined ? { note: String(c.note) } : {}),
    }, s.name);
    out.push({ id, key, meta });
  }
  return NextResponse.json({ ok: true, cells: out });
}
