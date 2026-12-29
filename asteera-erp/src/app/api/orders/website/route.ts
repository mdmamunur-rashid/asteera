import { NextResponse, type NextRequest } from "next/server";
import { and, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { detectDistrict } from "@/lib/bd-districts";
import { webKeyKey } from "@/lib/courier-accounts";
import { getBrandings, getSettingsMap } from "@/lib/settings";
import { today } from "@/lib/util";

type IncomingItem = {
  sku?: string;
  name?: string;
  size?: string;
  qty?: number | string;
  price?: number | string;
};

type IncomingOrder = Record<string, unknown>;

function pickStr(obj: IncomingOrder, ...keys: string[]): string {
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && String(v).trim() !== "") return String(v).trim();
  }
  return "";
}

function pickNum(obj: IncomingOrder, ...keys: string[]): number | null {
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && String(v).trim() !== "" && Number.isFinite(Number(v))) {
      return Number(v);
    }
  }
  return null;
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    endpoint: "/api/orders/website",
    method: "POST",
    note: "Send a single order object or { orders: [...] } (or JSON array) with optional x-api-key header.",
  });
}

export async function POST(req: NextRequest) {
  const s = await getSettingsMap();
  const sharedKey = (s.website_api_key || process.env.WEBSITE_API_KEY || "").trim();
  // Keys of existing pages only, so deleting a page also retires its key.
  const pageKeys = (await getBrandings())
    .map((b) => ({ name: b.name, key: (s[webKeyKey(b.id)] ?? "").trim() }))
    .filter((p) => p.key);
  let keyPage = ""; // the page whose own key was used
  if (sharedKey || pageKeys.length) {
    const authHeader = req.headers.get("authorization") || "";
    const bearer = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
    const provided = req.headers.get("x-api-key")?.trim() || bearer || req.nextUrl.searchParams.get("api_key")?.trim() || "";
    keyPage = pageKeys.find((p) => p.key === provided)?.name ?? "";
    if (!keyPage && !(sharedKey && provided === sharedKey)) {
      return NextResponse.json({ ok: false, error: "Unauthorized: invalid API key" }, { status: 401 });
    }
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const rawList: IncomingOrder[] = Array.isArray(body)
    ? (body as IncomingOrder[])
    : body && typeof body === "object" && Array.isArray((body as { orders?: unknown }).orders)
      ? ((body as { orders: IncomingOrder[] }).orders)
      : body && typeof body === "object"
        ? [body as IncomingOrder]
        : [];

  if (rawList.length === 0) {
    return NextResponse.json({ ok: false, error: "No orders provided" }, { status: 400 });
  }

  const allItems = await db.select().from(schema.items);
  const itemBySku = new Map(allItems.map((i) => [i.sku.trim().toLowerCase(), i]));

  const datePrefix = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const [cntRow] = await db
    .select({ c: sql<number>`COUNT(*)` })
    .from(schema.orders)
    .where(and(sql`${schema.orders.invoiceNo} LIKE ${datePrefix + "-%"}`));
  let seq = Number(cntRow?.c ?? 0);

  const created: { id: number; invoiceNo: string; websiteOrderNo: string; pageName: string }[] = [];

  await db.transaction(async (tx) => {
    for (const raw of rawList) {
      const customerName = pickStr(raw, "customerName", "customer_name", "name", "billing_name") || "Website Customer";
      const phone = pickStr(raw, "phone", "customer_phone", "billing_phone", "mobile");
      const address = pickStr(raw, "address", "customer_address", "billing_address", "shipping_address");
      // Some shops send their own district ID (e.g. "1"): only a value with letters is a name.
      const sent = [pickStr(raw, "district"), pickStr(raw, "city")].find((v) => /\p{L}/u.test(v)) ?? "";
      const district = sent || detectDistrict(address);
      const rawOrigin = req.headers.get("origin") || req.headers.get("referer") || "";
      let originSite = "";
      try {
        if (rawOrigin) {
          const host = new URL(rawOrigin).hostname.replace(/^www\./i, "").split(".")[0] ?? "";
          if (host) originSite = host.charAt(0).toUpperCase() + host.slice(1);
        }
      } catch { /* ignore invalid origin */ }
      const pageName = keyPage || pickStr(raw, "pageName", "page_name", "website", "site", "store", "source") || originSite || "Website";
      const websiteOrderNo = pickStr(raw, "websiteOrderNo", "website_order_no", "order_no", "order_number", "order_id", "id");
      const rawDate = pickStr(raw, "date", "order_date", "created_at").slice(0, 10);
      const orderDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : today();
      const note = pickStr(raw, "note", "customer_note", "notes");

      const itemsArr = Array.isArray(raw.items)
        ? (raw.items as IncomingItem[])
        : Array.isArray(raw.line_items)
          ? (raw.line_items as IncomingItem[])
          : [];

      let productSku = pickStr(raw, "productSku", "product_sku", "sku");
      let productNameList = pickStr(raw, "productNameList", "product_name_list", "product_name", "products");
      let productQty = pickStr(raw, "productQty", "product_qty", "qty", "quantity");
      let size = pickStr(raw, "size");

      const matchedLines: { itemId: number; qty: number; price: number }[] = [];
      let itemsSubtotal = 0;

      if (itemsArr.length > 0) {
        const skus: string[] = [];
        const names: string[] = [];
        const qtys: string[] = [];
        const sizes: string[] = [];
        for (const it of itemsArr) {
          const sSku = String(it.sku ?? "").trim();
          const sName = String(it.name ?? "").trim();
          const sSize = String(it.size ?? "").trim();
          const qVal = Math.max(1, Number(it.qty) || 1);
          const catalogItem = sSku ? itemBySku.get(sSku.toLowerCase()) : undefined;
          const pVal = it.price !== undefined && it.price !== "" && Number.isFinite(Number(it.price))
            ? Number(it.price)
            : (catalogItem?.salePrice ?? 0);

          if (sSku) skus.push(sSku);
          if (sName || catalogItem?.name) names.push(sName || catalogItem!.name);
          qtys.push(String(qVal));
          if (sSize || catalogItem?.size) sizes.push(sSize || catalogItem!.size);
          itemsSubtotal += qVal * pVal;
          if (catalogItem) {
            matchedLines.push({ itemId: catalogItem.id, qty: qVal, price: pVal });
          }
        }
        if (!productSku) productSku = skus.join(", ");
        if (!productNameList) productNameList = names.join(" / ");
        if (!productQty) productQty = qtys.join(", ");
        if (!size) size = sizes.join(" / ");
      } else if (productSku) {
        const skuParts = productSku.split(/[,/]+/).map((x) => x.trim()).filter(Boolean);
        const qtyParts = productQty.split(/[,/]+/).map((x) => Math.max(1, Number(x.trim()) || 1));
        skuParts.forEach((sk, idx) => {
          const catalogItem = itemBySku.get(sk.toLowerCase());
          const qVal = qtyParts[idx] ?? qtyParts[0] ?? 1;
          if (catalogItem) {
            itemsSubtotal += qVal * catalogItem.salePrice;
            matchedLines.push({ itemId: catalogItem.id, qty: qVal, price: catalogItem.salePrice });
          }
        });
      }

      const explicitDelivery = pickNum(raw, "deliveryCharge", "delivery_charge", "shipping_total", "delivery");
      const deliveryCharge = explicitDelivery !== null
        ? explicitDelivery
        : district
          ? (district.toLowerCase().includes("dhaka") ? 70 : 130)
          : 0;
      const discount = pickNum(raw, "discount", "discount_total") ?? 0;
      const explicitTotal = pickNum(raw, "total", "order_total", "grand_total");
      const total = explicitTotal !== null ? explicitTotal : Math.max(0, itemsSubtotal + deliveryCharge - discount);
      const paid = pickNum(raw, "paid", "advance", "prepaid") ?? 0;
      const rawPay = pickStr(raw, "paymentMode", "payment_mode", "payment_method").toLowerCase();
      const paymentMode = rawPay === "paid" || rawPay === "prepaid" || (total > 0 && paid >= total) ? "Paid" : "COD";

      const invoiceNo = ""; // No invoice number until Generate Bill in Order Sheet

      const [inserted] = await tx.insert(schema.orders).values({
        invoiceNo,
        websiteOrderNo,
        initiateBy: "Website",
        pageName,
        date: orderDate,
        customerName,
        phone,
        address,
        district,
        productSku,
        productNameList,
        productQty,
        size,
        status: "", // Goes directly to Order Sheet with blank status and no invoice number
        paymentMode,
        deliveryCharge,
        discount,
        total,
        paid,
        note,
      }).returning({ id: schema.orders.id });

      if (matchedLines.length > 0) {
        await tx.insert(schema.orderLines).values(
          matchedLines.map((l) => ({ orderId: inserted.id, itemId: l.itemId, qty: l.qty, price: l.price })),
        );
      }
      created.push({ id: inserted.id, invoiceNo, websiteOrderNo, pageName });
    }
  });

  return NextResponse.json({ ok: true, count: created.length, orders: created }, { status: 201 });
}
