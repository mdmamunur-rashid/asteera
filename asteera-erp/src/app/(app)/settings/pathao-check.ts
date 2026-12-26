"use server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canAccess, requireSession } from "@/lib/auth";
import { getBrandings } from "@/lib/settings";
import { pathaoRequest } from "@/lib/integrations";
import { hasV2, pathaoV2Request, v2Problem } from "@/lib/pathao-v2";
import { getOrderLoc } from "@/lib/pathao-loc";
import { guessOrderLoc } from "@/lib/pathao-guess-loc";
import { detectDistrict } from "@/lib/bd-districts";
import { getCostMap } from "@/lib/order-costs";

export type CheckValue = { key: string; value: string };
export type CheckResult = { ok: boolean; message: string; values: CheckValue[] };

function flatten(prefix: string, data: unknown, out: CheckValue[]) {
  if (data !== null && typeof data === "object") {
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) flatten(prefix ? `${prefix}.${k}` : k, v, out);
  } else out.push({ key: prefix, value: data === null || data === undefined ? "" : String(data) });
}

/** Read-only look at what Pathao returns for one consignment: its order info and today's price (which carries the discount). */
export async function checkConsignment(consignmentId: string, page: string): Promise<CheckResult> {
  const s = await requireSession();
  if (!canAccess(s, "settings")) return { ok: false, message: "Not allowed.", values: [] };
  const id = consignmentId.trim();
  if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) return { ok: false, message: "Paste one consignment ID, for example DA251226XXXXXX.", values: [] };

  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.trackingNo, id)).limit(1);
  // The page decides which Pathao account is asked: the chosen one, else the order's, else try each.
  const pages = page ? [page] : order?.pageName ? [order.pageName] : (await getBrandings()).map((b) => b.name);
  const values: CheckValue[] = [];
  const errors: string[] = [];

  if (order) {
    const cost = (await getCostMap()).get(order.id);
    flatten("erp", {
      invoice: order.invoiceNo, page: order.pageName, district: order.district, address: order.address, status: order.status, total: order.total, paid: order.paid,
      delivery_fee: cost?.deliveryFee ?? "", discount: cost?.discountChecked ? cost.discount : "not asked yet", cod_charge: cost?.codCharge ?? "",
    }, values);
  } else errors.push("No order in the ERP has this Courier Tracking No.");

  for (const name of pages) {
    const v2 = await hasV2(name);
    const problem = v2 ? "" : await v2Problem(name);
    if (problem) errors.push(`${name}: ${problem}. Used v1 instead`);
    const info = v2
      ? await pathaoV2Request(name, "GET", `/v2/orders/${encodeURIComponent(id)}/info`)
      : await pathaoRequest(name, "GET", `/aladdin/api/v1/orders/${encodeURIComponent(id)}/info`);
    if (!info.ok) { errors.push(`${name} (${v2 ? "v2" : "v1"}) order info: ${info.message}`); continue; }
    values.push({ key: "api.page_used", value: `${name} (${v2 ? "v2" : "v1"})` });
    flatten("order", info.json.data ?? {}, values);

    // Price: the same question the ERP asks to fill the discount column.
    const saved = order ? await getOrderLoc(order.id).catch(() => null) : null;
    const address = (order?.address ?? "").trim();
    const loc = saved ?? (order && !v2 ? await guessOrderLoc(name, order.district, address).catch(() => null) : null);
    if (loc && !v2) values.push({ key: "api.location_used", value: `${loc.cityName} / ${loc.zoneName} (${saved ? "saved on the order" : "worked out from the address"})` });
    if (!loc?.zoneId && !(v2 && address.length >= 10)) {
      const district = (order?.district ?? "").trim() || detectDistrict(address);
      errors.push(v2 ? "Price not asked: the order has no usable address."
        : !order ? "Price not asked: no order in the ERP has this ID."
        : !district ? "Price not asked: the District column is empty and the address names no district. Fill in District for this order."
        : `Price not asked: district "${district}" was not found in Pathao's city list, or Pathao did not send the list.`);
      break;
    }
    const where = loc?.zoneId ? { recipient_city: loc.cityId, recipient_zone: loc.zoneId } : { recipient_address: address };
    const body = (storeId: number) => ({ store_id: storeId, item_type: 2, delivery_type: 48, item_weight: 0.5, ...where });
    const price = v2
      ? await pathaoV2Request(name, "POST", "/v2/merchant/price-plan", body)
      : await pathaoRequest(name, "POST", "/aladdin/api/v1/merchant/price-plan", body);
    if (price.ok) flatten("price", price.json.data ?? {}, values);
    else errors.push(`${name} price: ${price.message}`);
    break;
  }

  const fromPathao = values.some((v) => v.key.startsWith("order."));
  return { ok: fromPathao, message: errors.join(" · "), values };
}
