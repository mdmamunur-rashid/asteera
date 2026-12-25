import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getBrandByName } from "./settings";
import { pathaoRequest } from "./integrations";
import { getOrderLoc } from "./pathao-loc";
import { getCodCheckedMap, getCostMap, markCodChecked, saveOrderCosts } from "./order-costs";

// Pathao's COD percentage belongs to the merchant's price plan, not to the parcel: cache it per page.
const pctCache = new Map<string, { pct: number; exp: number }>();
const PCT_TTL = 6 * 3600 * 1000;

/** cod_percentage from Pathao's price-plan API (0.01 = 1%). null when it cannot be fetched. */
export async function getCodPercentage(pageName: string, orderId?: number): Promise<number | null> {
  const brand = await getBrandByName(pageName);
  const key = brand.name;
  const hit = pctCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.pct;

  let cityId = 0, zoneId = 0;
  const loc = orderId ? await getOrderLoc(orderId).catch(() => null) : null;
  if (loc) { cityId = loc.cityId; zoneId = loc.zoneId; }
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
