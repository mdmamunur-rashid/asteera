import Link from "next/link";
import { desc, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { fmt } from "@/lib/util";
import { getCostMap } from "@/lib/order-costs";
import DateField from "@/components/DateField";
import { receiveReturnOrder, saveReturnCourierCostAction, saveReturnDateAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function ReturnOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; ok?: string; error?: string }>;
}) {
  const { filter = "all", ok, error } = await searchParams;

  const [orders, returns, costMap] = await Promise.all([
    db
      .select()
      .from(schema.orders)
      .where(inArray(schema.orders.status, ["Returned", "Partial Delivery"]))
      .orderBy(desc(schema.orders.id))
      .limit(300),
    db.select().from(schema.orderReturns).orderBy(desc(schema.orderReturns.id)),
    getCostMap(),
  ]);

  // Today in Bangladesh (UTC+6), the default receive date.
  const todayBd = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);

  const returnByOrderId = new Map<number, (typeof returns)[number]>();
  for (const r of returns) {
    if (!returnByOrderId.has(r.orderId)) returnByOrderId.set(r.orderId, r);
  }

  const rows = orders
    .map((o) => {
      const rec = returnByOrderId.get(o.id);
      let recSku = o.productSku;
      let recQty = o.productQty || "1";
      if (rec) {
        try {
          const parsed = JSON.parse(rec.itemsJson) as { sku?: string; qty?: number }[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            recSku = parsed.map((p) => p.sku).filter(Boolean).join(", ") || o.productSku;
            recQty = String(parsed.reduce((s, p) => s + (Number(p.qty) || 0), 0));
          }
        } catch {
          // ignore
        }
      }
      return {
        ...o,
        received: Boolean(rec),
        recId: rec?.id ?? 0,
        recType: rec?.returnType ?? (o.status === "Partial Delivery" ? "Partial" : "Full"),
        recSku,
        recQty,
        recAt: rec?.createdAt ? rec.createdAt.toISOString().slice(0, 10) : "",
      };
    })
    .filter((r) => {
      if (filter === "pending") return !r.received;
      if (filter === "received") return r.received;
      return true;
    });

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ margin: 0 }}>Return Orders &amp; Warehouse Receive</h2>
        <div className="tabs" style={{ marginBottom: 0 }}>
          <Link href="/courier/returns?filter=all" className={`tab ${filter === "all" ? "active" : ""}`}>All</Link>
          <Link href="/courier/returns?filter=pending" className={`tab ${filter === "pending" ? "active" : ""}`}>Pending Receive</Link>
          <Link href="/courier/returns?filter=received" className={`tab ${filter === "received" ? "active" : ""}`}>Received</Link>
        </div>
      </div>

      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead>
            <tr>
              <th>Invoice #</th>
              <th>Courier / Tracking</th>
              <th>Customer</th>
              <th>Order Status</th>
              <th>Return SKU</th>
              <th>Receive Qty</th>
              <th>Return Type</th>
              <th>Return Cost</th>
              <th>Receive Status</th>
              <th>Receive Date</th>
              <th>Courier Cost</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={11} style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>
                  No returned or partial delivery orders found.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/sales/${r.id}`}><b>{r.invoiceNo}</b></Link><br />
                  <small style={{ color: "var(--muted)" }}>{r.date} · ৳{fmt(r.total)}</small>
                </td>
                <td>
                  <b>{r.courier || "—"}</b><br />
                  <small>{r.trackingNo || "—"}</small>
                </td>
                <td>
                  <b>{r.customerName}</b><br />
                  <small>{r.phone}</small>
                </td>
                <td><span className={`badge ${r.status === "Returned" ? "bad" : "warn"}`}>{r.status}</span></td>
                {r.received ? (
                  <>
                    <td><b>{r.recSku || "—"}</b></td>
                    <td>{r.recQty}</td>
                    <td>{r.recType}</td>
                    <td>৳ {fmt(r.returnCost)}</td>
                    <td><span className="badge ok">Received</span></td>
                    <td>
                      <form action={saveReturnDateAction} style={{ display: "flex", gap: 4, alignItems: "center", margin: 0 }}>
                        <input type="hidden" name="returnId" value={r.recId} />
                        <DateField key={r.recAt} name="receiveDate" defaultValue={r.recAt} max={todayBd} />
                        <button className="btn secondary" style={{ padding: "4px 8px", fontSize: 12 }}>Save</button>
                      </form>
                    </td>
                  </>
                ) : (
                  <>
                  <td colSpan={5}>
                    <form id={`receive-${r.id}`} action={receiveReturnOrder} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", margin: 0 }}>
                      <input type="hidden" name="id" value={r.id} />
                      <input name="returnSku" defaultValue={r.productSku} placeholder="Return SKU" style={{ width: 110, padding: "4px 6px", fontSize: 12 }} />
                      <input name="receiveQty" type="number" step="any" min={0} defaultValue={Number(r.productQty) || 1} placeholder="Qty" style={{ width: 64, padding: "4px 6px", fontSize: 12 }} />
                      <select name="returnType" defaultValue={r.status === "Partial Delivery" ? "Partial" : "Full"} style={{ padding: "4px 6px", fontSize: 12 }}>
                        <option value="Full">Full</option>
                        <option value="Partial">Partial</option>
                      </select>
                      <input name="returnCost" type="number" step="any" min={0} defaultValue={r.returnCost} placeholder="Cost" style={{ width: 70, padding: "4px 6px", fontSize: 12 }} />
                      <button className="btn" style={{ padding: "5px 10px", fontSize: 12 }}>Receive</button>
                    </form>
                  </td>
                  <td>
                    <DateField form={`receive-${r.id}`} name="receiveDate" defaultValue={todayBd} max={todayBd} />
                  </td>
                  </>
                )}
                <td style={{ minWidth: 170 }}>
                  <small style={{ color: "var(--muted)" }}>Delivery: ৳ {fmt(costMap.get(r.id)?.courier ?? 0)}</small>
                  <form action={saveReturnCourierCostAction} style={{ display: "flex", gap: 4, alignItems: "center", margin: "3px 0 0" }}>
                    <input type="hidden" name="id" value={r.id} />
                    <input name="returnCourierCost" type="number" step="any" min={0} defaultValue={costMap.get(r.id)?.ret ?? 0} title={r.status === "Partial Delivery" ? "Courier cost of the partial return" : "Courier cost of the return"} style={{ width: 70, padding: "4px 6px", fontSize: 12 }} />
                    <button className="btn secondary" style={{ padding: "4px 8px", fontSize: 12 }}>Save</button>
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
