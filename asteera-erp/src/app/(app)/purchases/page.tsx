import Link from "next/link";
import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { fmt } from "@/lib/util";
import { deletePurchase } from "./actions";

export const dynamic = "force-dynamic";

export default async function Purchases() {
  const rows = await db
    .select({
      id: schema.purchaseOrders.id, poNo: schema.purchaseOrders.poNo, date: schema.purchaseOrders.date,
      supplier: schema.suppliers.name, paid: schema.purchaseOrders.paid,
      total: sql<number>`COALESCE(SUM(${schema.purchaseLines.qty}*${schema.purchaseLines.unitCost}),0)`,
    })
    .from(schema.purchaseOrders)
    .leftJoin(schema.suppliers, eq(schema.suppliers.id, schema.purchaseOrders.supplierId))
    .leftJoin(schema.purchaseLines, eq(schema.purchaseLines.poId, schema.purchaseOrders.id))
    .groupBy(schema.purchaseOrders.id, schema.suppliers.name)
    .orderBy(desc(schema.purchaseOrders.id)).limit(200);

  // Quantity per SKU of each listed PO (sizes of one SKU are added together).
  const lines = rows.length
    ? await db
        .select({ poId: schema.purchaseLines.poId, sku: schema.items.sku, qty: schema.purchaseLines.qty })
        .from(schema.purchaseLines)
        .leftJoin(schema.items, eq(schema.items.id, schema.purchaseLines.itemId))
        .where(inArray(schema.purchaseLines.poId, rows.map((r) => r.id)))
        .orderBy(asc(schema.purchaseLines.id))
    : [];
  const summary = new Map<number, Map<string, number>>();
  for (const l of lines) {
    const skus = summary.get(l.poId) ?? new Map<string, number>();
    const sku = l.sku || "(deleted item)";
    skus.set(sku, (skus.get(sku) ?? 0) + Number(l.qty));
    summary.set(l.poId, skus);
  }

  return (
    <>
      <h2>Purchase orders</h2>
      <div className="toolbar"><Link className="btn" href="/purchases/new">+ New purchase order</Link></div>
      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>PO</th><th>Date</th><th>Supplier</th><th>Items</th><th>Total</th><th>Paid</th><th>Balance</th><th>Actions</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/purchases/${r.id}`}><b>{r.poNo}</b></Link></td>
                <td>{r.date}</td>
                <td>{r.supplier}</td>
                <td style={{ minWidth: 220 }}><ItemSummary skus={summary.get(r.id)} /></td>
                <td>৳ {fmt(r.total)}</td>
                <td>৳ {fmt(r.paid)}</td>
                <td><b>৳ {fmt(Number(r.total) - r.paid)}</b></td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <Link href={`/purchases/${r.id}`} className="btn secondary" style={{ padding: "4px 10px", fontSize: 12, marginRight: 6 }}>
                    Edit
                  </Link>
                  <form action={deletePurchase} style={{ display: "inline", margin: 0 }}>
                    <input type="hidden" name="id" value={r.id} />
                    <button className="link">Delete</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const SHOWN = 4;

function ItemSummary({ skus }: { skus?: Map<string, number> }) {
  if (!skus?.size) return <span style={{ color: "var(--muted)" }}>—</span>;
  const all = [...skus];
  const total = all.reduce((sum, [, q]) => sum + q, 0);
  const chip = ([sku, q]: [string, number]) => (
    <span key={sku} className="badge info" style={{ whiteSpace: "nowrap" }}>{sku} × {fmt(q)}</span>
  );
  const wrap = { display: "flex", flexWrap: "wrap", gap: 4, marginTop: 3 } as const;
  return (
    <div>
      <small><b>{fmt(total)} qty</b> · {all.length} SKU{all.length > 1 ? "s" : ""}</small>
      <div style={wrap}>{all.slice(0, SHOWN).map(chip)}</div>
      {all.length > SHOWN && (
        <details>
          <summary style={{ cursor: "pointer", fontSize: 12, color: "var(--muted)" }}>+{all.length - SHOWN} more</summary>
          <div style={wrap}>{all.slice(SHOWN).map(chip)}</div>
        </details>
      )}
    </div>
  );
}
