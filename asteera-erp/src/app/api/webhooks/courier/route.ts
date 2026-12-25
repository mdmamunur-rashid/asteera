import { NextResponse, type NextRequest } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getBrandByName, getBrandings, getSettingsMap, setSetting } from "@/lib/settings";
import {
  FINAL_STATUSES, LEGACY_EVENT_STATUS, SAME_AS_PATHAO, PATHAO_EVENT_STATUS, PATHAO_INTEGRATION_SECRET, WEBHOOK_LOG_KEY,
  parseOffEvents, parseStatusMap, parseWebhookLog, safeEqual, webhookMapKey, webhookOffKey, type WebhookLogEntry,
} from "@/lib/pathao-webhook";
import { ORDER_STATUSES, PATHAO_STAGE_STATUS } from "@/lib/util";

const STEADFAST_STATUS_MAP: Record<string, string> = {
  delivered: "Delivered",
  partial_delivered: "Partial Delivery",
  cancelled: "Cancelled",
  hold: "Hold",
  in_review: "In Courier",
  pending: "In Courier",
};

const jsonHeaders = { "Content-Type": "application/json", "X-Pathao-Merchant-Webhook-Integration-Secret": PATHAO_INTEGRATION_SECRET };

async function logEvent(cfg: Record<string, string>, entry: Omit<WebhookLogEntry, "t">) {
  try {
    const log = parseWebhookLog(cfg[WEBHOOK_LOG_KEY]);
    log.unshift({ t: new Date().toISOString(), ...entry });
    await setSetting(WEBHOOK_LOG_KEY, JSON.stringify(log.slice(0, 20)));
  } catch {
    /* logging must never break the webhook */
  }
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const event = String(body.event ?? "").toLowerCase();

  // Pathao's "Add Webhook" connection test: must answer 202 + the fixed integration header.
  if (event === "webhook_integration") {
    return NextResponse.json({ ok: true }, { status: 202, headers: jsonHeaders });
  }

  const cfg = await getSettingsMap();
  const consignmentId = String(body.consignment_id ?? "").trim();
  const merchantOrderId = String(body.merchant_order_id ?? body.invoice ?? "").trim();
  const storeId = String(body.store_id ?? "").trim();
  const isPathao = Boolean(event);

  // Pathao sends our own secret back in X-PATHAO-Signature. Accept the stored secret (or Pathao's fixed one).
  if (isPathao) {
    const secret = (cfg.pathao_webhook_secret || process.env.PATHAO_WEBHOOK_SECRET || "").trim();
    const sig = (req.headers.get("x-pathao-signature") ?? "").trim();
    if (secret && !(sig && (safeEqual(sig, secret) || safeEqual(sig, PATHAO_INTEGRATION_SECRET)))) {
      await logEvent(cfg, { event, consignment: consignmentId, invoice: merchantOrderId, merchant: "", result: "REJECTED: bad X-PATHAO-Signature (check the secret entered in the Pathao panel)" });
      return NextResponse.json({ ok: false, error: "invalid signature" }, { status: 401, headers: jsonHeaders });
    }
  }

  const sfStatus = String(body.status ?? "").toLowerCase();
  const nextStatus = isPathao
    ? (PATHAO_EVENT_STATUS[event] ?? LEGACY_EVENT_STATUS[event])
    : sfStatus ? STEADFAST_STATUS_MAP[sfStatus] : undefined;

  const respond = (result: string, merchant = "") => {
    void logEvent(cfg, { event: event || `steadfast:${sfStatus}`, consignment: consignmentId, invoice: merchantOrderId, merchant, result });
    return NextResponse.json({ ok: true, result }, { status: isPathao ? 202 : 200, headers: jsonHeaders });
  };

  if (!nextStatus) return respond("ignored: this event never changes a status");
  let targetStatus: string = nextStatus;
  if (!consignmentId && !merchantOrderId) return respond("ignored: no consignment / order id in payload");

  // Find the order: tracking number first, invoice number only as a fallback.
  const cols = { id: schema.orders.id, status: schema.orders.status, pageName: schema.orders.pageName };
  let order: { id: number; status: string; pageName: string } | undefined;
  if (consignmentId) {
    [order] = await db.select(cols).from(schema.orders).where(eq(schema.orders.trackingNo, consignmentId)).orderBy(desc(schema.orders.id)).limit(1);
  }
  if (!order && merchantOrderId) {
    [order] = await db.select(cols).from(schema.orders).where(eq(schema.orders.invoiceNo, merchantOrderId)).orderBy(desc(schema.orders.id)).limit(1);
  }
  if (!order) return respond("ignored: no matching order");

  // Which merchant? By Pathao store id first, then by the order's page.
  let merchantName = "";
  if (isPathao) {
    const brands = await getBrandings();
    const brand = (storeId && brands.find((b) => b.pathaoStoreId && String(b.pathaoStoreId).trim() === storeId)) || (await getBrandByName(order.pageName));
    merchantName = brand.name;
    if (event in PATHAO_EVENT_STATUS && parseOffEvents(cfg[webhookOffKey(brand.id)]).has(event)) {
      return respond(`skipped: "${event}" is switched off for ${brand.name}`, brand.name);
    }
    // Per-merchant status chosen in Settings (falls back to the default mapping).
    const custom = parseStatusMap(cfg[webhookMapKey(brand.id)])[event];
    if (custom === SAME_AS_PATHAO) targetStatus = PATHAO_STAGE_STATUS[event] ?? targetStatus;
    else if (custom && ORDER_STATUSES.includes(custom)) targetStatus = custom;
  }

  if (order.status === targetStatus) return respond(`unchanged: already ${targetStatus}`, merchantName);
  if (FINAL_STATUSES.includes(order.status)) {
    return respond(`skipped: order is already ${order.status} (final), not changed to ${targetStatus}`, merchantName);
  }

  await db.update(schema.orders).set({ status: targetStatus }).where(eq(schema.orders.id, order.id));
  return respond(`updated: ${order.status} -> ${targetStatus}`, merchantName);
}
