import Link from "next/link";
import { asc, desc } from "drizzle-orm";
import { db, schema } from "@/db";
import ProductionBatchFormClient from "@/components/ProductionBatchFormClient";
import WorkTabs from "@/components/WorkTabs";
import { getWorkers, getWorks } from "@/lib/production-works";
import { workName, workRows, workTypes, type WorkRow } from "@/lib/work-rows";
import { fmt, STAGE_STATUSES, today } from "@/lib/util";
import { createBatch, createWork, deleteBatch, deleteWork, saveWorker, updateStage, updateWork } from "./actions";

export const dynamic = "force-dynamic";

function StatusForm({ row, work }: { row: WorkRow; work: string }) {
  return (
    <form action={row.stage ? updateStage : updateWork} className="toolbar" style={{ marginBottom: 0 }}>
      <input type="hidden" name="id" value={row.batchId ?? row.workId ?? 0} />
      {row.stage && <input type="hidden" name="stage" value={row.stage} />}
      <input type="hidden" name="work" value={work} />
      <select name="status" defaultValue={row.status}>{STAGE_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
      <button className="btn secondary">Set</button>
    </form>
  );
}

export default async function Production({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string; work?: string }> }) {
  const { error, ok, work: rawWork = "" } = await searchParams;
  const work = workName(rawWork);
  const [batches, works, workers, sups, fabrics, items, refs] = await Promise.all([
    db.select().from(schema.productionBatches).orderBy(desc(schema.productionBatches.id)).limit(200),
    getWorks(),
    getWorkers(),
    db.select().from(schema.suppliers),
    db.select().from(schema.fabrics),
    db.select({ sku: schema.items.sku, name: schema.items.name, size: schema.items.size }).from(schema.items).orderBy(asc(schema.items.sku)),
    db.select().from(schema.skuProductionRefs),
  ]);
  const supName = (id: number | null) => sups.find((s) => s.id === id)?.name ?? "—";
  const printers = sups.filter((s) => s.type === "Printing");
  const sewers = sups.filter((s) => s.type === "Sewing");
  const types = workTypes(works);
  const names = [...new Set(workers.values())].sort();
  const rows = workRows(batches, works, workers).filter((r) => !work || r.type === work);

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Production Log</h2>
        <Link href="/production/fabric-need" className="btn secondary">SKU Fabric Reference Setup →</Link>
      </div>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}
      <WorkTabs types={types} active={work} path="/production" />
      <datalist id="worker-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      <details className="card" open={!work}>
        <summary><b>+ New Batch (Auto-fills from SKU Fabric Reference)</b></summary>
        <ProductionBatchFormClient
          defaultDate={today()}
          items={items}
          refs={refs.map((r) => ({
            sku: r.sku,
            fabricId: r.fabricId,
            fabricPerUnit: r.fabricPerUnit,
            printRate: r.printRate,
            sewUnitCost: r.sewUnitCost,
          }))}
          fabrics={fabrics.map((f) => ({ id: f.id, name: `${f.name} (${f.unit})` }))}
          printers={(printers.length > 0 ? printers : sups).map((s) => ({ id: s.id, name: s.name }))}
          sewers={(sewers.length > 0 ? sewers : sups).map((s) => ({ id: s.id, name: s.name }))}
          createAction={createBatch}
        />
      </details>
      <details className="card" key={work} open={Boolean(work)}>
        <summary><b>+ Add single work (custom or any new type)</b></summary>
        <form action={createWork} className="form" style={{ marginTop: 12 }}>
          <label>Work (pick or type a new one)
            <input name="type" list="work-types" required defaultValue={work || "Custom"} maxLength={40} />
            <datalist id="work-types">{types.map((t) => <option key={t} value={t} />)}</datalist>
          </label>
          <label>Date<input type="date" name="date" defaultValue={today()} /></label>
          <label>SKU / work detail
            <input name="sku" list="work-skus" required maxLength={60} />
            <datalist id="work-skus">{items.map((i) => <option key={`${i.sku}-${i.size}`} value={i.sku}>{i.name}</option>)}</datalist>
          </label>
          <label>Qty<input type="number" step="any" name="qty" required /></label>
          <label>Rate / unit (৳)<input type="number" step="any" name="rate" defaultValue={0} /></label>
          <label>Supplier
            <select name="supplierId"><option value="">—</option>{sups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label>Worker's name<input name="worker" list="worker-names" maxLength={100} /></label>
          <button className="btn">Add work</button>
        </form>
      </details>
      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Batch</th><th>Date</th><th>Work</th><th>SKU</th><th>Qty</th><th>Supplier</th><th>Worker</th><th>Rate × Qty</th><th>Bill (৳)</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key}>
              <td>{r.batchId ? `#${r.batchId}` : "—"}</td><td>{r.date}</td><td><b>{r.type}</b></td>
              <td>{r.sku}<br /><small>{r.itemName}</small></td><td>{fmt(r.qty)}</td><td>{supName(r.supplierId)}</td>
              <td>
                <form action={saveWorker} className="toolbar" style={{ marginBottom: 0, flexWrap: "nowrap" }}>
                  <input type="hidden" name="key" value={r.key} />
                  <input type="hidden" name="work" value={work} />
                  <input name="worker" list="worker-names" defaultValue={r.worker} key={r.worker} maxLength={100} placeholder="Name" style={{ width: 120 }} />
                  <button className="btn secondary">Save</button>
                </form>
              </td>
              <td>{fmt(r.rate)} × {fmt(r.billQty)}{r.stage === "print" ? " fabric" : ""}</td><td>{fmt(r.amount)}</td>
              <td><span className={`badge ${r.status === "Done" ? "ok" : ""}`}>{r.status}</span><StatusForm row={r} work={work} /></td>
              <td>
                <form action={r.stage ? deleteBatch : deleteWork} style={{ margin: 0 }}>
                  <input type="hidden" name="id" value={r.batchId ?? r.workId ?? 0} />
                  <input type="hidden" name="work" value={work} />
                  <button className="link">{r.stage ? "Delete batch" : "Delete"}</button>
                </form>
              </td>
            </tr>
          ))}</tbody>
        </table>
        {rows.length === 0 && <p>No {work.toLowerCase() || "production"} work yet.</p>}
      </div>
    </>
  );
}
