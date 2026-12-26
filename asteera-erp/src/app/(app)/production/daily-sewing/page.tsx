import Link from "next/link";
import { and, desc, eq, gte, lte, or, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import PrintButton from "@/components/PrintButton";
import WorkTabs from "@/components/WorkTabs";
import { getWorkers, getWorks } from "@/lib/production-works";
import { getDefaultBrand } from "@/lib/settings";
import { fmt } from "@/lib/util";
import { workName, workRows, workTypes } from "@/lib/work-rows";

export const dynamic = "force-dynamic";

export default async function DailyProductionPage({
  searchParams,
}: {
  searchParams: Promise<{ work?: string; supplierId?: string; from?: string; to?: string }>;
}) {
  const [{ work: rawWork = "", supplierId = "", from = "", to = "" }, sups, brand, works, workers] = await Promise.all([
    searchParams,
    db.select().from(schema.suppliers),
    getDefaultBrand(),
    getWorks(),
    getWorkers(),
  ]);
  const work = workName(rawWork);
  const supId = Number(supplierId) || 0;

  const filters: SQL[] = [];
  if (supId) filters.push(or(eq(schema.productionBatches.sewSupplierId, supId), eq(schema.productionBatches.printSupplierId, supId))!);
  if (from) filters.push(gte(schema.productionBatches.date, from));
  if (to) filters.push(lte(schema.productionBatches.date, to));

  const batches = await db
    .select()
    .from(schema.productionBatches)
    .where(filters.length > 0 ? and(...filters) : undefined)
    .orderBy(desc(schema.productionBatches.date), desc(schema.productionBatches.id))
    .limit(300);

  const rows = workRows(batches, works.filter((w) => (!from || w.date >= from) && (!to || w.date <= to)), workers)
    .filter((r) => (!work || r.type === work) && (!supId || r.supplierId === supId));

  const supMap = new Map(sups.map((s) => [s.id, s]));
  const supType = work === "Sewing" ? "Sewing" : work === "Printing" ? "Printing" : "";
  const typed = sups.filter((s) => s.type === supType);
  const supOptions = typed.length > 0 ? typed : sups;
  const activeSup = supId ? supMap.get(supId) : undefined;

  const totalQty = rows.reduce((s, r) => s + Number(r.qty), 0);
  const totalAmount = rows.reduce((s, r) => s + r.amount, 0);

  return (
    <>
      <div className="noprint" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Daily Production Summary &amp; Supplier Memo</h2>
        <PrintButton />
      </div>

      <WorkTabs types={workTypes(works)} active={work} path="/production/daily-sewing" keep={{ from, to }} />

      <form className="toolbar noprint">
        {work && <input type="hidden" name="work" value={work} />}
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
          Supplier:
          <select name="supplierId" defaultValue={supplierId} key={work}>
            <option value="">All Suppliers</option>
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
        {(supplierId || from || to) && <Link href={work ? `/production/daily-sewing?work=${encodeURIComponent(work)}` : "/production/daily-sewing"} className="btn danger">Reset</Link>}
      </form>

      <div className="invoice" style={{ maxWidth: "100%" }}>
        <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "2px solid var(--primary)", paddingBottom: 10, marginBottom: 14 }}>
          <div>
            {brand.logoUrl && <img src={brand.logoUrl} alt={brand.name} style={{ maxHeight: 56, maxWidth: 180, objectFit: "contain" }} />}
            <h3 style={{ margin: "4px 0 0" }}>{brand.name} — {work ? `Daily ${work} Memo` : "Daily Production Summary"}</h3>
            {activeSup && <small><b>Supplier:</b> {activeSup.name} {activeSup.phone ? `(${activeSup.phone})` : ""}</small>}
          </div>
          <div style={{ textAlign: "right", fontSize: 13 }}>
            <b>Period:</b> {from || "Start"} to {to || "Today"}<br />
            <b>Entries:</b> {rows.length}
          </div>
        </div>

        <table className="invoice-table">
          <thead>
            <tr>
              <th>Batch</th>
              <th>Date</th>
              <th>Work</th>
              <th>SKU &amp; Item</th>
              <th>Supplier</th>
              <th>Worker</th>
              <th>Qty</th>
              <th>Rate (৳)</th>
              <th>Total Bill (৳)</th>
              <th>Received</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.batchId ? `#${r.batchId}` : "—"}</td>
                <td>{r.date}</td>
                <td>{r.type}</td>
                <td><b>{r.sku}</b> {r.itemName ? `— ${r.itemName}` : ""}</td>
                <td>{r.supplierId ? supMap.get(r.supplierId)?.name ?? "—" : "—"}</td>
                <td>{r.worker || "—"}</td>
                <td>{fmt(r.qty)}</td>
                <td>৳ {fmt(r.rate)}{r.stage === "print" ? ` × ${fmt(r.billQty)} fabric` : ""}</td>
                <td><b>৳ {fmt(r.amount)}</b></td>
                <td>{fmt(r.receivedQty)} {r.receivedDate ? `(${r.receivedDate})` : ""}</td>
                <td><span className={`badge ${r.status === "Done" ? "ok" : "warn"}`}>{r.status}</span></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={6} style={{ textAlign: "right" }}><b>Grand Total</b></td>
              {/* the same pieces appear once per work, so a quantity total only means something for one work */}
              <td><b>{work ? fmt(totalQty) : ""}</b></td>
              <td />
              <td colSpan={3}><b>৳ {fmt(totalAmount)}</b></td>
            </tr>
          </tfoot>
        </table>
        {rows.length === 0 && <p>No work matches this filter.</p>}

        <div className="sig-row">
          <div className="sig-box"><div className="sig-space" /><div className="sig-line">AUTHORIZED SIGNATURE</div></div>
          <div className="sig-box"><div className="sig-space" /><div className="sig-line">SUPPLIER SIGNATURE</div></div>
        </div>
      </div>
    </>
  );
}
