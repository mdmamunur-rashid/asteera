import Link from "next/link";
import { and, desc, eq, gte, lte, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import PrintButton from "@/components/PrintButton";
import { getDefaultBrand } from "@/lib/settings";
import { fmt } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function DailySewingPage({
  searchParams,
}: {
  searchParams: Promise<{ supplierId?: string; from?: string; to?: string }>;
}) {
  const [{ supplierId = "", from = "", to = "" }, sups, brand] = await Promise.all([
    searchParams,
    db.select().from(schema.suppliers),
    getDefaultBrand(),
  ]);

  const filters: SQL[] = [];
  if (supplierId) filters.push(eq(schema.productionBatches.sewSupplierId, Number(supplierId)));
  if (from) filters.push(gte(schema.productionBatches.date, from));
  if (to) filters.push(lte(schema.productionBatches.date, to));

  const batches = await db
    .select()
    .from(schema.productionBatches)
    .where(filters.length > 0 ? and(...filters) : undefined)
    .orderBy(desc(schema.productionBatches.date), desc(schema.productionBatches.id))
    .limit(300);

  const supMap = new Map(sups.map((s) => [s.id, s]));
  const sewers = sups.filter((s) => s.type === "Sewing");
  const supOptions = sewers.length > 0 ? sewers : sups;
  const activeSup = supplierId ? supMap.get(Number(supplierId)) : undefined;

  const totalQty = batches.reduce((s, b) => s + Number(b.qty), 0);
  const totalAmount = batches.reduce((s, b) => s + Number(b.qty) * Number(b.sewUnitCost), 0);

  return (
    <>
      <div className="noprint" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Daily Sewing Production &amp; Supplier Memo</h2>
        <PrintButton />
      </div>

      <form className="toolbar noprint">
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
          Sewing Supplier:
          <select name="supplierId" defaultValue={supplierId}>
            <option value="">All Sewing Suppliers</option>
            {supOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
          From <input type="date" name="from" defaultValue={from} />
        </label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
          To <input type="date" name="to" defaultValue={to} />
        </label>
        <button className="btn secondary">Filter</button>
        {(supplierId || from || to) && <Link href="/production/daily-sewing" className="btn danger">Reset</Link>}
      </form>

      <div className="invoice" style={{ maxWidth: "100%" }}>
        <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "2px solid var(--primary)", paddingBottom: 10, marginBottom: 14 }}>
          <div>
            {brand.logoUrl && <img src={brand.logoUrl} alt={brand.name} style={{ maxHeight: 56, maxWidth: 180, objectFit: "contain" }} />}
            <h3 style={{ margin: "4px 0 0" }}>{brand.name} — Daily Sewing Memo</h3>
            {activeSup && <small><b>Supplier:</b> {activeSup.name} {activeSup.phone ? `(${activeSup.phone})` : ""}</small>}
          </div>
          <div style={{ textAlign: "right", fontSize: 13 }}>
            <b>Period:</b> {from || "Start"} to {to || "Today"}<br />
            <b>Batches:</b> {batches.length}
          </div>
        </div>

        <table className="invoice-table">
          <thead>
            <tr>
              <th>Batch</th>
              <th>Date</th>
              <th>SKU &amp; Item</th>
              <th>Sewing Supplier</th>
              <th>Qty</th>
              <th>Unit Cost (৳)</th>
              <th>Total Bill (৳)</th>
              <th>Received</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {batches.map((b) => (
              <tr key={b.id}>
                <td>#{b.id}</td>
                <td>{b.date}</td>
                <td><b>{b.sku}</b> {b.itemName ? `— ${b.itemName}` : ""}</td>
                <td>{b.sewSupplierId ? supMap.get(b.sewSupplierId)?.name ?? "—" : "—"}</td>
                <td>{fmt(b.qty)}</td>
                <td>৳ {fmt(b.sewUnitCost)}</td>
                <td><b>৳ {fmt(b.qty * b.sewUnitCost)}</b></td>
                <td>{fmt(b.sewReceivedQty)} {b.sewReceivedDate ? `(${b.sewReceivedDate})` : ""}</td>
                <td><span className={`badge ${b.sewStatus === "Done" ? "ok" : "warn"}`}>{b.sewStatus}</span></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4} style={{ textAlign: "right" }}><b>Grand Total</b></td>
              <td><b>{fmt(totalQty)}</b></td>
              <td />
              <td colSpan={3}><b>৳ {fmt(totalAmount)}</b></td>
            </tr>
          </tfoot>
        </table>
        {batches.length === 0 && <p>No sewing batches match this filter.</p>}

        <div className="sig-row">
          <div className="sig-box"><div className="sig-space" /><div className="sig-line">AUTHORIZED SIGNATURE</div></div>
          <div className="sig-box"><div className="sig-space" /><div className="sig-line">SUPPLIER SIGNATURE</div></div>
        </div>
      </div>
    </>
  );
}
