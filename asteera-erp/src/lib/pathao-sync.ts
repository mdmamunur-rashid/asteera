import { and, desc, eq, inArray, notInArray, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { getSettingsMap } from "./settings";
import { pathaoRequest } from "./integrations";
import { applyStatusUpdate } from "./pathao-apply";
import { LEGACY_EVENT_STATUS, PATHAO_EVENT_STATUS, FINAL_STATUSES, pathaoStatusToEvent } from "./pathao-webhook";
import { IN_COURIER_STATUSES } from "./util";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type SyncOne = { ok: boolean; changed: boolean; message: string };

/** Asks Pathao for the order's current status and applies it with the same per-merchant rules as the webhook. */
export async function syncPathaoOrder(orderId: number, cfgIn?: Record<string, string>): Promise<SyncOne> {
  const [o] = await db.select({
    id: schema.orders.id, pageName: schema.orders.pageName, trackingNo: schema.orders.trackingNo,
    courier: schema.orders.courier, invoiceNo: schema.orders.invoiceNo,
  }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, changed: false, message: "Order not found." };
  const tracking = (o.trackingNo || "").trim();
  if (o.courier !== "Pathao" || !tracking) return { ok: false, changed: false, message: "Not a Pathao order with a tracking number." };

  const r = await pathaoRequest(o.pageName, "GET", `/aladdin/api/v1/orders/${encodeURIComponent(tracking)}/info`);
  if (!r.ok) return { ok: false, changed: false, message: `${o.invoiceNo}: ${r.message}` };

  const data = (r.json.data ?? {}) as Record<string, unknown>;
  const raw = String(data.order_status_slug ?? data.order_status ?? "");
  const event = pathaoStatusToEvent(raw);
  if (!event) return { ok: false, changed: false, message: `${o.invoiceNo}: unrecognised Pathao status "${raw}"` };
  const nextStatus = PATHAO_EVENT_STATUS[event] ?? LEGACY_EVENT_STATUS[event];
  if (!nextStatus) return { ok: false, changed: false, message: `${o.invoiceNo}: Pathao status "${raw}" does not map to an order status` };

  const cfg = cfgIn ?? (await getSettingsMap());
  const a = await applyStatusUpdate({
    nextStatus, event, isPathao: true, consignmentId: tracking, merchantOrderId: o.invoiceNo,
    storeId: String(r.storeId || ""), cfg, orderId: o.id,
  });
  return { ok: true, changed: a.changed, message: `${o.invoiceNo}: Pathao "${raw}" → ${a.result}` };
}

/** Syncs every Pathao order that is still open (not delivered/returned/cancelled). One at a time, with a short pause. */
export async function syncAllPathao(limit = 60): Promise<{ checked: number; changed: number; failed: number; samples: string[] }> {
  const rows = await db.select({ id: schema.orders.id }).from(schema.orders)
    .where(and(eq(schema.orders.courier, "Pathao"), ne(schema.orders.trackingNo, ""), inArray(schema.orders.status, IN_COURIER_STATUSES), notInArray(schema.orders.status, FINAL_STATUSES)))
    .orderBy(desc(schema.orders.id)).limit(limit);
  const cfg = await getSettingsMap();
  let changed = 0, failed = 0;
  const samples: string[] = [];
  for (const row of rows) {
    const r = await syncPathaoOrder(row.id, cfg);
    if (!r.ok) { failed++; if (samples.length < 3) samples.push(r.message); }
    else if (r.changed) changed++;
    await sleep(200);
  }
  return { checked: rows.length, changed, failed, samples };
}
