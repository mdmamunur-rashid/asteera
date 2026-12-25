"use server";
import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { ORDER_STATUSES, str, today } from "@/lib/util";
import { saveOrderCosts, saveReturnCourierCost } from "@/lib/order-costs";

export type SettlementInputRow = {
  orderId: number;
  courierPaid: number;
  collected: number;
  fee: number;
  deliveryFee?: number;
  codFee?: number;
  nextStatus: string;
  hasPayment: boolean;
  isPrepaid: boolean;
  existingPaid: number;
  orderTotal: number;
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
  const paidRows = valid.filter((r) => r.hasPayment);
  const totalNet = paidRows.reduce((sum, r) => sum + Number(r.courierPaid || 0), 0);
  const totalFees = valid.reduce((sum, r) => sum + Math.max(0, Number(r.fee || 0)), 0);

  await db.transaction(async (tx) => {
    for (const r of valid) {
      const validStatus = ORDER_STATUSES.includes(r.nextStatus) ? r.nextStatus : undefined;
      const isReturned = validStatus === "Returned";
      const nextPaid = r.isPrepaid
        ? undefined
        : isReturned
          ? 0
          : Math.min(Math.max(0, Number(r.orderTotal) || 0), Math.max(0, Number(r.existingPaid) || 0) + Math.max(0, Number(r.courierPaid) || 0));

      await tx.update(schema.orders).set({
        courier,
        ...(r.trackingNo ? { trackingNo: r.trackingNo } : {}),
        ...(validStatus ? { status: validStatus } : {}),
        ...(isReturned && Number(r.fee) > 0 ? { returnCost: Number(r.fee) } : {}),
        ...(r.hasPayment ? { courierPaid: Number(r.courierPaid) || 0 } : {}),
        ...(r.hasPayment && nextPaid !== undefined ? { paid: nextPaid } : {}),
      }).where(eq(schema.orders.id, Number(r.orderId)));
    }

    if (accountId > 0 && totalNet !== 0) {
      await tx.update(schema.cashAccounts).set({
        balance: sql`${schema.cashAccounts.balance} + ${totalNet}`,
      }).where(eq(schema.cashAccounts.id, accountId));
      await tx.insert(schema.cashTransactions).values({
        date: now,
        type: "Courier Settlement",
        accountId,
        amount: totalNet,
        reference: `${courier} CSV (${valid.length} orders)`,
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

  // Courier charges per order, from the CSV: total (Final_Fee) -> Courier Cost; delivery / COD split when the CSV has them.
  try {
    await saveOrderCosts(valid.map((r) => ({
      id: Number(r.orderId),
      ...(Number(r.fee) > 0 ? { courier: Number(r.fee), actualCost: true } : {}),
      ...(Number(r.deliveryFee) > 0 ? { deliveryFee: Number(r.deliveryFee), feeEstimated: false } : {}),
      ...(Number(r.codFee) > 0 ? { codCharge: Number(r.codFee) } : {}),
      ...(Number(r.collected) > 0 ? { collected: Number(r.collected) } : {}),
    })).filter((x) => x.courier !== undefined || x.deliveryFee !== undefined || x.codCharge !== undefined || x.collected !== undefined));
    for (const r of valid) {
      if ((r.nextStatus === "Returned" || r.nextStatus === "Partial Delivery") && Number(r.fee) > 0) await saveReturnCourierCost(Number(r.orderId), Number(r.fee));
    }
  } catch { /* cost columns must never block the settlement */ }

  revalidatePath("/courier/payment-csv");
  revalidatePath("/sales");
  revalidatePath("/wholesale");
  revalidatePath("/sheet-edit");
  revalidatePath("/cash-flow");
  revalidatePath("/expenses");
  revalidatePath("/reports/profit-loss");
  const msg = paidRows.length > 0
    ? `Updated ${valid.length} order(s) (net payout: ৳ ${totalNet.toFixed(2)})`
    : `Updated delivery status for ${valid.length} order(s)`;
  redirect(`/courier/payment-csv?ok=${encodeURIComponent(msg)}`);
}
