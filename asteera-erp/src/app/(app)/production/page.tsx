import Link from "next/link";
import { asc, desc } from "drizzle-orm";
import { db, schema } from "@/db";
import ProductionBatchFormClient from "@/components/ProductionBatchFormClient";
import { fmt, STAGE_STATUSES, today } from "@/lib/util";
import { createBatch, deleteBatch, updateStage } from "./actions";

export const dynamic = "force-dynamic";

function StageForm({ id, stage, status }: { id: number; stage: "print" | "sew"; status: string }) {
  return (
    <form action={updateStage} className="toolbar" style={{ marginBottom: 0 }}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="stage" value={stage} />
      <select name="status" defaultValue={status}>{STAGE_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
      <button className="btn secondary">Set</button>
    </form>
  );
}

export default async function Production({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { error, ok } = await searchParams;
  const [batches, sups, fabrics, items, refs] = await Promise.all([
    db.select().from(schema.productionBatches).orderBy(desc(schema.productionBatches.id)).limit(200),
    db.select().from(schema.suppliers),
    db.select().from(schema.fabrics),
    db.select({ sku: schema.items.sku, name: schema.items.name, size: schema.items.size }).from(schema.items).orderBy(asc(schema.items.sku)),
    db.select().from(schema.skuProductionRefs),
  ]);
  const supName = (id: number | null) => sups.find((s) => s.id === id)?.name ?? "—";
  const printers = sups.filter((s) => s.type === "Printing");
  const sewers = sups.filter((s) => s.type === "Sewing");

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Production Log</h2>
        <Link href="/production/fabric-need" className="btn secondary">SKU Fabric Reference Setup →</Link>
      </div>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}
      <details className="card" open>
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
      <div className="card">
        <table>
          <thead><tr><th>#</th><th>Date</th><th>SKU</th><th>Qty</th><th>Fabric used</th><th>Printing</th><th>Sewing</th><th>Actions</th></tr></thead>
          <tbody>{batches.map((b) => (
            <tr key={b.id}>
              <td>{b.id}</td><td>{b.date}</td><td>{b.sku}<br /><small>{b.itemName}</small></td><td>{fmt(b.qty)}</td><td>{fmt(b.qty * b.fabricPerUnit)}</td>
              <td><span className={`badge ${b.printStatus === "Done" ? "ok" : ""}`}>{b.printStatus}</span> <small>{supName(b.printSupplierId)}</small><StageForm id={b.id} stage="print" status={b.printStatus} /></td>
              <td><span className={`badge ${b.sewStatus === "Done" ? "ok" : ""}`}>{b.sewStatus}</span> <small>{supName(b.sewSupplierId)}</small><StageForm id={b.id} stage="sew" status={b.sewStatus} /></td>
              <td>
                <form action={deleteBatch} style={{ margin: 0 }}>
                  <input type="hidden" name="id" value={b.id} />
                  <button className="link">Delete</button>
                </form>
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}
