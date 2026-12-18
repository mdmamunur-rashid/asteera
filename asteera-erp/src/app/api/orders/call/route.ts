import { NextResponse, type NextRequest } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getSession } from "@/lib/auth";

const CALL_STATUSES = ["Not Called", "Tried 1x", "Tried 2x", "Tried 3x+", "Talked", "No Response"];

export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  let body: { id?: number; callStatus?: string; increment?: boolean };
  try {
    body = (await req.json()) as { id?: number; callStatus?: string; increment?: boolean };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const id = Number(body.id);
  if (!id) return NextResponse.json({ ok: false, error: "Invalid order ID" }, { status: 400 });

  const nextStatus = CALL_STATUSES.includes(String(body.callStatus ?? ""))
    ? String(body.callStatus)
    : undefined;

  if (body.increment) {
    await db
      .update(schema.orders)
      .set({
        callCount: sql`${schema.orders.callCount} + 1`,
        ...(nextStatus ? { callStatus: nextStatus } : {}),
      })
      .where(eq(schema.orders.id, id));
  } else if (nextStatus) {
    await db
      .update(schema.orders)
      .set({ callStatus: nextStatus })
      .where(eq(schema.orders.id, id));
  }

  const [updated] = await db
    .select({ callCount: schema.orders.callCount, callStatus: schema.orders.callStatus })
    .from(schema.orders)
    .where(eq(schema.orders.id, id))
    .limit(1);

  return NextResponse.json({ ok: true, callCount: updated?.callCount ?? 0, callStatus: updated?.callStatus ?? "Not Called" });
}
