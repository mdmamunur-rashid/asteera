import { and, asc, eq, inArray, notInArray } from "drizzle-orm";
import { db, schema } from "@/db";

export type ReturnedRow = { sku: string; name: string; size: string; qty: number; orders: number; lastDate: string };

const splitList = (v: string | null | undefined) => String(v ?? "").split(/[,/]+/).map((x) => x.trim()).filter(Boolean);

/**
 * Returned quantity per SKU and size. Item SKUs carry no size, so the size comes from the order the item was sold on
 * (orders.size, one entry per product line). Sources:
 *  - every receive-return record (full or partial) — the quantities actually received back;
 *  - orders marked Returned that have no receive record yet — their full line quantities.
 * Never throws: the inventory page must still load if anything here fails.
 */
export async function getReturnedBySize(): Promise<ReturnedRow[]> {
  try {
    const returns = await db.select().from(schema.orderReturns);
    const withRecord = new Set(returns.map((r) => r.orderId));

    const unrecorded = await db
      .select({ id: schema.orders.id })
      .from(schema.orders)
      .where(withRecord.size ? and(eq(schema.orders.status, "Returned"), notInArray(schema.orders.id, [...withRecord])) : eq(schema.orders.status, "Returned"));
    const orderIds = [...new Set([...withRecord, ...unrecorded.map((o) => o.id)])];
    if (orderIds.length === 0) return [];

    const [orders, lines] = await Promise.all([
      db.select({ id: schema.orders.id, size: schema.orders.size, productSku: schema.orders.productSku, date: schema.orders.date })
        .from(schema.orders).where(inArray(schema.orders.id, orderIds)),
      db.select({ id: schema.orderLines.id, orderId: schema.orderLines.orderId, qty: schema.orderLines.qty, sku: schema.items.sku, name: schema.items.name })
        .from(schema.orderLines).innerJoin(schema.items, eq(schema.items.id, schema.orderLines.itemId))
        .where(inArray(schema.orderLines.orderId, orderIds)).orderBy(asc(schema.orderLines.id)),
    ]);
    const orderById = new Map(orders.map((o) => [o.id, o]));
    const linesByOrder = new Map<number, typeof lines>();
    for (const l of lines) (linesByOrder.get(l.orderId) ?? linesByOrder.set(l.orderId, []).get(l.orderId)!).push(l);
    const nameBySku = new Map(lines.map((l) => [l.sku.toLowerCase(), l.name]));

    const agg = new Map<string, ReturnedRow & { orderSet: Set<number> }>();
    const add = (sku: string, name: string, size: string, qty: number, orderId: number, date: string) => {
      if (!sku || !(qty > 0)) return;
      const key = `${sku.toLowerCase()}|${size}`;
      const row = agg.get(key) ?? { sku, name, size, qty: 0, orders: 0, lastDate: "", orderSet: new Set<number>() };
      row.qty += qty;
      row.orderSet.add(orderId);
      if (date > row.lastDate) row.lastDate = date;
      agg.set(key, row);
    };
    // The size for the n-th product line of an order: sizes are listed in line order ("54, 38"); one size applies to all.
    const sizeAt = (orderId: number, idx: number, lineCount: number) => {
      const o = orderById.get(orderId);
      const sizes = splitList(o?.size);
      return sizes[idx] ?? (lineCount <= 1 || sizes.length === 1 ? sizes[0] : "") ?? "";
    };

    for (const r of returns) {
      const o = orderById.get(r.orderId);
      const oLines = linesByOrder.get(r.orderId) ?? [];
      const skus = splitList(o?.productSku);
      const date = r.createdAt ? r.createdAt.toISOString().slice(0, 10) : (o?.date ?? "");
      let items: { lineId?: number; sku?: string; qty?: number }[] = [];
      try { items = JSON.parse(r.itemsJson); } catch { /* ignore */ }
      if (!Array.isArray(items)) items = [];
      for (const it of items) {
        const sku = String(it.sku ?? "").trim();
        let idx = it.lineId ? oLines.findIndex((l) => l.id === it.lineId) : -1;
        if (idx < 0) idx = skus.findIndex((s) => s.toLowerCase() === sku.toLowerCase());
        const size = sizeAt(r.orderId, Math.max(0, idx), Math.max(oLines.length, skus.length));
        add(sku, nameBySku.get(sku.toLowerCase()) ?? "", size, Number(it.qty) || 0, r.orderId, date);
      }
    }

    for (const u of unrecorded) {
      const o = orderById.get(u.id);
      const oLines = linesByOrder.get(u.id) ?? [];
      oLines.forEach((l, idx) => add(l.sku, l.name, sizeAt(u.id, idx, oLines.length), Number(l.qty) || 0, u.id, o?.date ?? ""));
    }

    return [...agg.values()]
      .map(({ orderSet, ...r }) => ({ ...r, orders: orderSet.size }))
      .sort((a, b) => a.sku.localeCompare(b.sku) || a.size.localeCompare(b.size, undefined, { numeric: true }));
  } catch {
    return [];
  }
}
