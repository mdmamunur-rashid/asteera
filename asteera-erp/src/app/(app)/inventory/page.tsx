import Link from "next/link";
import { like, or, asc } from "drizzle-orm";
import { db, schema } from "@/db";
import ProductImageInput from "@/components/ProductImageInput";
import SizeFields from "@/components/SizeFields";
import { getNoSizeSkus } from "@/lib/sku-size";
import { getStockMap } from "@/lib/queries";
import { getReturnedBySize } from "@/lib/returned-stock";
import { normalizeLogoUrl } from "@/lib/settings";
import { fmt } from "@/lib/util";
import { canSeeCost, getSession } from "@/lib/auth";
import { createItem, deleteItem, updateItemImage } from "./actions";

export const dynamic = "force-dynamic";

export default async function Inventory({ searchParams }: { searchParams: Promise<{ q?: string; view?: string; error?: string }> }) {
  const { q, view, error } = await searchParams;
  const showCost = canSeeCost(await getSession());
  const term = q ? `%${q}%` : null;
  const [items, stock, returned, noSize] = await Promise.all([
    db.select().from(schema.items)
      .where(term ? or(like(schema.items.sku, term), like(schema.items.name, term), like(schema.items.type, term)) : undefined)
      .orderBy(asc(schema.items.sku)).limit(500),
    getStockMap(),
    getReturnedBySize(),
    getNoSizeSkus(),
  ]);

  // Returned quantity per SKU (without size) and per SKU+size.
  const returnedBySku = new Map<string, { total: number; sizes: { size: string; qty: number }[] }>();
  for (const r of returned) {
    const k = r.sku.toLowerCase();
    const cur = returnedBySku.get(k) ?? { total: 0, sizes: [] };
    cur.total += r.qty;
    cur.sizes.push({ size: r.size, qty: r.qty });
    returnedBySku.set(k, cur);
  }
  const shownItems = view === "returned" ? items.filter((i) => returnedBySku.has(i.sku.toLowerCase())) : items;

  return (
    <>
      <h2>Inventory</h2>
      {error && <div className="err">{error}</div>}
      <details className="card">
        <summary><b>+ Add item</b></summary>
        <form action={createItem} className="form" style={{ marginTop: 12 }}>
          <label>SKU<input name="sku" required /></label>
          <label>Name<input name="name" required /></label>
          <SizeFields />
          <label>Type<input name="type" /></label>
          <label>Category<input name="category" /></label>
          {showCost && <label>Purchase price<input name="purchasePrice" type="number" step="any" /></label>}
          <label>Sale price (MRP)<input name="salePrice" type="number" step="any" /></label>
          <label>Reorder level<input name="reorderLevel" type="number" defaultValue={5} /></label>
          <div style={{ gridColumn: "1 / -1" }}>
            <small style={{ color: "var(--muted)", display: "block", marginBottom: 4 }}>Product Image (Upload or URL)</small>
            <ProductImageInput />
          </div>
          <button className="btn">Save</button>
        </form>
      </details>
      <div className="tabs">
        <Link href="/inventory/fabric" className="tab">🧵 Fabric calculation</Link>
        <Link href={`/inventory${q ? `?q=${encodeURIComponent(q)}` : ""}`} className={`tab ${view !== "returned" ? "active" : ""}`}>All items ({items.length})</Link>
        <Link href={`/inventory?view=returned${q ? `&q=${encodeURIComponent(q)}` : ""}`} className={`tab ${view === "returned" ? "active" : ""}`}>Returned items ({returnedBySku.size})</Link>
      </div>
      <form className="toolbar">{view && <input type="hidden" name="view" value={view} />}<input name="q" placeholder="Search SKU / name / type" defaultValue={q} /><button className="btn secondary">Search</button></form>
      <div className="card">
        <table>
          <thead><tr><th>Image</th><th>SKU</th><th>Name</th><th>Size</th>{showCost && <th>P.Price</th>}<th>S.Price</th><th>Purchased</th><th>Sold</th><th>Remaining</th><th>Returned (all sizes)</th><th>Reorder?</th><th /></tr></thead>
          <tbody>
            {shownItems.map((i) => {
              const s = stock.get(i.id) ?? { purchased: 0, sold: 0, remaining: 0 };
              const reorder = s.remaining <= i.reorderLevel;
              const imgUrl = normalizeLogoUrl(i.imageUrl);
              return (
                <tr key={i.id}>
                  <td>
                    <form action={updateItemImage} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <input type="hidden" name="id" value={i.id} />
                      <ProductImageInput initialUrl={imgUrl} compact />
                      <button className="btn secondary" style={{ padding: "4px 8px", fontSize: 11.5 }}>Save</button>
                    </form>
                  </td>
                  <td><Link href={`/inventory/${i.id}`}><b>{i.sku}</b></Link></td><td>{i.name}</td><td>{noSize.has(i.sku.trim().toLowerCase()) ? <span style={{ color: "var(--muted)" }}>No size</span> : i.size}</td>{showCost && <td>{fmt(i.purchasePrice)}</td>}<td>{fmt(i.salePrice)}</td>
                  <td>{fmt(s.purchased)}</td><td>{fmt(s.sold)}</td><td><b>{fmt(s.remaining)}</b></td>
                  <td>
                    {(() => {
                      const ret = returnedBySku.get(i.sku.toLowerCase());
                      if (!ret) return <span style={{ color: "var(--muted)" }}>—</span>;
                      return (
                        <>
                          <b>{fmt(ret.total)}</b>
                          <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 3 }}>
                            {ret.sizes.map((x) => <span key={x.size} className="badge warn" title="Returned quantity by size">{x.size || "no size"} × {x.qty}</span>)}
                          </div>
                        </>
                      );
                    })()}
                  </td>
                  <td><span className={`badge ${reorder ? "bad" : "ok"}`}>{reorder ? "Yes" : "No"}</span></td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <Link href={`/inventory/${i.id}`} className="btn secondary" style={{ padding: "4px 8px", fontSize: 11.5, marginRight: 6 }}>Edit</Link>
                    <form action={deleteItem} style={{ display: "inline" }}><input type="hidden" name="id" value={i.id} /><button className="link">Delete</button></form>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shownItems.length === 0 && <p>{view === "returned" ? "No returned items yet." : "No items."}</p>}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Returned stock — by size</h3>
        <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 0 }}>
          Our SKUs have no size, so each returned piece is listed with the size from its order. The SKU total above is the same stock without sizes.
        </p>
        {returned.length === 0 ? (
          <p style={{ color: "var(--muted)", margin: 0 }}>Nothing returned yet.</p>
        ) : (
          <table>
            <thead><tr><th>SKU</th><th>Name</th><th>Size</th><th>Returned qty</th><th>Orders</th><th>Last return</th></tr></thead>
            <tbody>
              {returned.map((r) => (
                <tr key={`${r.sku}|${r.size}`}>
                  <td><b>{r.sku}</b></td><td>{r.name}</td>
                  <td>{r.size ? <span className="badge info">{r.size}</span> : <span style={{ color: "var(--muted)" }}>no size</span>}</td>
                  <td><b>{r.qty}</b></td><td>{r.orders}</td><td>{r.lastDate || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
