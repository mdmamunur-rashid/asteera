import { NextResponse, type NextRequest } from "next/server";
import { getSettingsMap, setSetting } from "@/lib/settings";
import {
  LEGACY_EVENT_STATUS, PATHAO_EVENT_STATUS, PATHAO_INTEGRATION_SECRET, WEBHOOK_LOG_KEY,
  parseWebhookLog, safeEqual, type WebhookLogEntry,
} from "@/lib/pathao-webhook";
import { applyStatusUpdate, refreshCodForEvent } from "@/lib/pathao-apply";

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

  if (!consignmentId && !merchantOrderId) return respond("ignored: no consignment / order id in payload");

  const feeNum = Number(body.delivery_fee);
  const deliveryFee = Number.isFinite(feeNum) && feeNum > 0 ? feeNum : undefined;
  const collected = body.collected_amount === undefined || body.collected_amount === null || body.collected_amount === "" ? undefined : Number(body.collected_amount);
  if (!nextStatus) {
    // No status change for this event, but the courier charges still follow it (e.g. order.exchanged carries collected_amount).
    if (isPathao) void refreshCodForEvent({ event, consignmentId, merchantOrderId, deliveryFee, collectedAmount: Number.isFinite(collected) ? collected : undefined }).catch(() => {});
    return respond("ignored: this event never changes a status");
  }
  const r = await applyStatusUpdate({ nextStatus, event, isPathao, consignmentId, merchantOrderId, storeId, cfg, deliveryFee, collectedAmount: Number.isFinite(collected) ? collected : undefined });
  return respond(r.result, r.merchant);
}
