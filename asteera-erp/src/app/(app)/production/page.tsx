import Link from "next/link";
import { asc, desc } from "drizzle-orm";
import { db, schema } from "@/db";
import ChoiceInput from "@/components/ChoiceInput";
import WorkFilters from "@/components/WorkFilters";
import WorkTabs from "@/components/WorkTabs";
import { canAccess } from "@/lib/auth";
import { requireProduction } from "@/lib/production-access";
import { getWorkers, getWorks } from "@/lib/production-works";
import { filterRows, readFilter, workRows, workTypes, type WorkFilter, type WorkRow } from "@/lib/work-rows";
import { fmt, STAGE_STATUSES, today } from "@/lib/util";
import { createWork, deleteBatch, deleteWork, saveSupplier, saveWorker, updateStage, updateWork } from "./actions";

export const dynamic = "force-dynamic";

function StatusForm({ row, back }: { row: WorkRow; back: string }) {
  return (
    <form action={row.stage ? updateStage : updateWork} className="toolbar" style={{ marginBottom: 0 }}>
      <input type="hidden" name="id" value={row.batchId ?? row.workId ?? 0} />
      {row.stage && <input type="hidden" name="stage" value={row.stage} />}
      <input type="hidden" name="back" value={back} />
      <select name="status" defaultValue={row.status}>{STAGE_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
      <button className="btn secondary">Set</button>
    </form>
  );
}

export default async function Production({ searchParams }: { searchParams: Promise<Partial<WorkFilter> & { error?: string; ok?: string }> }) {
  const session = await requireProduction("production-log");
  const params = await searchParams;
  const { error, ok } = params;
  const filter = readFilter(params);
  const { work } = filter;
  const [batches, works, workers, sups, items] = await Promise.all([
    db.select().from(schema.productionBatches).orderBy(desc(schema.productionBatches.id)),
    getWorks(),
    getWorkers(),
    db.select().from(schema.suppliers),
    db.select({ sku: schema.items.sku, name: schema.items.name, size: schema.items.size }).from(schema.items).orderBy(asc(schema.items.sku)),
  ]);
  const types = workTypes(works);
  const names = [...new Set(workers.values())].sort();
  const rows = filterRows(workRows(batches, works, workers), filter);
  // Row buttons come back to the same filtered view.
  const back = new URLSearchParams(Object.entries(filter).filter(([, v]) => v)).toString();
  const { work: _tab, ...keep } = filter;

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Production Log</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link href="/production/history" className="btn secondary">🕘 History</Link>
          {canAccess(session, "production") && <Link href="/production/fabric-need" className="btn secondary">SKU Fabric Reference Setup →</Link>}
        </div>
      </div>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}
      <WorkTabs types={types} active={work} path="/production" keep={keep} />
      <details className="card" key={work} open>
        <summary><b>+ Add {work ? `${work} work` : "work"}</b></summary>
        <form action={createWork} className="form" style={{ marginTop: 12 }}>
          {work ? <input type="hidden" name="type" value={work} /> : (
            <label>Work<ChoiceInput name="type" options={types} placeholder="Select work…" addLabel="+ Add new work…" required /></label>
          )}
          <label>Date<input type="date" name="date" defaultValue={today()} /></label>
          <label>SKU / work detail
            <input name="sku" list="work-skus" required maxLength={60} />
            <datalist id="work-skus">{items.map((i) => <option key={`${i.sku}-${i.size}`} value={i.sku}>{i.name}</option>)}</datalist>
          </label>
          <label>Qty<input type="number" step="any" name="qty" required /></label>
          <label>Rate / unit (goj)<input type="number" step="any" name="rate" defaultValue={0} /></label>
          <label>Supplier
            <select name="supplierId"><option value="">—</option>{sups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label>Worker&apos;s name<ChoiceInput name="worker" options={names} placeholder="—" addLabel="+ Add new worker…" /></label>
          <button className="btn">Add work</button>
        </form>
      </details>
      <WorkFilters path="/production" filter={filter} types={types} suppliers={sups} workers={names} />
      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Batch</th><th>Date</th><th>Work</th><th>SKU</th><th>Qty</th><th>Supplier</th><th>Worker</th><th>Rate/unit (goj) × Qty</th><th>Bill (৳)</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key}>
              <td>{r.batchId ? `#${r.batchId}` : "—"}</td><td>{r.date}</td><td><b>{r.type}</b></td>
              <td>{r.sku}<br /><small>{r.itemName}</small></td><td>{fmt(r.qty)}</td>
              <td>
                <form action={saveSupplier} className="toolbar" style={{ marginBottom: 0, flexWrap: "nowrap" }}>
                  <input type="hidden" name="key" value={r.key} />
                  <input type="hidden" name="back" value={back} />
                  <select name="supplierId" defaultValue={r.supplierId ?? ""} key={r.supplierId ?? 0}>
                    <option value="">—</option>
                    {sups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <button className="btn secondary">Save</button>
                </form>
              </td>
              <td>
                <form action={saveWorker} className="toolbar" style={{ marginBottom: 0, flexWrap: "nowrap" }}>
                  <input type="hidden" name="key" value={r.key} />
                  <input type="hidden" name="back" value={back} />
                  <ChoiceInput key={r.worker} name="worker" options={names} initial={r.worker} placeholder="—" addLabel="+ Add new…" />
                  <button className="btn secondary">Save</button>
                </form>
              </td>
              <td>{fmt(r.rate)} × {fmt(r.billQty)}{r.stage === "print" ? " goj" : ""}</td><td>{fmt(r.amount)}</td>
              <td><span className={`badge ${r.status === "Done" ? "ok" : ""}`}>{r.status}</span><StatusForm row={r} back={back} /></td>
              <td>
                <Link href={`/production/history?key=${r.key}`}>History</Link>
                <form action={r.stage ? deleteBatch : deleteWork} style={{ margin: 0 }}>
                  <input type="hidden" name="id" value={r.batchId ?? r.workId ?? 0} />
                  <input type="hidden" name="back" value={back} />
                  <button className="link">{r.stage ? "Delete batch" : "Delete"}</button>
                </form>
              </td>
            </tr>
          ))}</tbody>
        </table>
        {rows.length === 0 && <p>No work matches.</p>}
      </div>
    </>
  );
}
