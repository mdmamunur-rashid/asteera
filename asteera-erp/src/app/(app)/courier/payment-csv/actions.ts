"use server";
import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { ORDER_STATUSES, str, today } from "@/lib/util";

export type SettlementInputRow = {
  orderId: number;
  courierPaid: number;
  fee: number;
  nextStatus: string;
  hasPayment: boolean;
  trackingNo: string;
};

export async function applyCourierSettlement(f: FormData) {
  const s = await requireSession();
  const courier = str(f, "courier") || "Pathao";
  const accountId = Number(f.get("accountId")) || 0;
  const recordFeeExpense = str(f, "recordFeeExpense") === "1";
  const raw = str(f, "rowsJson");
  let items: SettlementInputRow[] = [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) items = parsed;
  } catch {
    redirect("/courier/payment-csv?error=Invalid+CSV+payload");
  }

  const valid = items.filter((r) => Number(r.orderId) > 0);
  if (valid.length === 0) redirect("/courier/payment-csv?error=No+matched+orders+to+update");

  const now = today();
  const paidRows = valid.filter((r) => r.hasPayment && Number(r.courierPaid) >= 0);
  const totalNet = paidRows.reduce((sum, r) => sum + Number(r.courierPaid || 0), 0);
  const totalFees = valid.reduce((sum, r) => sum + Math.max(0, Number(r.fee || 0)), 0);

  await db.transaction(async (tx) => {
    for (const r of valid) {
      const validStatus = ORDER_STATUSES.includes(r.nextStatus) ? r.nextStatus : undefined;
      await tx.update(schema.orders).set({
        courier,
        ...(r.trackingNo ? { trackingNo: r.trackingNo } : {}),
        ...(validStatus ? { status: validStatus } : {}),
        ...(r.hasPayment ? { courierPaid: Number(r.courierPaid) || 0, paid: Number(r.courierPaid) || 0 } : {}),
      }).where(eq(schema.orders.id, Number(r.orderId)));
    }

    if (accountId > 0 && totalNet > 0) {
      await tx.update(schema.cashAccounts).set({
        balance: sql`${schema.cashAccounts.balance} + ${totalNet}`,
      }).where(eq(schema.cashAccounts.id, accountId));
      await tx.insert(schema.cashTransactions).values({
        date: now,
        type: "Courier Settlement",
        accountId,
        amount: totalNet,
        reference: `${courier} CSV (${paidRows.length} paid / ${valid.length} total)`,
        note: "Courier CSV payout deposited",
        createdBy: s.name,
      });
    }

    if (recordFeeExpense && totalFees > 0) {
      await tx.insert(schema.expenses).values({
        date: now,
        category: "Courier Fee",
        purpose: `${courier} CSV delivery/COD charges (${valid.length} orders)`,
        amount: totalFees,
        paymentStatus: "Paid",
        paidBy: courier,
        notes: "Auto-recorded from Courier CSV",
      });
    }
  });

  revalidatePath("/courier/payment-csv");
  revalidatePath("/sales");
  revalidatePath("/wholesale");
  revalidatePath("/sheet-edit");
  revalidatePath("/cash-flow");
  revalidatePath("/expenses");
  const msg = totalNet > 0
    ? `Updated ${valid.length} order(s) (settlement: ৳ ${totalNet.toFixed(2)})`
    : `Updated delivery status for ${valid.length} order(s)`;
  redirect(`/courier/payment-csv?ok=${encodeURIComponent(msg)}`);
}
