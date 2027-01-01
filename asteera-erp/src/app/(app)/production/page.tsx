import Link from "next/link";
import { asc, desc } from "drizzle-orm";
import { db, schema } from "@/db";
import AddWorkFields from "@/components/AddWorkFields";
import ChoiceInput from "@/components/ChoiceInput";
import { getEmployees } from "@/lib/payroll-data";
import WorkFilters from "@/components/WorkFilters";
import WorkTabs from "@/components/WorkTabs";
import { canAccess } from "@/lib/auth";
import { requireProduction } from "@/lib/production-access";
import { getFieldSettings } from "@/lib/production-fields";
import { getSkuWorkRates } from "@/lib/sku-work-rates";
import { getWorkers, getWorks } from "@/lib/production-works";
import { STAGE_WORKS, fieldsFor, filterRows, readFilter, workRows, workTypes, type SkuRate, type WorkFilter, type WorkRow } from "@/lib/work-rows";
import { fmt, STAGE_STATUSES, today } from "@/lib/util";
import { FINISH, STORE, flowEdges, nextOf, pools, sourcesOf, storeMoves } from "@/lib/flow";
import { getFlowConfig, loadFlow } from "@/lib/flow-data";
import { receiveWork, saveFlow, undoReceive } from "./flow-actions";
import { addWorkType, createWork, deleteBatch, deleteWork, saveFieldSettings, saveSupplier, saveWorker, updateStage, updateWork } from "./actions";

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
  const [batches, works, workers, sups, items, settings, refs, ownRates] = await Promise.all([
    db.select().from(schema.productionBatches).orderBy(desc(schema.productionBatches.id)),
    getWorks(),
    getWorkers(),
    db.select().from(schema.suppliers),
    db.select({ sku: schema.items.sku, name: schema.items.name, size: schema.items.size }).from(schema.items).orderBy(asc(schema.items.sku)),
    getFieldSettings(),
    db.select().from(schema.skuProductionRefs),
    getSkuWorkRates(),
  ]);
  const types = [...new Set([...workTypes(works, settings), "Embroidery"])];
  const [flow, flowCfg, fabricList] = await Promise.all([loadFlow(), getFlowConfig(), db.select().from(schema.fabrics).orderBy(asc(schema.fabrics.name))]);
  const edges = flowEdges(types, flowCfg);
  const flowById = new Map(flow.works.map((w) => [w.id, w]));
  const store = Object.fromEntries(fabricList.map((x) => [x.id, { name: x.name, goj: storeMoves(x.id, flow).left }]));
  const ready = Object.fromEntries(pools(flow.works, flow.receipts, flow.pieceWaste));
  const skuFabric = Object.fromEntries(refs.map((r) => [r.sku.trim().toLowerCase(), r.fabricId ?? 0]));
  const waiting = Object.entries(ready).filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b));
  const skuRates: Record<string, SkuRate> = Object.fromEntries(refs.map((r) => [r.sku.trim().toLowerCase(), { sewUnitCost: r.sewUnitCost, printRate: r.printRate, fabricPerUnit: r.fabricPerUnit, works: ownRates[r.sku.trim().toLowerCase()] }]));
  const names = [...new Set(workers.values())].sort();
  // Sewing workers are picked from the employee list. The saved value is the name their piece pay is counted under.
  const staff = (await getEmployees()).filter((e) => e.active)
    .map((e) => ({ value: e.workerName || e.name, label: e.name })).sort((a, b) => a.label.localeCompare(b.label));
  const staffSelect = (current = "") => {
    const match = staff.find((s) => s.value.trim().toLowerCase() === current.trim().toLowerCase());
    return (
      <select name="worker" key={current} defaultValue={match?.value ?? current}>
        <option value="">—</option>
        {current && !match && <option value={current}>{current} (not in employee list)</option>}
        {staff.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    );
  };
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
      <details className="card">
        <summary><b>🧵 Available now: fabric in store and pieces ready</b></summary>
        <div style={{ overflowX: "auto", marginTop: 10 }}>
          <table>
            <thead><tr><th>Fabric</th><th>In store (goj)</th></tr></thead>
            <tbody>{fabricList.map((x) => (
              <tr key={x.id}>
                <td><b>{x.name}</b></td>
                <td>{fmt(store[x.id].goj)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <h4 style={{ margin: "12px 0 6px" }}>Pieces ready for the next work</h4>
        {waiting.length === 0 ? <p style={{ fontSize: 13, color: "var(--muted)", margin: 0 }}>Nothing waiting.</p> : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {waiting.map(([k, n]) => <span key={k} className="badge info">{k.split("|")[1].toUpperCase()} × {fmt(n)} after {k.split("|")[0]}</span>)}
          </div>
        )}
      </details>
      {!work && (
        <details className="card">
          <summary><b>⚙ Works: add new, supplier / worker on or off</b></summary>
          <form action={addWorkType} className="toolbar" style={{ marginTop: 10 }}>
            <input name="newWork" placeholder="New work name (e.g. Embroidery)" required maxLength={40} />
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><input type="checkbox" name="useSupplier" value="1" defaultChecked /> Supplier</label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><input type="checkbox" name="useWorker" value="1" defaultChecked /> Worker</label>
          <input type="number" step="any" min="0" name="newRate" placeholder="Rate (৳)" style={{ width: 110 }} />
          <select name="newBasis" defaultValue="goj" aria-label="Rate is per"><option value="goj">per goj</option><option value="qty">per qty</option></select>
            <button className="btn">+ Add work</button>
          </form>
          <form action={saveFieldSettings} style={{ marginTop: 10 }}>
            <input type="hidden" name="back" value={back} />
            <table>
              <thead><tr><th>Work</th><th>Supplier</th><th>Worker</th><th>Rate (৳)</th><th>Rate is per</th></tr></thead>
              <tbody>{types.map((t) => {
                const use = fieldsFor(settings, t);
                return (
                  <tr key={`${t}-${use.supplier}-${use.worker}-${use.rate}-${use.perGoj}`}>
                    <td><b>{t}</b><input type="hidden" name="types" value={t} /></td>
                    <td><input type="checkbox" name="supplier" value={t} defaultChecked={use.supplier} aria-label={`Supplier for ${t}`} /></td>
                    <td><input type="checkbox" name="worker" value={t} defaultChecked={use.worker} aria-label={`Worker for ${t}`} /></td>
                  <td>{STAGE_WORKS.includes(t) ? <small>from SKU Fabric Need</small> : <input type="number" step="any" min="0" name={`rate:${t}`} defaultValue={use.rate} aria-label={`Rate for ${t}`} style={{ width: 100 }} />}</td>
                  <td><select name={`basis:${t}`} defaultValue={use.perGoj ? "goj" : "qty"} aria-label={`Rate basis for ${t}`}><option value="goj">Goj</option><option value="qty">Qty (piece)</option></select></td>
                  </tr>
                );
              })}</tbody>
            </table>
            <button className="btn" style={{ marginTop: 8 }}>Save</button>
          </form>
          <h4 style={{ margin: "16px 0 4px" }}>Fabric flow</h4>
          <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 0 }}>Where each work takes its cloth from, and where it goes next. A link ticked on one work shows on the other.</p>
          {types.map((t) => (
            <form key={`${t}-${sourcesOf(edges, t)}-${nextOf(edges, t)}`} action={saveFlow} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 10, marginBottom: 8 }}>
              <input type="hidden" name="type" value={t} />
              <b>{t}</b>
              {([["from", "Source fabric", [STORE, ...types.filter((o) => o !== t)], sourcesOf(edges, t)], ["to", "Follows to", [...types.filter((o) => o !== t), FINISH], nextOf(edges, t)]] as const).map(([name, label, options, ticked]) => (
                <div key={name} style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginTop: 6 }}>
                  <span style={{ minWidth: 100, fontSize: 13, color: "var(--muted)" }}>{label}</span>
                  {options.map((o) => (
                    <label key={o} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><input type="checkbox" name={name} value={o} defaultChecked={ticked.includes(o)} /> {o}</label>
                  ))}
                </div>
              ))}
              <button className="btn secondary" style={{ marginTop: 8 }}>Save {t}</button>
            </form>
          ))}
        </details>
      )}
      <details className="card" key={work} open>
        <summary><b>+ Add {work ? `${work} work` : "work"}</b></summary>
        <form action={createWork} className="form form-top" style={{ marginTop: 12 }}>
          <AddWorkFields work={work} types={types} settings={settings} skuRates={skuRates}
            edges={edges} fabrics={store} skuFabric={skuFabric} ready={ready}
            skus={items.map((i) => ({ key: `${i.sku}-${i.size}`, sku: i.sku, name: i.name }))}
            supplier={(
              <label>Supplier
                <select name="supplierId"><option value="">—</option>{sups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              </label>
            )}
            worker={<label>Worker&apos;s name<ChoiceInput name="worker" options={names} placeholder="—" addLabel="+ Add new worker…" /></label>}
            sewingWorker={<label>Worker&apos;s name{staffSelect()}{staff.length === 0 && <small>Add employees in HRM → Employees first</small>}</label>}
          >
          <label>Date<input type="date" name="date" defaultValue={today()} /></label>
          </AddWorkFields>
          <button className="btn">Add work</button>
        </form>
      </details>
      <WorkFilters path="/production" filter={filter} types={types} suppliers={sups} workers={names} use={work ? fieldsFor(settings, work) : undefined} />
      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Batch</th><th>Date</th><th>Work</th><th>SKU</th><th>Qty</th><th>Supplier</th><th>Worker</th><th>Rate × Qty / goj</th><th>Total cost (৳)</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key}>
              <td>{r.batchId ? `#${r.batchId}` : "—"}</td><td>{r.date}</td><td><b>{r.type}</b>{r.workId && flowById.has(r.workId) && <><br /><small>from {flowById.get(r.workId)!.source}</small></>}</td>
              <td>{r.sku}<br /><small>{r.itemName}</small></td><td>{fmt(r.qty)}</td>
              <td>
                {!fieldsFor(settings, r.type).supplier ? "—" : <form action={saveSupplier} className="toolbar" style={{ marginBottom: 0, flexWrap: "nowrap" }}>
                  <input type="hidden" name="key" value={r.key} />
                  <input type="hidden" name="back" value={back} />
                  <select name="supplierId" defaultValue={r.supplierId ?? ""} key={r.supplierId ?? 0}>
                    <option value="">—</option>
                    {sups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <button className="btn secondary">Save</button>
                </form>}
              </td>
              <td>
                {!fieldsFor(settings, r.type).worker ? "—" : <form action={saveWorker} className="toolbar" style={{ marginBottom: 0, flexWrap: "nowrap" }}>
                  <input type="hidden" name="key" value={r.key} />
                  <input type="hidden" name="back" value={back} />
                  {r.type === "Sewing" ? staffSelect(r.worker) : <ChoiceInput key={r.worker} name="worker" options={names} initial={r.worker} placeholder="—" addLabel="+ Add new…" />}
                  <button className="btn secondary">Save</button>
                </form>}
              </td>
              <td>{fmt(r.rate)} × {fmt(r.billQty)}{r.perGoj ? " goj" : " pcs"}</td><td>{fmt(r.amount)}</td>
              <td>
                <span className={`badge ${r.status === "Done" ? "ok" : ""}`}>{r.status}</span>
                {r.workId && flowById.has(r.workId) ? (() => {
                  const next = nextOf(edges, r.type);
                  const left = Math.round((r.qty - r.receivedQty) * 100) / 100;
                  return (
                    <>
                      <small style={{ display: "block" }}>Received {fmt(r.receivedQty)} of {fmt(r.qty)}</small>
                      {left > 0 && (
                        <form action={receiveWork} className="toolbar" style={{ marginBottom: 0, flexWrap: "nowrap" }}>
                          <input type="hidden" name="id" value={r.workId} />
                          <input type="hidden" name="back" value={back} />
                          <input type="number" step="any" min="0.01" max={left} name="qty" key={left} defaultValue={left} aria-label="Received quantity" style={{ width: 70 }} />
                          {next.includes(FINISH) && next.length > 1 && <label style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 12 }}><input type="checkbox" name="finish" /> Finish</label>}
                          <button className="btn secondary">Receive</button>
                        </form>
                      )}
                      {r.receivedQty > 0 && (
                        <form action={undoReceive} style={{ margin: 0 }}>
                          <input type="hidden" name="id" value={r.workId} />
                          <input type="hidden" name="back" value={back} />
                          <button className="link" style={{ fontSize: 12 }}>Undo last receive</button>
                        </form>
                      )}
                    </>
                  );
                })() : <StatusForm row={r} back={back} />}
              </td>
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
