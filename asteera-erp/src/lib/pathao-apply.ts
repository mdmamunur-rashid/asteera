import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getBrandByName, getBrandings } from "./settings";
import {
  FINAL_STATUSES, PATHAO_EVENT_STATUS, SAME_AS_PATHAO, parseOffEvents, parseStatusMap, webhookMapKey, webhookOffKey,
} from "./pathao-webhook";
import { ORDER_STATUSES, PATHAO_STAGE_STATUS } from "./util";
import { recalcCodCharge } from "./pathao-cost";
import { saveOrderCosts } from "./order-costs";
import { tracked } from "./edit-log";

export type ApplyInput = {
  /** Default status for this event (before per-merchant overrides). */
  nextStatus: string;
  event: string;
  isPathao: boolean;
  consignmentId: string;
  merchantOrderId: string;
  storeId: string;
  cfg: Record<string, string>;
  /** When known (status sync), skip the lookup. */
  orderId?: number;
  /** collected_amount from the webhook payload (delivered / partial delivery / exchange / paid return). */
  collectedAmount?: number;
  /** delivery_fee from the webhook payload, when Pathao sends it. */
  deliveryFee?: number;
};

/** For events that never change a status (order.updated, order.exchanged ...): still refresh the COD charge. */
export async function refreshCodForEvent(i: { event: string; consignmentId: string; merchantOrderId: string; collectedAmount?: number; deliveryFee?: number }): Promise<void> {
  let id: number | undefined;
  if (i.consignmentId) [{ id } = { id: undefined }] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.trackingNo, i.consignmentId)).orderBy(desc(schema.orders.id)).limit(1);
  if (!id && i.merchantOrderId) [{ id } = { id: undefined }] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.invoiceNo, i.merchantOrderId)).orderBy(desc(schema.orders.id)).limit(1);
  if (id && i.deliveryFee) await saveOrderCosts([{ id, deliveryFee: i.deliveryFee }]).catch(() => {});
  if (id && i.collectedAmount) await saveOrderCosts([{ id, collected: i.collectedAmount }]).catch(() => {});
  if (id) await recalcCodCharge(id, i.event, i.collectedAmount);
}

/**
 * Finds the order, applies the merchant's Settings (events switched off, custom status, "same as Pathao"),
 * never overwrites a final status, and writes the new status. Shared by the webhook and the status sync.
 */
export async function applyStatusUpdate(i: ApplyInput): Promise<{ result: string; merchant: string; changed: boolean }> {
  const cols = { id: schema.orders.id, status: schema.orders.status, pageName: schema.orders.pageName };
  let order: { id: number; status: string; pageName: string } | undefined;
  if (i.orderId) {
    [order] = await db.select(cols).from(schema.orders).where(eq(schema.orders.id, i.orderId)).limit(1);
  } else {
    if (i.consignmentId) {
      [order] = await db.select(cols).from(schema.orders).where(eq(schema.orders.trackingNo, i.consignmentId)).orderBy(desc(schema.orders.id)).limit(1);
    }
    if (!order && i.merchantOrderId) {
      [order] = await db.select(cols).from(schema.orders).where(eq(schema.orders.invoiceNo, i.merchantOrderId)).orderBy(desc(schema.orders.id)).limit(1);
    }
  }
  if (!order) return { result: "ignored: no matching order", merchant: "", changed: false };

  // Every Pathao event refreshes the order's COD charge (collected amount × cod_percentage), whatever the status outcome.
  if (i.isPathao && i.deliveryFee) void saveOrderCosts([{ id: order.id, deliveryFee: i.deliveryFee }]).catch(() => {});
  if (i.isPathao && i.collectedAmount) void saveOrderCosts([{ id: order.id, collected: i.collectedAmount }]).catch(() => {});
  if (i.isPathao) void recalcCodCharge(order.id, i.event, i.collectedAmount);

  let merchant = "";
  let target = i.nextStatus;
  if (i.isPathao) {
    const brands = await getBrandings();
    const brand = (i.storeId && brands.find((b) => b.pathaoStoreId && String(b.pathaoStoreId).trim() === i.storeId)) || (await getBrandByName(order.pageName));
    merchant = brand.name;
    if (i.event in PATHAO_EVENT_STATUS && parseOffEvents(i.cfg[webhookOffKey(brand.id)]).has(i.event)) {
      return { result: `skipped: "${i.event}" is switched off for ${brand.name}`, merchant, changed: false };
    }
    const custom = parseStatusMap(i.cfg[webhookMapKey(brand.id)])[i.event];
    if (custom === SAME_AS_PATHAO) target = PATHAO_STAGE_STATUS[i.event] ?? target;
    else if (custom && ORDER_STATUSES.includes(custom)) target = custom;
  }

  if (order.status === target) return { result: `unchanged: already ${target}`, merchant, changed: false };
  if (FINAL_STATUSES.includes(order.status)) {
    return { result: `skipped: order is already ${order.status} (final), not changed to ${target}`, merchant, changed: false };
  }
  await tracked("Pathao (webhook/sync)", "courier status", [order.id], () => db.update(schema.orders).set({ status: target }).where(eq(schema.orders.id, order.id)));
  return { result: `updated: ${order.status} -> ${target}`, merchant, changed: true };
}
