import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getBrandByName, getSettingsMap } from "./settings";
import { activeSteadfast, smsKeyKey, smsSenderKey } from "./courier-accounts";
import { IN_COURIER_STATUSES } from "./util";
import { getOrderLoc } from "./pathao-loc";
import { saveOrderCosts } from "./order-costs";
import { tracked } from "./edit-log";

function normalizeBdPhone(raw: string): string {
  let digits = String(raw || "").replace(/[^\d]/g, "");
  if (digits.startsWith("880")) digits = "0" + digits.slice(3);
  else if (digits.length === 10 && !digits.startsWith("0")) digits = "0" + digits;
  if (digits.length > 11) digits = digits.slice(-11);
  return digits;
}

export async function sendAsteeraSMS(phone: string, message: string, brandId = 0): Promise<{ ok: boolean; error?: string }> {
  const s = await getSettingsMap();
  if (s.sms_enabled === "false") return { ok: false, error: "SMS disabled" };
  const apiKey = s[smsKeyKey(brandId)] || s.sms_api_key || process.env.SMS_API_KEY || "";
  const sender = s[smsSenderKey(brandId)] || s.sms_sender || process.env.SMS_SENDER || "8809617171817";
  if (!apiKey || !phone || !message) return { ok: false, error: "SMS credentials or phone missing" };

  let msisdn = String(phone).replace(/[^\d]/g, "");
  if (!msisdn.startsWith("88")) msisdn = "88" + (msisdn.startsWith("0") ? msisdn : "0" + msisdn);

  const url = `https://api.automas.com.bd/smsapiv3?apikey=${encodeURIComponent(apiKey)}&sender=${encodeURIComponent(sender)}&msisdn=${encodeURIComponent(msisdn)}&smstext=${encodeURIComponent(message)}`;
  try {
    const res = await fetch(url);
    return { ok: res.ok };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "SMS fetch failed" };
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function safeJson<T>(res: Response): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    return {} as T;
  }
}

// Pathao access tokens last days; reuse one per merchant credentials instead of logging in for every order.
const pathaoTokens = new Map<string, { value: string; exp: number }>();
type PathaoToken = { ok: true; value: string } | { ok: false; message: string };

async function getPathaoToken(baseUrl: string, key: string, creds: Record<string, string>): Promise<PathaoToken> {
  const hit = pathaoTokens.get(key);
  if (hit && hit.exp > Date.now()) return { ok: true, value: hit.value };

  let message = "Failed to obtain Pathao token";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${baseUrl}/aladdin/api/v1/issue-token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(creds),
        signal: AbortSignal.timeout(20_000),
      });
      const json = await safeJson<{ access_token?: string; expires_in?: number; message?: string }>(res);
      if (res.ok && json.access_token) {
        const ttlSec = Math.min(Math.max((Number(json.expires_in) || 3600) - 300, 60), 6 * 3600);
        pathaoTokens.set(key, { value: json.access_token, exp: Date.now() + ttlSec * 1000 });
        return { ok: true, value: json.access_token };
      }
      message = json.message || message;
      if (res.status < 500 && res.status !== 429) break; // wrong credentials etc.: retrying will not help
    } catch (e) {
      message = e instanceof Error ? e.message : message;
    }
    await sleep(800);
  }
  return { ok: false, message };
}

// Retries only when Pathao REJECTED the request as rate-limited (429), so no duplicate consignment can be created.
// A timeout is never retried: the consignment may already exist on Pathao's side.
async function postPathaoOrder(baseUrl: string, token: string, body: string): Promise<Response> {
  let res: Response | undefined;
  for (let attempt = 1; attempt <= 3; attempt++) {
    res = await fetch(`${baseUrl}/aladdin/api/v1/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body,
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status !== 429) break;
    await sleep(1500 * attempt);
  }
  return res as Response;
}

export type PathaoCallResult = { ok: boolean; status: number; json: Record<string, any>; message: string; storeId: number }; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * Authenticated Pathao call (using the page's own merchant login, else the Settings default) for read-only / idempotent
 * requests: order info, location lists, price calculation. Refreshes the token once on 401 and backs off on 429.
 * Never use it to create orders.
 */
export async function pathaoRequest(pageName: string, method: "GET" | "POST", path: string, body?: unknown | ((storeId: number) => unknown)): Promise<PathaoCallResult> {
  const s = await getSettingsMap();
  const baseUrl = (s.pathao_base_url || "https://api-hermes.pathao.com").replace(/\/+$/, "");
  const brand = await getBrandByName(pageName);
  const clientId = brand.pathaoClientId || s.pathao_client_id || process.env.PATHAO_CLIENT_ID || "";
  const clientSecret = brand.pathaoClientSecret || s.pathao_client_secret || process.env.PATHAO_CLIENT_SECRET || "";
  const username = brand.pathaoUsername || s.pathao_username || process.env.PATHAO_USERNAME || "";
  const password = brand.pathaoPassword || s.pathao_password || process.env.PATHAO_PASSWORD || "";
  const storeId = Number(brand.pathaoStoreId || s.pathao_store_id || process.env.PATHAO_STORE_ID || 0);
  const fail = (message: string): PathaoCallResult => ({ ok: false, status: 0, json: {}, message, storeId });
  if (!clientId || !clientSecret || !username || !password) return fail("Pathao credentials missing in Settings.");

  const cacheKey = `${baseUrl}|${clientId}|${username}`;
  const creds = { client_id: clientId, client_secret: clientSecret, username, password, grant_type: "password" };
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const token = await getPathaoToken(baseUrl, cacheKey, creds);
      if (!token.ok) return fail(token.message);
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token.value}` },
        body: body === undefined ? undefined : JSON.stringify(typeof body === "function" ? (body as (id: number) => unknown)(storeId) : body),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status === 401) { pathaoTokens.delete(cacheKey); continue; }
      if (res.status === 429) { await sleep(1200 * (attempt + 1)); continue; }
      const json = await safeJson<Record<string, any>>(res); // eslint-disable-line @typescript-eslint/no-explicit-any
      return { ok: res.ok, status: res.status, json, message: String(json.message ?? (res.ok ? "ok" : `Pathao error (${res.status})`)), storeId };
    }
    return fail("Pathao rejected the request (unauthorised or rate-limited). Try again shortly.");
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Pathao request failed");
  }
}

export async function dispatchSteadfast(orderId: number): Promise<{ ok: boolean; message: string }> {
  const s = await getSettingsMap();
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };

  const brand = await getBrandByName(o.pageName);
  // The page's active Steadfast account wins; otherwise the fallback keys.
  const account = activeSteadfast(s, brand.id);
  const apiKey = account?.apiKey || s.steadfast_api_key || process.env.STEADFAST_API_KEY || "";
  const secretKey = account?.secretKey || s.steadfast_secret_key || process.env.STEADFAST_SECRET_KEY || "";
  if (!apiKey || !secretKey) return { ok: false, message: "Steadfast API credentials not configured in Settings." };

  const phone = normalizeBdPhone(o.phone);
  const cod = Math.max(0, Math.round(o.total - o.paid));
  const payload = {
    invoice: o.invoiceNo,
    recipient_name: o.customerName,
    recipient_phone: phone,
    recipient_address: o.address || "Dhaka",
    cod_amount: cod,
    note: o.note || "",
  };

  try {
    const res = await fetch("https://portal.packzy.com/api/v1/create_order", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Api-Key": apiKey, "Secret-Key": secretKey },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
    const json = (await res.json()) as { status?: number; consignment?: { consignment_id?: string | number }; message?: string };
    if (res.ok && json?.status === 200 && json?.consignment?.consignment_id) {
      const trackingNo = String(json.consignment.consignment_id);
      await tracked("Courier dispatch", "courier", [orderId], () => db.update(schema.orders).set({
        status: "In Courier",
        courier: "Steadfast",
        trackingNo,
        paymentMode: cod > 0 ? "COD" : "Paid",
      }).where(eq(schema.orders.id, orderId)));

      void sendAsteeraSMS(
        phone,
        `Dear ${o.customerName.toUpperCase()}!\nYour order has been shipped via Steadfast courier.\nTracking: ${trackingNo}\nAmount: ${cod}\nCall Center: ${brand.phone}\nThanks\n${brand.name}`,
        brand.id,
      ).catch(() => {});
      return { ok: true, message: `Steadfast consignment created: ${trackingNo}` };
    }
    return { ok: false, message: json?.message || `Steadfast error (${res.status})` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Steadfast request failed" };
  }
}

export async function dispatchPathao(orderId: number): Promise<{ ok: boolean; message: string }> {
  const s = await getSettingsMap();
  const baseUrl = (s.pathao_base_url || "https://api-hermes.pathao.com").replace(/\/+$/, "");

  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };

  const brand = await getBrandByName(o.pageName);
  // Per-brand (merchant) credentials win; fall back to the global Settings values.
  const clientId = brand.pathaoClientId || s.pathao_client_id || process.env.PATHAO_CLIENT_ID || "";
  const clientSecret = brand.pathaoClientSecret || s.pathao_client_secret || process.env.PATHAO_CLIENT_SECRET || "";
  const username = brand.pathaoUsername || s.pathao_username || process.env.PATHAO_USERNAME || "";
  const password = brand.pathaoPassword || s.pathao_password || process.env.PATHAO_PASSWORD || "";
  const storeId = Number(brand.pathaoStoreId || s.pathao_store_id || process.env.PATHAO_STORE_ID || 0);

  if (!clientId || !clientSecret || !username || !password || !storeId) {
    return { ok: false, message: "Pathao credentials or Store ID missing in Settings." };
  }

  const lines = await db
    .select({
      qty: schema.orderLines.qty,
      sku: schema.items.sku,
      name: schema.items.name,
      size: schema.items.size,
    })
    .from(schema.orderLines)
    .innerJoin(schema.items, eq(schema.items.id, schema.orderLines.itemId))
    .where(eq(schema.orderLines.orderId, orderId));

  const orderSizes = (o.size || "").split(/[,/]+/).map((x) => x.trim()).filter(Boolean);
  const lineQtySum = lines.reduce((sum, l) => sum + Number(l.qty || 0), 0);
  const sheetQtySum = (o.productQty || "")
    .split(/[,/]+/)
    .map((q) => Number(q.trim()) || 0)
    .reduce((a, b) => a + b, 0);
  const totalQty = Math.max(1, Math.round(lineQtySum > 0 ? lineQtySum : sheetQtySum));

  let itemDescription = "";
  if (lines.length > 0) {
    itemDescription = lines
      .map((l, idx) => {
        const sz = orderSizes[idx] || (lines.length === 1 ? orderSizes[0] : "") || l.size || "";
        return `${l.sku}${sz ? ` (Size: ${sz})` : ""} x${Math.round(Number(l.qty) || 1)}`;
      })
      .join(", ");
  } else if ((o.productSku || "").trim()) {
    const skus = o.productSku.split(/[,/]+/).map((x) => x.trim()).filter(Boolean);
    const qtys = (o.productQty || "").split(/[,/]+/).map((q) => Math.max(1, Number(q.trim()) || 1));
    itemDescription = skus
      .map((sk, idx) => {
        const sz = orderSizes[idx] || orderSizes[0] || "";
        const q = skus.length === 1 ? (qtys[0] || 1) : (qtys.length === skus.length ? qtys[idx] : 1);
        return `${sk}${sz ? ` (Size: ${sz})` : ""} x${q}`;
      })
      .join(", ");
  } else if ((o.productNameList || "").trim()) {
    itemDescription = `${o.productNameList.trim()}${o.size ? ` (Size: ${o.size.trim()})` : ""}`;
  }
  const specialInstruction = (o.note || "").trim();
  const phone = normalizeBdPhone(o.phone);
  const cod = Math.max(0, Math.round(o.total - o.paid));

  try {
    const cacheKey = `${baseUrl}|${clientId}|${username}`;
    const creds = { client_id: clientId, client_secret: clientSecret, username, password, grant_type: "password" };
    // Saved Pathao delivery location (city/zone/area) for this order, if one was chosen on the order page.
    const loc = await getOrderLoc(orderId).catch(() => null);
    const orderBody = JSON.stringify({
      ...(loc ? { recipient_city: loc.cityId, recipient_zone: loc.zoneId, ...(loc.areaId ? { recipient_area: loc.areaId } : {}) } : {}),
      store_id: storeId,
      merchant_order_id: o.invoiceNo,
      recipient_name: o.customerName,
      recipient_phone: phone,
      recipient_address: o.address || "Dhaka",
      delivery_type: 48,
      item_type: 2,
      item_quantity: totalQty,
      item_weight: 0.5,
      amount_to_collect: cod,
      item_description: itemDescription.slice(0, 250),
      special_instruction: specialInstruction.slice(0, 250),
    });

    let token = await getPathaoToken(baseUrl, cacheKey, creds);
    if (!token.ok) return { ok: false, message: token.message };

    let orderRes = await postPathaoOrder(baseUrl, token.value, orderBody);
    if (orderRes.status === 401) {
      // Cached token expired or was revoked. A 401 means the order was NOT created, so retrying with a fresh token is safe.
      pathaoTokens.delete(cacheKey);
      token = await getPathaoToken(baseUrl, cacheKey, creds);
      if (!token.ok) return { ok: false, message: token.message };
      orderRes = await postPathaoOrder(baseUrl, token.value, orderBody);
    }
    const orderJson = await safeJson<{ data?: { consignment_id?: string; delivery_fee?: number }; message?: string }>(orderRes);
    if (orderRes.ok && orderJson?.data?.consignment_id) {
      const trackingNo = String(orderJson.data.consignment_id);
      await tracked("Courier dispatch", "courier", [orderId], () => db.update(schema.orders).set({
        status: "In Courier",
        courier: "Pathao",
        trackingNo,
        paymentMode: cod > 0 ? "COD" : "Paid",
      }).where(eq(schema.orders.id, orderId)));

      // Pathao returns its delivery fee for this parcel: keep it as a reference value (the COD charge is added by the webhooks).
      const fee = Number(orderJson.data.delivery_fee) || 0;
      if (fee > 0) await saveOrderCosts([{ id: orderId, deliveryFee: fee, feeEstimated: false }]).catch(() => {});

      // Do not make the batch wait for the SMS gateway; failures are non-critical.
      void sendAsteeraSMS(
        phone,
        `Dear ${o.customerName.toUpperCase()}!\nYour order has been shipped via Pathao courier.\nTracking: ${trackingNo}\nAmount: ${cod}\nCall Center: ${brand.phone}\nThanks\n${brand.name}`,
        brand.id,
      ).catch(() => {});
      return { ok: true, message: `Pathao consignment created: ${trackingNo}` };
    }
    return { ok: false, message: orderJson?.message || `Pathao order error (${orderRes.status})` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Pathao request failed" };
  }
}

/**
 * Dispatch many orders in one go. Both couriers rate-limit order creation (the old Apps Script slept 500ms between
 * orders for Pathao and for Steadfast), so orders are sent one at a time with the same pause.
 * Results keep the input order; one failing order never stops the others. Orders that are already
 * "In Courier" with a tracking number are skipped so a stale page or a retried chunk cannot create duplicates.
 */
export async function dispatchMany(
  courier: "Pathao" | "Steadfast",
  ids: number[],
  concurrency = 1,
): Promise<{ okCount: number; skipped: number; errors: string[] }> {
  const results: { id: number; ok: boolean; skipped?: boolean; message: string }[] = new Array(ids.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= ids.length) return;
      const id = ids[i];
      try {
        const [cur] = await db
          .select({ status: schema.orders.status, trackingNo: schema.orders.trackingNo })
          .from(schema.orders)
          .where(eq(schema.orders.id, id))
          .limit(1);
        if (cur && IN_COURIER_STATUSES.includes(cur.status) && (cur.trackingNo || "").trim()) {
          results[i] = { id, ok: false, skipped: true, message: `already in courier (${cur.trackingNo})` };
          continue;
        }
        const r = courier === "Steadfast" ? await dispatchSteadfast(id) : await dispatchPathao(id);
        results[i] = { id, ...r };
      } catch (e) {
        results[i] = { id, ok: false, message: e instanceof Error ? e.message : "Dispatch failed" };
      }
      await sleep(500);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, worker));
  return {
    okCount: results.filter((r) => r.ok).length,
    skipped: results.filter((r) => r.skipped).length,
    errors: results.filter((r) => !r.ok && !r.skipped).map((r) => `#${r.id}: ${r.message}`),
  };
}
