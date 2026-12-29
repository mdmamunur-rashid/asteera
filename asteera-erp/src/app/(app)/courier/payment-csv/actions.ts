"use server";
import { eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { ORDER_STATUSES, str, today } from "@/lib/util";
import { getCostMap, saveOrderCosts, savePathaoDiscount, saveReturnCourierCost } from "@/lib/order-costs";
import { getSettlements } from "@/lib/courier-settlements";

export type SettlementInputRow = {
  orderId: number;
  courierPaid: number;
  collected: number;
  fee: number;
  deliveryFee?: number;
  codFee?: number;
  discount?: number;
  parts?: { consignment: string; payout: number; fee: number }[];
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
  const ids = valid.map((r) => Number(r.orderId));
  const settled = await getSettlements(ids);
  const costs = await getCostMap();
  let totalNet = 0, totalFees = 0, again = 0;

  await db.transaction(async (tx) => {
    const current = new Map((await tx.select({ id: schema.orders.id, paid: schema.orders.paid, total: schema.orders.total, courierPaid: schema.orders.courierPaid, status: schema.orders.status })
      .from(schema.orders).where(inArray(schema.orders.id, ids))).map((o) => [o.id, o]));
    for (const r of valid) {
      const o = current.get(Number(r.orderId));
      if (!o) continue;
      const validStatus = ORDER_STATUSES.includes(r.nextStatus) ? r.nextStatus : undefined;

      // Only what was not counted by an earlier upload moves money.
      const earlier = settled.filter((s) => s.orderId === o.id);
      const payout = r.hasPayment ? Number(r.courierPaid) || 0 : 0;
      const fee = Math.max(0, Number(r.fee) || 0);
      // Uploaded before this ledger existed: the order already shows exactly these figures.
      const before = earlier.length === 0 && (payout !== 0
        ? Math.abs(o.courierPaid - payout) < 0.01
        : fee > 0 && Math.abs((costs.get(o.id)?.courier ?? 0) - fee) < 0.01 && o.status === validStatus);
      let delta = 0, feeDelta = 0;
      for (const p of r.parts ?? []) {
        if (!p.consignment) continue;
        const prev = earlier.find((s) => s.consignment === p.consignment);
        const pay = r.hasPayment ? Number(p.payout) || 0 : 0;
        const f = Math.max(0, Number(p.fee) || 0);
        if (!before) { delta += pay - (prev?.payout ?? 0); feeDelta += f - (prev?.fee ?? 0); }
        await tx.execute(sql`INSERT INTO courier_settlements (consignment, order_id, payout, fee) VALUES (${p.consignment.slice(0, 80)}, ${o.id}, ${pay}, ${f})
          ON CONFLICT (consignment) DO UPDATE SET order_id = EXCLUDED.order_id, payout = EXCLUDED.payout, fee = EXCLUDED.fee`);
      }
      // A figure already on the order with nothing in the ledger (typed by hand, older upload) is not deposited twice.
      if (!before && earlier.length === 0 && payout !== 0 && o.courierPaid !== 0) delta -= o.courierPaid;
      if (before || (delta === 0 && feeDelta === 0 && earlier.length > 0)) again++;
      totalNet += delta;
      totalFees += feeDelta;

      const isReturned = validStatus === "Returned";
      const nextPaid = r.isPrepaid
        ? undefined
        : isReturned
          ? 0
          : delta === 0 ? undefined : Math.min(Math.max(0, o.total), Math.max(0, o.paid + delta));

      await tx.update(schema.orders).set({
        courier,
        ...(r.trackingNo ? { trackingNo: r.trackingNo } : {}),
        ...(validStatus ? { status: validStatus } : {}),
        ...(isReturned && Number(r.fee) > 0 ? { returnCost: Number(r.fee) } : {}),
        ...(delta !== 0 ? { courierPaid: Math.round((o.courierPaid + delta) * 100) / 100 } : {}),
        ...((r.hasPayment || isReturned) && nextPaid !== undefined ? { paid: nextPaid } : {}),
      }).where(eq(schema.orders.id, o.id));
    }
    totalNet = Math.round(totalNet * 100) / 100;
    totalFees = Math.round(totalFees * 100) / 100;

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
    // Discounts first: the courier's own total (Final_Fee) saved below then has the last word on the cost.
    for (const r of valid) if (Number(r.deliveryFee) > 0) await savePathaoDiscount(Number(r.orderId), Number(r.discount) || 0);
    await saveOrderCosts(valid.map((r) => ({
      id: Number(r.orderId),
      ...(Number(r.fee) > 0 ? { courier: Number(r.fee), actualCost: true } : {}),
      ...(Number(r.deliveryFee) > 0 ? { deliveryFee: Number(r.deliveryFee), feeEstimated: false } : {}),
      // A billed parcel without a COD fee really had none: clear the estimate.
      ...(Number(r.codFee) > 0 || Number(r.deliveryFee) > 0 ? { codCharge: Number(r.codFee) || 0 } : {}),
    })).filter((x) => x.courier !== undefined || x.deliveryFee !== undefined || x.codCharge !== undefined));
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
    ? `Updated ${valid.length} order(s). New payout: ৳ ${totalNet.toFixed(2)}, new fees: ৳ ${totalFees.toFixed(2)}${again ? `. ${again} already settled earlier and not counted again` : ""}`
    : `Updated delivery status for ${valid.length} order(s)`;
  redirect(`/courier/payment-csv?ok=${encodeURIComponent(msg)}`);
}
