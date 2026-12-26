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
    if (price.ok) {
      flatten("price", price.json.data ?? {}, values);
      // What the COD charge comes to at today's rate, to compare with the saved erp.cod_charge.
      const pct = Number((price.json.data as { cod_percentage?: number } | undefined)?.cod_percentage);
      if (order && Number.isFinite(pct)) values.push({ key: "live.cod_charge", value: String(Math.round(Math.max(0, order.total - order.paid) * pct * 100) / 100) });
    }
    else errors.push(`${name} price: ${price.message}`);
    break;
  }

  const fromPathao = values.some((v) => v.key.startsWith("order."));
  return { ok: fromPathao, message: errors.join(" · "), values };
}

/** Tries a page's SAVED v2 token: sign-in, then its Store ID, then a sample price. Books and changes nothing. */
export async function testPathaoV2(pageName: string): Promise<{ ok: boolean; lines: string[] }> {
  const s = await requireSession();
  if (!canAccess(s, "settings")) return { ok: false, lines: ["Not allowed."] };

  const stores = await pathaoV2Request(pageName, "GET", "/v2/stores");
  // status 0 = the request never got through (no token, rejected token, network).
  if (stores.status === 0 || stores.status === 401) return { ok: false, lines: [`✖ ${stores.message}`] };
  const lines = ["✔ Token accepted"];
  let ok = true;

  if (stores.ok) {
    const list = ((stores.json.data as { data?: { store_id?: number; store_name?: string }[] } | undefined)?.data ?? []);
    const mine = list.find((x) => Number(x.store_id) === stores.storeId);
    if (mine) lines.push(`✔ Store ID ${stores.storeId} belongs to this account (${mine.store_name ?? ""})`);
    else if (list.length) { ok = false; lines.push(`✖ Store ID ${stores.storeId || "(empty)"} is not in this account. Its stores: ${list.map((x) => `${x.store_id} ${x.store_name ?? ""}`).join(", ")}`); }
    else lines.push("– Pathao sent no store list");
  } else lines.push(`– Store ID not checked: ${stores.message}`);

  const price = await pathaoV2Request(pageName, "POST", "/v2/merchant/price-plan", (storeId: number) => ({
    store_id: storeId, item_type: 2, delivery_type: 48, item_weight: 0.5, recipient_address: "House 1, Road 4, Dhanmondi, Dhaka-1205",
  }));
  const d = (price.json.data ?? {}) as { final_price?: number; price?: number; discount?: number };
  if (price.ok) lines.push(`✔ Price by address works: sample Dhanmondi fee ৳${d.final_price ?? d.price ?? "?"}, discount ৳${d.discount ?? 0}`);
  else { ok = false; lines.push(`✖ Price: ${price.message}`); }
  return { ok, lines };
}
