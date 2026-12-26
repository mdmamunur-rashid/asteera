import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getBrandByName } from "./settings";
import { pathaoRequest } from "./integrations";
import { getOrderLoc } from "./pathao-loc";
import { guessOrderLoc } from "./pathao-guess-loc";
import { getCodCheckedMap, getCostMap, markCodChecked, saveOrderCosts } from "./order-costs";

// Pathao's COD percentage depends on the delivery zone (their invoices show 0.5% inside Dhaka, 1% elsewhere): cache per page and zone.
const pctCache = new Map<string, { pct: number; exp: number }>();
const PCT_TTL = 6 * 3600 * 1000;

/** cod_percentage from Pathao's price-plan API (0.01 = 1%). null when it cannot be fetched. */
export async function getCodPercentage(pageName: string, orderId?: number): Promise<number | null> {
  const brand = await getBrandByName(pageName);
  let cityId = 0, zoneId = 0;
  const loc = orderId ? await getOrderLoc(orderId).catch(() => null) : null;
  if (loc) { cityId = loc.cityId; zoneId = loc.zoneId; }
  else if (orderId) {
    const [o] = await db.select({ district: schema.orders.district, address: schema.orders.address }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    const g = o ? await guessOrderLoc(pageName, o.district, o.address).catch(() => null) : null;
    if (g) { cityId = g.cityId; zoneId = g.zoneId; }
  }
  const key = `${brand.name}|${cityId}|${zoneId}`;
  const hit = pctCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.pct;
  type Rows = { data?: { data?: { city_id?: number; zone_id?: number }[] } };
  if (!cityId || !zoneId) {
    const cities = await pathaoRequest(pageName, "GET", "/aladdin/api/v1/city-list");
    cityId = Number((cities.json as Rows).data?.data?.[0]?.city_id ?? 0);
    if (!cityId) return null;
    const zones = await pathaoRequest(pageName, "GET", `/aladdin/api/v1/cities/${cityId}/zone-list`);
    zoneId = Number((zones.json as Rows).data?.data?.[0]?.zone_id ?? 0);
    if (!zoneId) return null;
  }
  const r = await pathaoRequest(pageName, "POST", "/aladdin/api/v1/merchant/price-plan", (storeId: number) => ({
    store_id: storeId, item_type: 2, delivery_type: 48, item_weight: 0.5, recipient_city: cityId, recipient_zone: zoneId,
  }));
  const pct = Number((r.json.data as { cod_percentage?: number } | undefined)?.cod_percentage);
  if (!r.ok || !Number.isFinite(pct)) return null;
  pctCache.set(key, { pct, exp: Date.now() + PCT_TTL });
  return pct;
}

/**
 * Fills the COD charge for existing Pathao orders (those from before the webhook recalculation existed).
 * Basis = amount still to be collected (total − paid); a Returned order collects nothing. Webhooks refine it later.
 */
export const COD_RECHECK_MS = 3600 * 1000; // an order whose COD was checked successfully is not re-checked for 1 hour

export async function backfillCodCharges(limit = 20000): Promise<{ checked: number; filled: number; skipped: number }> {
  const rows = await db.select({ id: schema.orders.id, pageName: schema.orders.pageName, total: schema.orders.total, paid: schema.orders.paid, status: schema.orders.status })
    .from(schema.orders).where(eq(schema.orders.courier, "Pathao")).orderBy(desc(schema.orders.id)).limit(limit);
  const existing = await getCostMap();
  const checkedAt = await getCodCheckedMap();
  const items: { id: number; codCharge: number }[] = [];
  let skipped = 0;
  for (const o of rows) {
    if (Date.now() - (checkedAt.get(o.id) ?? 0) < COD_RECHECK_MS) { skipped++; continue; } // checked within the last hour
    if ((existing.get(o.id)?.codCharge ?? 0) > 0) { skipped++; continue; } // keep values already set by webhooks or by hand
    const basis = o.status === "Returned" || o.status === "Cancelled" ? 0 : Math.max(0, o.total - o.paid);
    if (basis <= 0) { skipped++; continue; }
    const pct = await getCodPercentage(o.pageName, o.id);
    if (pct === null) { skipped++; continue; }
    await markCodChecked(o.id);
    items.push({ id: o.id, codCharge: Math.round(basis * pct * 100) / 100 });
  }
  await saveOrderCosts(items);
  return { checked: rows.length, filled: items.length, skipped };
}

/**
 * Recomputes the order's COD charge = amount collected × cod_percentage. Runs for every Pathao webhook / sync:
 *  - delivered / partial delivery / exchange / paid return carry the amount really collected (collected_amount);
 *  - a plain return collects nothing, so the charge is 0;
 *  - every other event uses the amount still to be collected (total − paid).
 * Never throws.
 */
export async function recalcCodCharge(orderId: number, event: string, collectedAmount?: number): Promise<void> {
  try {
    const [o] = await db.select({ pageName: schema.orders.pageName, total: schema.orders.total, paid: schema.orders.paid, status: schema.orders.status })
      .from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    if (!o) return;
    if (o.status === "Cancelled") { await saveOrderCosts([{ id: orderId, codCharge: 0 }]); return; }
    // Per-order cooldown: skip routine re-checks within an hour of a successful one. Events that carry the real collected
    // amount or a return always recalculate, because the charge can genuinely change.
    const important = (collectedAmount !== undefined && Number.isFinite(collectedAmount)) || event === "order.returned" || event === "returned";
    if (!important && Date.now() - ((await getCodCheckedMap()).get(orderId) ?? 0) < COD_RECHECK_MS) return;
    let basis: number;
    if (collectedAmount !== undefined && Number.isFinite(collectedAmount)) basis = collectedAmount;
    else if (event === "order.returned" || event === "returned") basis = 0;
    else basis = Math.max(0, o.total - o.paid);
    const pct = basis > 0 ? await getCodPercentage(o.pageName, orderId) : 0;
    if (pct === null) return;
    await saveOrderCosts([{ id: orderId, codCharge: Math.round(basis * pct * 100) / 100 }]);
    await markCodChecked(orderId);
  } catch {
    /* cost tracking must never break a webhook */
  }
}

/**
 * One-off: COD charges saved before the rate followed the zone. Only values the ERP itself calculated (0.5% or 1% of
 * the amount to collect) on orders not yet paid out by the courier are changed.
 */
export async function recheckCodByZone(): Promise<{ changed: number; failed: number }> {
  const rows = await db.select({ id: schema.orders.id, pageName: schema.orders.pageName, total: schema.orders.total, paid: schema.orders.paid, status: schema.orders.status, courierPaid: schema.orders.courierPaid })
    .from(schema.orders).where(eq(schema.orders.courier, "Pathao"));
  const costs = await getCostMap();
  let changed = 0, failed = 0;
  for (const o of rows) {
    const cur = costs.get(o.id)?.codCharge ?? 0;
    const basis = Math.max(0, o.total - o.paid);
    if (cur <= 0 || basis <= 0 || Number(o.courierPaid) > 0 || o.status === "Returned" || o.status === "Cancelled") continue;
    if (![0.005, 0.01].some((p) => Math.abs(cur - basis * p) < 0.02)) continue;
    const pct = await getCodPercentage(o.pageName, o.id).catch(() => null);
    if (pct === null) { failed++; continue; }
    const next = Math.round(basis * pct * 100) / 100;
    if (Math.abs(next - cur) < 0.01) continue;
    await saveOrderCosts([{ id: o.id, codCharge: next }]);
    changed++;
  }
  return { changed, failed };
}
