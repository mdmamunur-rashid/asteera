import { sql } from "drizzle-orm";
import { db } from "@/db";
import { ensureSettlementTable } from "./courier-settlements";

/**
 * What the COURIER charges the business per order. Separate from orders.deliveryCharge / orders.returnCost, which are
 * what the CUSTOMER is billed. Kept in its own table, created/extended on first use, so no existing table changes and
 * no manual migration is needed on deploy.
 *
 *  - delivery_fee        Pathao's delivery fee for the parcel (from the create-order response). Reference value.
 *  - cod_charge          Cash-on-delivery fee = amount collected × Pathao's cod_percentage. Recalculated on every webhook.
 *  - courier_cost        What you actually owe / were billed (typed by hand in the order sheet).
 *  - return_courier_cost Courier cost of a Returned / Partial Delivery order (typed on the Returns page).
 *  - pathao_discount     Discount + promo discount from Pathao's price plan. delivery_fee is the fee BEFORE it. NULL = not asked yet.
 */
let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ensured ??= (async () => {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS order_costs (
      order_id INTEGER PRIMARY KEY,
      courier_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
      return_courier_cost NUMERIC(12,2) NOT NULL DEFAULT 0
    )`);
    await db.execute(sql`ALTER TABLE order_costs ADD COLUMN IF NOT EXISTS delivery_fee NUMERIC(12,2) NOT NULL DEFAULT 0`);
    await db.execute(sql`ALTER TABLE order_costs ADD COLUMN IF NOT EXISTS cod_charge NUMERIC(12,2) NOT NULL DEFAULT 0`);
    await db.execute(sql`ALTER TABLE order_costs ADD COLUMN IF NOT EXISTS fee_estimated SMALLINT NOT NULL DEFAULT 0`);
    await db.execute(sql`ALTER TABLE order_costs ADD COLUMN IF NOT EXISTS cod_checked_at BIGINT NOT NULL DEFAULT 0`);
    await db.execute(sql`ALTER TABLE order_costs ADD COLUMN IF NOT EXISTS pathao_discount NUMERIC(12,2)`);
    // Once (the settings row is the marker, in the same statement): delivery_fee now means the fee BEFORE discount.
    // Estimates were saved after discount, so the discount is added back; their cost already matches. Other costs that
    // the ERP worked out as fee + COD now take the discount off, except parcels the courier has already paid out.
    await db.execute(sql`WITH marker AS (INSERT INTO settings (k, v) VALUES ('order_costs_gross_v1', 'done') ON CONFLICT (k) DO NOTHING RETURNING k)
      UPDATE order_costs c SET
        delivery_fee = CASE WHEN c.fee_estimated = 1 THEN c.delivery_fee + c.pathao_discount ELSE c.delivery_fee END,
        courier_cost = CASE WHEN c.fee_estimated <> 1 AND c.courier_cost = c.delivery_fee + c.cod_charge
          AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = c.order_id AND o.courier_paid > 0)
          THEN GREATEST(c.delivery_fee - c.pathao_discount, 0) + c.cod_charge ELSE c.courier_cost END
      WHERE c.pathao_discount > 0 AND c.delivery_fee > 0 AND EXISTS (SELECT 1 FROM marker)`);
  })().catch((e) => { ensured = null; throw e; });
  return ensured;
}

export type OrderCost = { courier: number; ret: number; deliveryFee: number; codCharge: number; feeEstimated: boolean; discount: number; discountChecked: boolean; billed?: boolean };

/** What the courier really billed per order (every parcel in the payment CSVs). Such orders take no estimate afterwards. */
async function billedFees(): Promise<Map<number, number>> {
  await ensureSettlementTable();
  const rows = Array.from(await db.execute(sql`SELECT order_id, SUM(fee) AS fee FROM courier_settlements GROUP BY order_id HAVING SUM(fee) > 0`)) as Record<string, unknown>[];
  return new Map(rows.map((r) => [Number(r.order_id), Number(r.fee)]));
}

/** All saved costs. Returns an empty map (never throws) so screens still load if the table is unavailable. */
export async function getCostMap(): Promise<Map<number, OrderCost>> {
  const m = new Map<number, OrderCost>();
  try {
    await ensureTable();
    const rows = Array.from(await db.execute(sql`SELECT order_id, courier_cost, return_courier_cost, delivery_fee, cod_charge, fee_estimated, pathao_discount FROM order_costs`)) as Record<string, unknown>[];
    for (const r of rows) {
      m.set(Number(r.order_id), {
        courier: Number(r.courier_cost) || 0, ret: Number(r.return_courier_cost) || 0,
        deliveryFee: Number(r.delivery_fee) || 0, codCharge: Number(r.cod_charge) || 0, feeEstimated: Number(r.fee_estimated) === 1,
        discount: Number(r.pathao_discount) || 0, discountChecked: r.pathao_discount !== null,
      });
    }
    for (const [id, fee] of await billedFees()) {
      const c = m.get(id);
      if (c) { c.courier = fee; c.feeEstimated = false; c.billed = true; }
      else m.set(id, { courier: fee, ret: 0, deliveryFee: 0, codCharge: 0, feeEstimated: false, discount: 0, discountChecked: false, billed: true });
    }
  } catch {
    /* ignore */
  }
  return m;
}

const n = (v: unknown) => Math.max(0, Number(v) || 0);

async function feeParts(id: number): Promise<{ fee: number; cod: number; cost: number }> {
  const r = (Array.from(await db.execute(sql`SELECT delivery_fee, cod_charge, courier_cost FROM order_costs WHERE order_id = ${id}`)) as Record<string, unknown>[])[0];
  return { fee: Number(r?.delivery_fee) || 0, cod: Number(r?.cod_charge) || 0, cost: Number(r?.courier_cost) || 0 };
}

/** Sets the courier cost of orders that have a delivery fee but no cost yet. */
export async function fillCourierCosts(): Promise<void> {
  await ensureTable();
  await db.execute(sql`UPDATE order_costs SET courier_cost = GREATEST(delivery_fee - COALESCE(pathao_discount, 0), 0) + cod_charge WHERE courier_cost = 0 AND delivery_fee > 0`);
}

/** Upserts only the fields that are provided. */
export async function saveOrderCosts(items: { id: number; courier?: number; deliveryFee?: number; codCharge?: number; feeEstimated?: boolean; actualCost?: boolean }[]): Promise<void> {
  if (items.length === 0) return;
  await ensureTable();
  const billed = await billedFees();
  for (const it of items) {
    // Once the courier has billed an order, only another payment CSV changes its charges.
    if (!it.actualCost && billed.has(it.id)) continue;
    // Courier cost = Pathao delivery fee - discount + COD charge (as on Pathao's invoice), unless this save carries the courier's real total (payment CSV).
    const derive = !it.actualCost && (it.deliveryFee !== undefined || it.codCharge !== undefined);
    const before = derive ? await feeParts(it.id) : null;
    if (it.courier !== undefined) {
      await db.execute(sql`INSERT INTO order_costs (order_id, courier_cost) VALUES (${it.id}, ${n(it.courier)}) ON CONFLICT (order_id) DO UPDATE SET courier_cost = EXCLUDED.courier_cost`);
    }
    if (it.deliveryFee !== undefined) {
      if (it.feeEstimated === undefined) {
        // e.g. the sheet re-saving a row: an unchanged value keeps its estimate flag, a changed value is a real one.
        await db.execute(sql`INSERT INTO order_costs (order_id, delivery_fee, fee_estimated) VALUES (${it.id}, ${n(it.deliveryFee)}, 0) ON CONFLICT (order_id) DO UPDATE SET fee_estimated = CASE WHEN order_costs.delivery_fee = EXCLUDED.delivery_fee THEN order_costs.fee_estimated ELSE 0 END, delivery_fee = EXCLUDED.delivery_fee`);
      } else {
        await db.execute(sql`INSERT INTO order_costs (order_id, delivery_fee, fee_estimated) VALUES (${it.id}, ${n(it.deliveryFee)}, ${it.feeEstimated ? 1 : 0}) ON CONFLICT (order_id) DO UPDATE SET delivery_fee = EXCLUDED.delivery_fee, fee_estimated = EXCLUDED.fee_estimated`);
      }
    }
    if (it.codCharge !== undefined) {
      await db.execute(sql`INSERT INTO order_costs (order_id, cod_charge) VALUES (${it.id}, ${n(it.codCharge)}) ON CONFLICT (order_id) DO UPDATE SET cod_charge = EXCLUDED.cod_charge`);
    }
    if (before) {
      // Only when a part actually changed (or no cost is set), so a hand-typed or CSV cost survives ordinary re-saves.
      const after = await feeParts(it.id);
      if (after.fee > 0 && (after.fee !== before.fee || after.cod !== before.cod || after.cost === 0)) {
        await db.execute(sql`UPDATE order_costs SET courier_cost = GREATEST(delivery_fee - COALESCE(pathao_discount, 0), 0) + cod_charge WHERE order_id = ${it.id}`);
      }
    }
  }
}

/** When (ms) each order's COD charge was last successfully checked. Orders never checked are absent. */
export async function getCodCheckedMap(): Promise<Map<number, number>> {
  const m = new Map<number, number>();
  try {
    await ensureTable();
    const rows = Array.from(await db.execute(sql`SELECT order_id, cod_checked_at FROM order_costs WHERE cod_checked_at > 0`)) as Record<string, unknown>[];
    for (const r of rows) m.set(Number(r.order_id), Number(r.cod_checked_at) || 0);
  } catch { /* ignore */ }
  return m;
}

export async function markCodChecked(orderId: number): Promise<void> {
  await ensureTable();
  await db.execute(sql`INSERT INTO order_costs (order_id, cod_checked_at) VALUES (${orderId}, ${Date.now()}) ON CONFLICT (order_id) DO UPDATE SET cod_checked_at = EXCLUDED.cod_checked_at`);
}

export async function savePathaoDiscount(orderId: number, discount: number): Promise<void> {
  await ensureTable();
  await db.execute(sql`INSERT INTO order_costs (order_id, pathao_discount) VALUES (${orderId}, ${n(discount)}) ON CONFLICT (order_id) DO UPDATE SET pathao_discount = EXCLUDED.pathao_discount,
    courier_cost = CASE WHEN order_costs.delivery_fee > 0 AND order_costs.pathao_discount IS DISTINCT FROM EXCLUDED.pathao_discount
      THEN GREATEST(order_costs.delivery_fee - EXCLUDED.pathao_discount, 0) + order_costs.cod_charge ELSE order_costs.courier_cost END`);
}

/** Kept for callers that only set the courier cost. */
export async function saveCourierCosts(items: { id: number; cost: number }[]): Promise<void> {
  await saveOrderCosts(items.map((i) => ({ id: i.id, courier: i.cost })));
}

export async function saveReturnCourierCost(orderId: number, cost: number): Promise<void> {
  await ensureTable();
  await db.execute(sql`INSERT INTO order_costs (order_id, return_courier_cost) VALUES (${orderId}, ${n(cost)})
    ON CONFLICT (order_id) DO UPDATE SET return_courier_cost = EXCLUDED.return_courier_cost`);
}
