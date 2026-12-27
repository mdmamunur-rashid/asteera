import { db, schema } from "@/db";
import PrintButton from "@/components/PrintButton";
import WorkFilters from "@/components/WorkFilters";
import WorkTabs from "@/components/WorkTabs";
import { requireProduction } from "@/lib/production-access";
import { getFieldSettings } from "@/lib/production-fields";
import { getWorkers, getWorks } from "@/lib/production-works";
import { getDefaultBrand } from "@/lib/settings";
import { fmt } from "@/lib/util";
import { fieldsFor, filterRows, readFilter, workRows, workTypes, type WorkFilter } from "@/lib/work-rows";

export const dynamic = "force-dynamic";

export default async function DailyProductionPage({ searchParams }: { searchParams: Promise<Partial<WorkFilter>> }) {
  await requireProduction("production-summary");
  const [params, sups, brand, works, workers, batches, settings] = await Promise.all([
    searchParams,
    db.select().from(schema.suppliers),
    getDefaultBrand(),
    getWorks(),
    getWorkers(),
    db.select().from(schema.productionBatches),
    getFieldSettings(),
  ]);
  const filter = readFilter(params);
  const { work, from, to } = filter;
  // With one work selected, a switched-off field drops its column; under "All works" it shows "—".
  const show = work ? fieldsFor(settings, work) : { supplier: true, worker: true, rate: 0, perGoj: true };
  const supId = Number(filter.supplierId) || 0;
  const rows = filterRows(workRows(batches, works, workers), filter);
  const { work: _tab, ...keep } = filter;

  const supMap = new Map(sups.map((s) => [s.id, s]));
  const activeSup = supId ? supMap.get(supId) : undefined;

  const totalQty = rows.reduce((s, r) => s + Number(r.qty), 0);
  const totalAmount = rows.reduce((s, r) => s + r.amount, 0);
  // Goj per work: the same cloth passes through several works, so different works are never added together.
  const gojByWork = new Map<string, number>();
  for (const r of rows) if (r.perGoj) gojByWork.set(r.type, (gojByWork.get(r.type) ?? 0) + r.billQty);

  return (
    <>
      <div className="noprint" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Daily Production Summary &amp; Supplier Memo</h2>
        <PrintButton />
      </div>

      <WorkTabs types={workTypes(works, settings)} active={work} path="/production/daily-sewing" keep={keep} />
      <WorkFilters path="/production/daily-sewing" filter={filter} types={workTypes(works, settings)} suppliers={sups} workers={[...new Set(workers.values())].sort()} use={show} />

      <div className="invoice" style={{ maxWidth: "100%" }}>
        <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "2px solid var(--primary)", paddingBottom: 10, marginBottom: 14 }}>
          <div>
            {brand.logoUrl && <img src={brand.logoUrl} alt={brand.name} style={{ maxHeight: 56, maxWidth: 180, objectFit: "contain" }} />}
            <h3 style={{ margin: "4px 0 0" }}>{brand.name} — {work ? `Daily ${work} Memo` : "Daily Production Summary"}</h3>
            {activeSup && <small><b>Supplier:</b> {activeSup.name} {activeSup.phone ? `(${activeSup.phone})` : ""}</small>}
            {filter.worker && <small style={{ display: "block" }}><b>Worker:</b> {filter.worker}</small>}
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
              {show.supplier && <th>Supplier</th>}
              {show.worker && <th>Worker</th>}
              <th>Qty</th>
              <th>Rate (৳) × Qty / goj</th>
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
                {show.supplier && <td>{fieldsFor(settings, r.type).supplier && r.supplierId ? supMap.get(r.supplierId)?.name ?? "—" : "—"}</td>}
                {show.worker && <td>{fieldsFor(settings, r.type).worker && r.worker || "—"}</td>}
                <td>{fmt(r.qty)}</td>
                <td>৳ {fmt(r.rate)}{` × ${fmt(r.billQty)} ${r.perGoj ? "goj" : "pcs"}`}</td>
                <td><b>৳ {fmt(r.amount)}</b></td>
                <td>{fmt(r.receivedQty)} {r.receivedDate ? `(${r.receivedDate})` : ""}</td>
                <td><span className={`badge ${r.status === "Done" ? "ok" : "warn"}`}>{r.status}</span></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4 + Number(show.supplier) + Number(show.worker)} style={{ textAlign: "right" }}><b>Grand Total</b></td>
              {/* the same pieces appear once per work, so a quantity total only means something for one work */}
              <td><b>{work ? fmt(totalQty) : ""}</b></td>
              <td>
                {[...gojByWork].map(([type, goj]) => (
                  <div key={type} style={{ whiteSpace: "nowrap" }}><b>{work ? "" : `${type}: `}{fmt(goj)} goj</b></div>
                ))}
              </td>
              <td colSpan={3}><b>৳ {fmt(totalAmount)}</b></td>
            </tr>
          </tfoot>
        </table>
        {rows.length === 0 && <p>No work matches this filter.</p>}

        <div className="sig-row">
          <div className="sig-box"><div className="sig-space" /><div className="sig-line">AUTHORIZED SIGNATURE</div></div>
          {show.supplier && <div className="sig-box"><div className="sig-space" /><div className="sig-line">SUPPLIER SIGNATURE</div></div>}
        </div>
      </div>
    </>
  );
}
