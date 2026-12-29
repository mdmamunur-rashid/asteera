import { timingSafeEqual } from "node:crypto";

/** Fixed value Pathao's "Add Webhook" test requires in the X-Pathao-Merchant-Webhook-Integration-Secret response header. */
export const PATHAO_INTEGRATION_SECRET = "f3992ecc-59da-4cbe-a049-a13da2018d51";

export type PathaoEventDef = { event: string; label: string; status: string };

/**
 * Pathao events that change an order's status. Each one can be switched on/off per merchant in Settings.
 * Events not listed here (order.updated, order.paid = "Payment Invoice", order.exchanged, store.*) are acknowledged
 * but never change a status.
 */
export const PATHAO_EVENTS: PathaoEventDef[] = [
  { event: "order.created", label: "Order Created", status: "In Courier" },
  { event: "order.pickup-requested", label: "Pickup Requested", status: "In Courier" },
  { event: "order.assigned-for-pickup", label: "Assigned for Pickup", status: "In Courier" },
  { event: "order.picked", label: "Picked", status: "In Courier" },
  { event: "order.at-the-sorting-hub", label: "At the Sorting Hub", status: "In Courier" },
  { event: "order.in-transit", label: "In Transit", status: "In Courier" },
  { event: "order.received-at-last-mile-hub", label: "Received at Last Mile Hub", status: "In Courier" },
  { event: "order.assigned-for-delivery", label: "Assigned for Delivery", status: "In Courier" },
  { event: "order.pickup-failed", label: "Pickup Failed", status: "Pickup Failed" },
  { event: "order.pickup-cancelled", label: "Pickup Cancelled", status: "Hold" },
  { event: "order.delivery-failed", label: "Delivery Failed", status: "Hold" },
  { event: "order.on-hold", label: "On Hold", status: "Hold" },
  { event: "order.delivered", label: "Delivered", status: "Delivered" },
  { event: "order.partial-delivery", label: "Partial Delivery", status: "Partial Delivery" },
  { event: "order.returned", label: "Returned", status: "Returned" },
  { event: "order.paid-return", label: "Paid Return", status: "Returned" },
];

/** Older / undocumented event spellings the route has always accepted. Always on (not toggleable). */
export const LEGACY_EVENT_STATUS: Record<string, string> = {
  "order.cancelled": "Cancelled",
  delivered: "Delivered",
  partial_delivered: "Partial Delivery",
  pickup_failed: "Pickup Failed",
  cancelled: "Cancelled",
  hold: "Hold",
  returned: "Returned",
};

export const PATHAO_EVENT_STATUS: Record<string, string> = Object.fromEntries(PATHAO_EVENTS.map((e) => [e.event, e.status]));

/** The webhook never overwrites these: a late "in-transit" must not undo a delivery/return/cancel. */
export const FINAL_STATUSES = ["Delivered", "Partial Delivery", "Returned", "Exchange Resolved", "Cancelled"];

/** Settings key holding the JSON list of events a merchant (brand) has switched OFF. Default: everything on. */
export const webhookOffKey = (brandId: number) => `pathao_wh_off_${brandId}`;
/** Settings key holding a merchant's JSON {event: status} overrides of the default event -> status mapping. */
export const webhookMapKey = (brandId: number) => `pathao_wh_map_${brandId}`;
/** Dropdown value meaning "use Pathao's own stage name (see PATHAO_STAGE_STATUS) as the order status". */
export const SAME_AS_PATHAO = "__pathao__";
export const WEBHOOK_LOG_KEY = "pathao_webhook_log";

export function parseStatusMap(raw: string | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw);
    return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function parseOffEvents(raw: string | undefined): Set<string> {
  if (!raw) return new Set();
  try {
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

export type WebhookLogEntry = { t: string; event: string; consignment: string; invoice: string; merchant: string; result: string };

export function parseWebhookLog(raw: string | undefined): WebhookLogEntry[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as WebhookLogEntry[]) : [];
  } catch {
    return [];
  }
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Maps a Pathao order-status text from the order-info API (e.g. "Pickup Requested", "In_Transit") to a webhook event
 * name so the sync follows the same rules as live webhook events. Returns null when the text is not recognised.
 */
export function pathaoStatusToEvent(raw: string): string | null {
  const s = String(raw ?? "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
  if (!s) return null;
  if (/paid return/.test(s)) return "order.paid-return";
  if (/exchange/.test(s)) return null;
  if (/partial/.test(s)) return "order.partial-delivery";
  if (/return/.test(s)) return "order.returned";
  if (/(deliver.*fail|fail.*deliver)/.test(s)) return "order.delivery-failed";
  if (/(assign.*deliver|out for deliver)/.test(s)) return "order.assigned-for-delivery";
  if (/deliver/.test(s)) return "order.delivered";
  if (/hold/.test(s)) return "order.on-hold";
  if (/(pick.*fail|fail.*pick)/.test(s)) return "order.pickup-failed";
  if (/pick.*cancel/.test(s)) return "order.pickup-cancelled";
  if (/cancel/.test(s)) return "order.cancelled";
  if (/last mile/.test(s)) return "order.received-at-last-mile-hub";
  if (/sort/.test(s)) return "order.at-the-sorting-hub";
  if (/transit/.test(s)) return "order.in-transit";
  if (/assign.*pick/.test(s)) return "order.assigned-for-pickup";
  if (/request/.test(s)) return "order.pickup-requested";
  if (/pick/.test(s)) return "order.picked";
  if (/(pending|creat)/.test(s)) return "order.created";
  return null;
}
