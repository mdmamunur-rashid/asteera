import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * What the COURIER charges the business per order: the delivery cost, and (for Returned / Partial Delivery orders) the
 * cost of the return. Separate from orders.deliveryCharge / orders.returnCost, which are what the CUSTOMER is billed.
 * Kept in its own table, created on first use, so no existing table changes and no manual migration is needed on deploy.
 */
let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ensured ??= db
    .execute(sql`CREATE TABLE IF NOT EXISTS order_costs (
      order_id INTEGER PRIMARY KEY,
      courier_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
      return_courier_cost NUMERIC(12,2) NOT NULL DEFAULT 0
    )`)
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

export type OrderCost = { courier: number; ret: number };

/** All saved costs. Returns an empty map (never throws) so screens still load if the table is unavailable. */
export async function getCostMap(): Promise<Map<number, OrderCost>> {
  const m = new Map<number, OrderCost>();
  try {
    await ensureTable();
    const rows = Array.from(await db.execute(sql`SELECT order_id, courier_cost, return_courier_cost FROM order_costs`)) as Record<string, unknown>[];
    for (const r of rows) m.set(Number(r.order_id), { courier: Number(r.courier_cost) || 0, ret: Number(r.return_courier_cost) || 0 });
  } catch {
    /* ignore */
  }
  return m;
}

export async function saveCourierCosts(items: { id: number; cost: number }[]): Promise<void> {
  if (items.length === 0) return;
  await ensureTable();
  for (const it of items) {
    const cost = Math.max(0, Number(it.cost) || 0);
    await db.execute(sql`INSERT INTO order_costs (order_id, courier_cost) VALUES (${it.id}, ${cost})
      ON CONFLICT (order_id) DO UPDATE SET courier_cost = EXCLUDED.courier_cost`);
  }
}

export async function saveReturnCourierCost(orderId: number, cost: number): Promise<void> {
  await ensureTable();
  const c = Math.max(0, Number(cost) || 0);
  await db.execute(sql`INSERT INTO order_costs (order_id, return_courier_cost) VALUES (${orderId}, ${c})
    ON CONFLICT (order_id) DO UPDATE SET return_courier_cost = EXCLUDED.return_courier_cost`);
}
