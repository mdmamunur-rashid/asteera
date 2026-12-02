"use server";
import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { str, today } from "@/lib/util";

export type SettlementInputRow = {
  orderId: number;
  courierPaid: number;
  fee: number;
  markDelivered: boolean;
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
    redirect("/courier/payment-csv?error=Invalid+CSV+settlement+payload");
  }

  const valid = items.filter((r) => Number(r.orderId) > 0 && Number(r.courierPaid) >= 0);
  if (valid.length === 0) redirect("/courier/payment-csv?error=No+matched+orders+to+settle");

  const now = today();
  const totalNet = valid.reduce((sum, r) => sum + Number(r.courierPaid || 0), 0);
  const totalFees = valid.reduce((sum, r) => sum + Math.max(0, Number(r.fee || 0)), 0);

  await db.transaction(async (tx) => {
    for (const r of valid) {
      await tx.update(schema.orders).set({
        courierPaid: Number(r.courierPaid) || 0,
        paid: Number(r.courierPaid) || 0,
        courier,
        ...(r.markDelivered ? { status: "Delivered" } : {}),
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
        reference: `${courier} CSV (${valid.length} orders)`,
        note: `Courier CSV payout deposited`,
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
        notes: "Auto-recorded from Courier Payment CSV",
      });
    }
  });

  revalidatePath("/courier/payment-csv");
  revalidatePath("/sales");
  revalidatePath("/cash-flow");
  revalidatePath("/expenses");
  redirect(`/courier/payment-csv?ok=${encodeURIComponent(`Settled ${valid.length} order(s) totaling ৳ ${totalNet.toFixed(2)}`)}`);
}
