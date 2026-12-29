import { and, desc, eq, inArray, notInArray, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { getSettingsMap } from "./settings";
import { pathaoRequest } from "./integrations";
import { applyStatusUpdate } from "./pathao-apply";
import { LEGACY_EVENT_STATUS, PATHAO_EVENT_STATUS, FINAL_STATUSES, pathaoStatusToEvent } from "./pathao-webhook";
import { IN_COURIER_STATUSES } from "./util";
import { getCostMap, saveOrderCosts, savePathaoDiscount } from "./order-costs";
import { getOrderLoc } from "./pathao-loc";
import { guessOrderLoc } from "./pathao-guess-loc";
import { hasV2, pathaoV2Request } from "./pathao-v2";

const feeOf = (d: Record<string, unknown>) => Number(d.delivery_fee ?? d.delivery_charge ?? 0) || 0;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type SyncOne = { ok: boolean; changed: boolean; message: string };

type OrderRef = { id: number; pageName: string; trackingNo: string; invoiceNo: string };

/** Applies one Pathao info record (v1 or v2 shape) with the same per-merchant rules as the webhook. */
async function applyInfo(o: OrderRef, data: Record<string, unknown>, storeId: string, cfg: Record<string, string>): Promise<SyncOne> {
  const raw = String(data.order_status_slug ?? data.order_status ?? "");
  const event = pathaoStatusToEvent(raw);
  if (!event) return { ok: false, changed: false, message: `${o.invoiceNo}: unrecognised Pathao status "${raw}"` };
  const fee = feeOf(data);
  if (fee > 0) await saveOrderCosts([{ id: o.id, deliveryFee: fee, feeEstimated: false }]).catch(() => {});
  const nextStatus = PATHAO_EVENT_STATUS[event] ?? LEGACY_EVENT_STATUS[event];
  if (!nextStatus) return { ok: false, changed: false, message: `${o.invoiceNo}: Pathao status "${raw}" does not map to an order status` };
  const a = await applyStatusUpdate({
    nextStatus, event, isPathao: true, consignmentId: o.trackingNo, merchantOrderId: o.invoiceNo, storeId, cfg, orderId: o.id,
  });
  return { ok: true, changed: a.changed, message: `${o.invoiceNo}: Pathao "${raw}" → ${a.result}` };
}

/** Asks Pathao for the order's current status and applies it with the same per-merchant rules as the webhook. */
export async function syncPathaoOrder(orderId: number, cfgIn?: Record<string, string>): Promise<SyncOne> {
  const [o] = await db.select({
    id: schema.orders.id, pageName: schema.orders.pageName, trackingNo: schema.orders.trackingNo,
    courier: schema.orders.courier, invoiceNo: schema.orders.invoiceNo,
  }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, changed: false, message: "Order not found." };
  const tracking = (o.trackingNo || "").trim();
  if (o.courier !== "Pathao" || !tracking) return { ok: false, changed: false, message: "Not a Pathao order with a tracking number." };

  const useV2 = await hasV2(o.pageName);
  const r = useV2
    ? await pathaoV2Request(o.pageName, "GET", `/v2/orders/${encodeURIComponent(tracking)}/info`)
    : await pathaoRequest(o.pageName, "GET", `/aladdin/api/v1/orders/${encodeURIComponent(tracking)}/info`);
  if (!r.ok) return { ok: false, changed: false, message: `${o.invoiceNo}: ${r.message}` };
  const cfg = cfgIn ?? (await getSettingsMap());
  return applyInfo({ ...o, trackingNo: tracking }, (r.json.data ?? {}) as Record<string, unknown>, String(r.storeId || ""), cfg);
}

/** Open parcels: with the courier, on hold (a failed delivery can still be delivered), or not yet moved on despite having a consignment. */
const SYNC_STATUSES = [...IN_COURIER_STATUSES, "Hold", "Pickup Failed", "Confirmed", "Ready to Bill", "Billed"];

type Loc = { city?: number; zone?: number };

// When each order was last asked for a price. Without this, orders that cannot be answered (no location, a failed
// call) take every slot each time and the ones behind them are never asked.
const askedAt = new Map<number, number>();
const ASK_AGAIN_AFTER = 6 * 3600_000;

/**
 * Pathao never returns the fee of an existing order, so orders without one get an ESTIMATE from the price calculator
 * (today's price plan, 0.5 kg, normal delivery), marked with ≈ in the sheet. The CSV import later overwrites it with
 * the real figure. v2 finds the zone from the address by itself; v1 uses the order's saved city/zone, else one worked out
 * from the district and address.
 * The same answer carries Pathao's discount, so orders that have a fee but no discount yet are asked too.
 */
export async function estimateDeliveryFees(limit = 100, onlyIds?: number[]): Promise<{ checked: number; filled: number; failed: number; noLocation: number; sample: string }> {
  const rows = await db.select({ id: schema.orders.id, pageName: schema.orders.pageName, address: schema.orders.address, district: schema.orders.district })
    .from(schema.orders).where(and(eq(schema.orders.courier, "Pathao"), ne(schema.orders.trackingNo, ""))).orderBy(desc(schema.orders.id));
  const costs = await getCostMap();
  const needsFee = (id: number) => !((costs.get(id)?.deliveryFee ?? 0) > 0);
  const due = (id: number) => Date.now() - (askedAt.get(id) ?? 0) > ASK_AGAIN_AFTER;
  // Orders named by the caller (just created or repriced) are always asked.
  const todo = rows.filter((r) => (onlyIds ? onlyIds.includes(r.id) : due(r.id)) && (needsFee(r.id) || !costs.get(r.id)?.discountChecked))
    .sort((a, b) => Number(needsFee(b.id)) - Number(needsFee(a.id))) // missing fees first
    .slice(0, limit);
  let filled = 0, failed = 0, noLocation = 0, sample = "";
  const v2Cache = new Map<string, boolean>();
  for (const r of todo) {
    askedAt.set(r.id, Date.now());
    if (!v2Cache.has(r.pageName)) v2Cache.set(r.pageName, await hasV2(r.pageName));
    const loc = await getOrderLoc(r.id).catch(() => null);
    const l: Loc = loc ? { city: loc.cityId, zone: loc.zoneId } : {};
    const address = (r.address || "").trim();
    let res;
    if (v2Cache.get(r.pageName)) {
      if (!l.zone && address.length < 10) { noLocation++; continue; }
      res = await pathaoV2Request(r.pageName, "POST", "/v2/merchant/price-plan", (storeId: number) => ({
        store_id: storeId, item_type: 2, delivery_type: 48, item_weight: 0.5,
        ...(l.zone ? { recipient_city: l.city, recipient_zone: l.zone } : { recipient_address: address }),
      }));
    } else {
      if (!l.zone) {
        const g = await guessOrderLoc(r.pageName, r.district, address).catch(() => null);
        if (!g) { noLocation++; continue; }
        l.city = g.cityId; l.zone = g.zoneId;
      }
      res = await pathaoRequest(r.pageName, "POST", "/aladdin/api/v1/merchant/price-plan", (storeId: number) => ({
        store_id: storeId, item_type: 2, delivery_type: 48, item_weight: 0.5, recipient_city: l.city, recipient_zone: l.zone,
      }));
    }
    if (!res.ok) { failed++; sample ||= res.message; }
    else {
      const d = (res.json.data ?? {}) as Record<string, unknown>;
      const discount = (Number(d.discount) || 0) + (Number(d.promo_discount) || 0);
      const fee = Number(d.price ?? 0) || (Number(d.final_price ?? 0) || 0) + discount; // the fee BEFORE discount
      if (fee > 0) {
        await savePathaoDiscount(r.id, discount);
        if (needsFee(r.id)) await saveOrderCosts([{ id: r.id, deliveryFee: fee, feeEstimated: true }]);
        filled++;
      }
      else { failed++; sample ||= "Pathao price response had no price"; }
    }
    await sleep(200);
  }
  return { checked: todo.length, filled, failed, noLocation, sample };
}

/**
 * Syncs every Pathao order that is still with the courier. Pages with a v2 key use one batch call (up to 1000 orders);
 * the others go one at a time with a short pause.
 */
export async function syncAllPathao(limit = 200): Promise<{ checked: number; changed: number; failed: number; samples: string[] }> {
  const rows = await db.select({ id: schema.orders.id, pageName: schema.orders.pageName, trackingNo: schema.orders.trackingNo, invoiceNo: schema.orders.invoiceNo })
    .from(schema.orders)
    .where(and(eq(schema.orders.courier, "Pathao"), ne(schema.orders.trackingNo, ""), inArray(schema.orders.status, SYNC_STATUSES), notInArray(schema.orders.status, FINAL_STATUSES)))
    .orderBy(desc(schema.orders.id)).limit(limit);
  const cfg = await getSettingsMap();
  let changed = 0, failed = 0;
  const samples: string[] = [];
  const note = (m: string) => { if (samples.length < 3) samples.push(m); };

  const byPage = new Map<string, typeof rows>();
  for (const r of rows) byPage.set(r.pageName, [...(byPage.get(r.pageName) ?? []), r]);
  const oneByOne: typeof rows = [];
  for (const [page, list] of byPage) {
    if (!(await hasV2(page))) { oneByOne.push(...list); continue; }
    const byTrack = new Map(list.map((o) => [o.trackingNo.trim(), o]));
    for (let i = 0; i < list.length; i += 1000) {
      const chunk = list.slice(i, i + 1000);
      const res = await pathaoV2Request(page, "POST", "/v2/orders/batch-info", { consignment_ids: chunk.map((o) => o.trackingNo.trim()) });
      if (!res.ok) { oneByOne.push(...chunk); note(`batch: ${res.message}`); continue; } // fall back to single calls
      const seen = new Set<string>();
      for (const item of (Array.isArray(res.json.data) ? res.json.data : []) as Record<string, unknown>[]) {
        const o = byTrack.get(String(item.consignment_id ?? ""));
        if (!o) continue;
        seen.add(o.trackingNo.trim());
        const a = await applyInfo({ ...o, trackingNo: o.trackingNo.trim() }, item, String(res.storeId || ""), cfg);
        if (!a.ok) { failed++; note(a.message); } else if (a.changed) changed++;
      }
      for (const o of chunk) if (!seen.has(o.trackingNo.trim())) { failed++; note(`${o.invoiceNo}: not found at Pathao`); }
    }
  }
  for (const row of oneByOne) {
    const r = await syncPathaoOrder(row.id, cfg);
    if (!r.ok) { failed++; note(r.message); }
    else if (r.changed) changed++;
    await sleep(200);
  }
  return { checked: rows.length, changed, failed, samples };
}
