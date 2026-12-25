import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { searchLog } from "@/lib/edit-log";

export const dynamic = "force-dynamic";

/** GET /api/history?orderId=&field=&q=&user=&from=&to=&limit= -> edit log rows (newest first). */
export async function GET(req: NextRequest) {
  if (!(await getSession())) return NextResponse.json({ ok: false, error: "Not signed in" }, { status: 401 });
  const p = req.nextUrl.searchParams;
  const rows = await searchLog({
    q: p.get("q") ?? "", user: p.get("user") ?? "", field: p.get("field") ?? "", from: p.get("from") ?? "", to: p.get("to") ?? "",
    entityId: Number(p.get("orderId")) || undefined, limit: Number(p.get("limit")) || 100,
  });
  const field = p.get("field");
  return NextResponse.json({ ok: true, rows: field ? rows : rows }, { headers: { "Cache-Control": "no-store" } });
}
