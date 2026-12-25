import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getBrandByName, getSettingsMap, setSetting } from "./settings";
import { pathaoRequest } from "./integrations";
import { getOrderLoc } from "./pathao-loc";
import { getCostMap, saveOrderCosts } from "./order-costs";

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
const COD_CHECK_KEY = "cod_backfill_last_ok";
const COD_COOLDOWN = 3600 * 1000; // no new COD check within 1 hour of a successful one

export async function backfillCodCharges(limit = 20000): Promise<{ checked: number; filled: number; skipped: number; waitMin?: number }> {
  const last = Number((await getSettingsMap())[COD_CHECK_KEY] ?? 0);
  if (last && Date.now() - last < COD_COOLDOWN) return { checked: 0, filled: 0, skipped: 0, waitMin: Math.ceil((COD_COOLDOWN - (Date.now() - last)) / 60000) };
  const rows = await db.select({ id: schema.orders.id, pageName: schema.orders.pageName, total: schema.orders.total, paid: schema.orders.paid, status: schema.orders.status })
    .from(schema.orders).where(eq(schema.orders.courier, "Pathao")).orderBy(desc(schema.orders.id)).limit(limit);
  const existing = await getCostMap();
  const items: { id: number; codCharge: number }[] = [];
  let skipped = 0;
  for (const o of rows) {
    if ((existing.get(o.id)?.codCharge ?? 0) > 0) { skipped++; continue; } // keep values already set by webhooks or by hand
    const basis = o.status === "Returned" ? 0 : Math.max(0, o.total - o.paid);
    if (basis <= 0) { skipped++; continue; }
    const pct = await getCodPercentage(o.pageName, o.id);
    if (pct === null) { skipped++; continue; }
    items.push({ id: o.id, codCharge: Math.round(basis * pct * 100) / 100 });
  }
  await saveOrderCosts(items);
  await setSetting(COD_CHECK_KEY, String(Date.now()));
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
    const [o] = await db.select({ pageName: schema.orders.pageName, total: schema.orders.total, paid: schema.orders.paid })
      .from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    if (!o) return;
    let basis: number;
    if (collectedAmount !== undefined && Number.isFinite(collectedAmount)) basis = collectedAmount;
    else if (event === "order.returned" || event === "returned") basis = 0;
    else basis = Math.max(0, o.total - o.paid);
    const pct = basis > 0 ? await getCodPercentage(o.pageName, orderId) : 0;
    if (pct === null) return;
    await saveOrderCosts([{ id: orderId, codCharge: Math.round(basis * pct * 100) / 100 }]);
  } catch {
    /* cost tracking must never break a webhook */
  }
}
