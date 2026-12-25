import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getSession } from "@/lib/auth";
import { getLogRow, NUMERIC_FIELDS, ORDER_FIELDS, tracked } from "@/lib/edit-log";
import { saveOrderCosts } from "@/lib/order-costs";
import { saveCustomCellsFromRows } from "@/lib/order-custom";
import { ALL_STATUSES } from "@/lib/util";

export const dynamic = "force-dynamic";

/** POST { id } -> puts the cell back to the value it had BEFORE that logged edit (and logs the restore itself). */
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ ok: false, error: "Not signed in" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { id?: number };
  const log = await getLogRow(Number(b.id));
  if (!log || log.entityId <= 0) return NextResponse.json({ ok: false, error: "History entry not found." }, { status: 404 });
  const { entityId: orderId, field } = log;
  const value = log.oldValue;

  try {
    await tracked(s.name, "restore", [orderId], async () => {
      if (field === "courierCost" || field === "courierFee" || field === "codCharge") {
        const n = Number(value) || 0;
        await saveOrderCosts([{ id: orderId, ...(field === "courierCost" ? { courier: n } : field === "courierFee" ? { deliveryFee: n } : { codCharge: n }) }]);
      } else if (/^custom_[A-Za-z0-9_]{1,50}$/.test(field)) {
        await saveCustomCellsFromRows([{ id: orderId, row: { [field]: value } }]);
      } else if (field in ORDER_FIELDS) {
        if (field === "status" && value !== "" && !ALL_STATUSES.includes(value)) throw new Error("That status no longer exists.");
        const v = NUMERIC_FIELDS.has(field) ? Number(value) || 0 : value;
        await db.update(schema.orders).set({ [field]: v } as never).where(eq(schema.orders.id, orderId));
      } else {
        throw new Error("This kind of entry cannot be restored.");
      }
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Restore failed" }, { status: 400 });
  }
  revalidatePath("/sheet-edit"); revalidatePath("/sales"); revalidatePath(`/sales/${orderId}`);
  return NextResponse.json({ ok: true });
}
