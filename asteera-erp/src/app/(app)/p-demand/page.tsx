import Link from "next/link";
import { and, eq, inArray, notInArray, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { getStockMap } from "@/lib/queries";
import { getBrandings } from "@/lib/settings";
import { fmt, ORDER_STATUSES } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function ProductDemandPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; brand?: string; view?: string }>;
}) {
  const [{ status = "", brand = "", view = "summary" }, items, stock, brands] = await Promise.all([
    searchParams,
    db.select().from(schema.items),
    getStockMap(),
    getBrandings(),
  ]);

  const brandNames = Array.from(new Set([...brands.map((b) => b.name), "Asteera", "Hayabin", "Website"]));

  const filters: SQL[] = [];
  if (status && status !== "ALL") {
    filters.push(eq(schema.orders.status, status));
  } else if (!status) {
    filters.push(notInArray(schema.orders.status, ["Delivered", "Cancelled", "Returned"]));
  }
  if (brand) {
    filters.push(eq(schema.orders.pageName, brand));
  }

  const orders = await db
    .select({
      id: schema.orders.id,
      productSku: schema.orders.productSku,
      productQty: schema.orders.productQty,
      size: schema.orders.size,
    })
    .from(schema.orders)
    .where(filters.length > 0 ? and(...filters) : undefined);

  const orderIds = orders.map((o) => o.id);
  const activeLines = orderIds.length > 0
    ? await db
        .select({
          orderId: schema.orderLines.orderId,
          itemId: schema.orderLines.itemId,
          qty: schema.orderLines.qty,
        })
        .from(schema.orderLines)
        .where(inArray(schema.orderLines.orderId, orderIds))
    : [];

  const itemById = new Map(items.map((i) => [i.id, i]));
  const itemBySku = new Map(items.map((i) => [i.sku.trim().toLowerCase(), i]));
  const linesByOrderId = new Map<number, typeof activeLines>();
  for (const l of activeLines) {
    const arr = linesByOrderId.get(l.orderId) ?? [];
    arr.push(l);
    linesByOrderId.set(l.orderId, arr);
  }

  type SkuSizeRow = {
    itemId: number | null;
    sku: string;
    name: string;
    size: string;
    qty: number;
  };
  const demandByItemId = new Map<number, number>();
  const skuSizeMap = new Map<string, SkuSizeRow>();

  const addSkuSize = (itemId: number | null, sku: string, name: string, rawSize: string, qty: number) => {
    if (qty <= 0) return;
    const cleanSku = sku.trim() || "Unknown";
    const cleanSize = rawSize.trim() || "—";
    const k = `${cleanSku.toLowerCase()}||${cleanSize.toLowerCase()}`;
    const cur = skuSizeMap.get(k) ?? { itemId, sku: cleanSku, name: name || cleanSku, size: cleanSize, qty: 0 };
    cur.qty += qty;
    skuSizeMap.set(k, cur);
  };

  for (const o of orders) {
    const oLines = linesByOrderId.get(o.id);
    const orderSizes = o.size.split(/[,/]+/).map((s) => s.trim()).filter(Boolean);

    if (oLines && oLines.length > 0) {
      oLines.forEach((l, idx) => {
        const q = Number(l.qty) || 0;
        if (q <= 0) return;
        demandByItemId.set(l.itemId, (demandByItemId.get(l.itemId) ?? 0) + q);
        const it = itemById.get(l.itemId);
        const sz = orderSizes[idx] || (oLines.length === 1 ? orderSizes[0] : "") || it?.size || "";
        addSkuSize(it?.id ?? l.itemId, it?.sku ?? `#${l.itemId}`, it?.name ?? "", sz, q);
      });
    } else if (o.productSku.trim()) {
      // Fallback for sheet-only orders without order_lines
      const skus = o.productSku.split(/[,/]+/).map((s) => s.trim()).filter(Boolean);
      const qtys = o.productQty.split(/[,/]+/).map((q) => Math.max(0, Number(q.trim()) || 1));
      skus.forEach((sk, idx) => {
        const q = qtys[idx] ?? qtys[0] ?? 1;
        const it = itemBySku.get(sk.toLowerCase());
        const sz = orderSizes[idx] || orderSizes[0] || it?.size || "";
        if (it) demandByItemId.set(it.id, (demandByItemId.get(it.id) ?? 0) + q);
        addSkuSize(it?.id ?? null, it?.sku ?? sk, it?.name ?? sk, sz, q);
      });
    }
  }

  const rows = Array.from(skuSizeMap.values())
    .map((r) => {
      const totalSkuDemand = r.itemId ? (demandByItemId.get(r.itemId) ?? r.qty) : r.qty;
      const remaining = r.itemId ? (stock.get(r.itemId)?.remaining ?? 0) : 0;
      const shortfall = Math.max(0, totalSkuDemand - remaining);
      return { ...r, demand: r.qty, remaining, shortfall };
    })
    .sort((a, b) => a.sku.localeCompare(b.sku) || a.size.localeCompare(b.size, undefined, { numeric: true }));

  const summaryRows = rows;

  const buildHref = (nextView: string) => {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    if (brand) p.set("brand", brand);
    p.set("view", nextView);
    return `/p-demand?${p.toString()}`;
  };

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ margin: 0 }}>P. Demand (Product Demand Summary)</h2>
        <div className="tabs" style={{ marginBottom: 0 }}>
          <Link href={buildHref("summary")} className={`tab ${view !== "sku-size" ? "active" : ""}`}>Demand vs Stock</Link>
          <Link href={buildHref("sku-size")} className={`tab ${view === "sku-size" ? "active" : ""}`}>Summary (SKU / Size / Qty)</Link>
        </div>
      </div>

      <form className="toolbar" style={{ marginTop: 10 }}>
        <input type="hidden" name="view" value={view} />
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
          Order Status:
          <select name="status" defaultValue={status}>
            <option value="">All Pending (excl. Delivered/Cancelled/Returned)</option>
            <option value="ALL">All Statuses</option>
            {ORDER_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
          Brand / Page:
          <select name="brand" defaultValue={brand}>
            <option value="">All Brands / Pages</option>
            {brandNames.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        <button className="btn">Filter</button>
        {(status || brand) && (
          <Link href={`/p-demand?view=${encodeURIComponent(view)}`} className="btn danger">Reset</Link>
        )}
      </form>

      {view === "sku-size" ? (
        <div className="card">
          <table>
            <thead>
              <tr><th>SKU</th><th>SIZE</th><th>QTY</th></tr>
            </thead>
            <tbody>
              {summaryRows.map((r, i) => (
                <tr key={i}>
                  <td><b>{r.sku}</b></td>
                  <td>{r.size}</td>
                  <td><b>{fmt(r.qty)}</b></td>
                </tr>
              ))}
            </tbody>
            {summaryRows.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={2} style={{ textAlign: "right" }}><b>Total Qty</b></td>
                  <td><b>{fmt(summaryRows.reduce((s, r) => s + r.qty, 0))}</b></td>
                </tr>
              </tfoot>
            )}
          </table>
          {summaryRows.length === 0 && <p>No matching demand for this filter.</p>}
        </div>
      ) : (
        <div className="card">
          <table>
            <thead><tr><th>SKU</th><th>Product</th><th>Size</th><th>Order Demand</th><th>Stock Remaining</th><th>Production / Purchase Need</th></tr></thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={`${r.sku}-${r.size}-${idx}`}>
                  <td><b>{r.sku}</b></td><td>{r.name}</td><td><span className="badge info">{r.size}</span></td>
                  <td><b>{fmt(r.demand)}</b></td><td>{fmt(r.remaining)}</td>
                  <td><span className={`badge ${r.shortfall > 0 ? "bad" : "ok"}`}>{r.shortfall > 0 ? `Need ${fmt(r.shortfall)}` : "Covered"}</span></td>
                </tr>
              ))}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={3} style={{ textAlign: "right" }}><b>Total Demand Qty</b></td>
                  <td><b>{fmt(rows.reduce((s, r) => s + r.demand, 0))}</b></td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
          {rows.length === 0 && <p>No pending demand for this filter.</p>}
        </div>
      )}
    </>
  );
}
