import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCodPercentage } from "./pathao-cost";
import { estimateDeliveryFees } from "./pathao-sync";
import { getCostMap, markCodChecked, saveOrderCosts } from "./order-costs";
import type { Snapshot } from "./edit-log";

export type Charge = { id: number; codCharge: number; courierFee: number; courierCost: number; feeEst: number; collectedAmount: number };

/** Orders that are new, or whose price / courier changed (or were just returned). A hand-typed COD charge is left alone. */
export function chargeIds(before: Snapshot, after: Snapshot): number[] {
  const out: number[] = [];
  for (const [id, a] of after) {
    const b = before.get(id);
    if (!b) { out.push(id); continue; }
    if (a.status === "Cancelled") { if (b.status !== "Cancelled" || Number(a.codCharge) > 0) out.push(id); continue; }
    if (b.status === "Cancelled") { out.push(id); continue; }
    if (a.codCharge !== b.codCharge) continue;
    const priceChanged = a.total !== b.total || a.paid !== b.paid || a.courier !== b.courier;
    if (priceChanged || (a.status === "Returned" && b.status !== "Returned")) out.push(id);
  }
  return out;
}

export async function getCharges(ids?: number[]): Promise<Charge[]> {
  const costs = await getCostMap();
  return (ids ?? [...costs.keys()]).map((id) => {
    const c = costs.get(id);
    return { id, codCharge: c?.codCharge ?? 0, courierFee: c?.deliveryFee ?? 0, courierCost: c?.courier ?? 0, collectedAmount: c?.collected ?? 0, feeEst: c?.feeEstimated ? 1 : 0 };
  });
}

/** Recalculates the COD charge (and fills a missing delivery fee estimate) of the Pathao orders among `ids`. Never throws. */
export async function autoCharges(ids: number[]): Promise<Charge[]> {
  if (ids.length === 0) return [];
  try {
    const cancelled = await db.select({ id: schema.orders.id }).from(schema.orders).where(and(inArray(schema.orders.id, ids), eq(schema.orders.status, "Cancelled")));
    await saveOrderCosts(cancelled.map((o) => ({ id: o.id, codCharge: 0 })));
    const rows = await db.select({ id: schema.orders.id, pageName: schema.orders.pageName, total: schema.orders.total, paid: schema.orders.paid, status: schema.orders.status })
      .from(schema.orders).where(and(inArray(schema.orders.id, ids), eq(schema.orders.courier, "Pathao")));
    for (const o of rows) {
      if (o.status === "Cancelled") continue;
      const basis = o.status === "Returned" ? 0 : Math.max(0, o.total - o.paid);
      const pct = basis > 0 ? await getCodPercentage(o.pageName, o.id).catch(() => null) : 0;
      if (pct === null) continue;
      await saveOrderCosts([{ id: o.id, codCharge: Math.round(basis * pct * 100) / 100 }]);
      if (basis > 0) await markCodChecked(o.id);
    }
    const changed = [...new Set([...rows.map((r) => r.id), ...cancelled.map((r) => r.id)])];
    if (changed.length === 0) return [];
    await estimateDeliveryFees(20, rows.filter((r) => r.status !== "Cancelled").map((r) => r.id)).catch(() => {});
    return await getCharges(changed);
  } catch {
    return []; // cost tracking must never break a save
  }
}

/** Clears COD charges still sitting on cancelled orders. */
export async function clearCancelledCharges(): Promise<void> {
  const costs = await getCostMap();
  const rows = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.status, "Cancelled"));
  await saveOrderCosts(rows.filter((o) => (costs.get(o.id)?.codCharge ?? 0) > 0).map((o) => ({ id: o.id, codCharge: 0 })));
}
