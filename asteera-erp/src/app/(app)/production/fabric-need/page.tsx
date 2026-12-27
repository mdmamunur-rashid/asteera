import { asc, desc } from "drizzle-orm";
import { db, schema } from "@/db";
import { getFieldSettings } from "@/lib/production-fields";
import { getWorks } from "@/lib/production-works";
import { getSkuSuppliers } from "@/lib/flow-data";
import { getSkuWorkRates } from "@/lib/sku-work-rates";
import { fmt } from "@/lib/util";
import { STAGE_WORKS, fieldsFor, workTypes } from "@/lib/work-rows";
import { deleteSkuProdRef, saveSkuProdRef } from "../actions";

export const dynamic = "force-dynamic";

export default async function SkuFabricNeedPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const [{ ok, error }, items, refs, fabrics, batches, works, settings, ownRates, finishers, sups] = await Promise.all([
    searchParams,
    db.select().from(schema.items).orderBy(asc(schema.items.sku)),
    db.select().from(schema.skuProductionRefs).orderBy(asc(schema.skuProductionRefs.sku)),
    db.select().from(schema.fabrics).orderBy(asc(schema.fabrics.name)),
    db.select().from(schema.productionBatches).orderBy(desc(schema.productionBatches.id)).limit(150),
    getWorks(),
    getFieldSettings(),
    getSkuWorkRates(),
    getSkuSuppliers(),
    db.select().from(schema.suppliers).orderBy(asc(schema.suppliers.name)),
  ]);
  const per = (type: string) => (fieldsFor(settings, type).perGoj ? "goj" : "qty");
  // Every work added in the Production Log gets its own rate field here.
  const extraWorks = workTypes(works, settings).filter((t) => !STAGE_WORKS.includes(t));

  const itemBySku = new Map(items.map((i) => [i.sku.trim().toLowerCase(), i]));
  const fabName = new Map(fabrics.map((f) => [f.id, f.name]));

  return (
    <>
      <h2>SKU Fabric Need &amp; Production Reference Setup</h2>
      <p style={{ fontSize: 13, color: "var(--muted)", marginTop: -8 }}>
        Configure master fabric requirement (goj/unit), print rate, and sewing/embroidery rate per SKU. Whether a rate is per goj or per qty is set in the Production Log under ⚙ Works. Profit uses these to cost each piece sold.
      </p>

      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>+ Add / Update SKU Reference</h3>
        <form action={saveSkuProdRef} className="form">
          <label>SKU *
            <input name="sku" list="all-skus-list" required placeholder="Type SKU..." />
            <datalist id="all-skus-list">
              {items.map((i) => <option key={i.id} value={i.sku}>{i.name} {i.size}</option>)}
            </datalist>
          </label>
          <label>Default Fabric
            <select name="fabricId" defaultValue="">
              <option value="">— Select Fabric —</option>
              {fabrics.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.unit})</option>)}
            </select>
          </label>
          <label>Fabric / Unit (Goj)<input type="number" step="any" name="fabricPerUnit" defaultValue={3.5} required /></label>
          <label>Print Rate / {per("Printing")} (৳)<input type="number" step="any" name="printRate" defaultValue={35} /></label>
          <label>Sewing / Emb. Rate / {per("Sewing")} (৳)<input type="number" step="any" name="sewUnitCost" defaultValue={100} /></label>
          {extraWorks.map((t) => (
            <label key={t}>{t} Rate (৳)<input type="number" step="any" min="0" name={`workRate:${t}`} placeholder={settings[t]?.rate ? `${settings[t].rate}` : ""} /></label>
          ))}
          <label>Finished-goods supplier
            <select name="finishedSupplierId" defaultValue="">
              <option value="">— gets the automatic PO —</option>
              {sups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label>Notes<input name="notes" placeholder="Optional..." /></label>
          <button className="btn">Save Reference</button>
        </form>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <h3 style={{ marginTop: 0 }}>Master SKU Production Reference ({refs.length})</h3>
        <table>
          <thead>
            <tr>
              <th>SKU</th>
              <th>Product</th>
              <th>Fabric</th>
              <th>Fabric / Unit</th>
              <th>Print Rate / {per("Printing")} (৳)</th>
              <th>Sewing Rate / {per("Sewing")} (৳)</th>
              {extraWorks.map((t) => <th key={t}>{t} (৳)</th>)}
              <th>Finished-goods supplier</th>
              <th>Notes</th>
              <th>Save / Delete</th>
            </tr>
          </thead>
          <tbody>
            {refs.map((r) => {
              const it = itemBySku.get(r.sku.trim().toLowerCase());
              const formId = `ref-form-${r.id}`;
              return (
                <tr key={r.id}>
                  <td>
                    <b>{r.sku}</b>
                    <form id={formId} action={saveSkuProdRef} style={{ display: "none" }}>
                      <input type="hidden" name="sku" value={r.sku} />
                    </form>
                  </td>
                  <td>{it ? `${it.name} ${it.size}` : "—"}</td>
                  <td>
                    <select form={formId} name="fabricId" defaultValue={r.fabricId ?? ""} style={{ padding: "4px 6px", fontSize: 12 }}>
                      <option value="">—</option>
                      {fabrics.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </select>
                  </td>
                  <td><input form={formId} type="number" step="any" name="fabricPerUnit" defaultValue={r.fabricPerUnit} style={{ width: 85, padding: "4px 6px", fontSize: 12 }} /></td>
                  <td><input form={formId} type="number" step="any" name="printRate" defaultValue={r.printRate} style={{ width: 85, padding: "4px 6px", fontSize: 12 }} /></td>
                  <td><input form={formId} type="number" step="any" name="sewUnitCost" defaultValue={r.sewUnitCost} style={{ width: 85, padding: "4px 6px", fontSize: 12 }} /></td>
                  {extraWorks.map((t) => (
                    <td key={t}><input form={formId} type="number" step="any" min="0" name={`workRate:${t}`} aria-label={`${t} rate for ${r.sku}`} defaultValue={ownRates[r.sku.trim().toLowerCase()]?.[t] ?? ""} placeholder={settings[t]?.rate ? `${settings[t].rate}` : ""} style={{ width: 85, padding: "4px 6px", fontSize: 12 }} /></td>
                  ))}
                  <td>
                    <select form={formId} name="finishedSupplierId" key={finishers[r.sku.trim().toLowerCase()] ?? 0} defaultValue={finishers[r.sku.trim().toLowerCase()] ?? ""} aria-label={`Finished-goods supplier for ${r.sku}`} style={{ padding: "4px 6px", fontSize: 12 }}>
                      <option value="">—</option>
                      {sups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </td>
                  <td><input form={formId} name="notes" defaultValue={r.notes} style={{ width: 130, padding: "4px 6px", fontSize: 12 }} /></td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button form={formId} className="btn secondary" style={{ padding: "4px 10px", fontSize: 12, marginRight: 6 }}>Save</button>
                    <form action={deleteSkuProdRef} style={{ display: "inline", margin: 0 }}>
                      <input type="hidden" name="id" value={r.id} />
                      <button className="link">Delete</button>
                    </form>
                  </td>
                </tr>
              );
            })}
            {refs.length === 0 && (
              <tr><td colSpan={9 + extraWorks.length} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No SKU references saved yet. Add one above to fill rates automatically in the Production Log.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <details className="card">
        <summary style={{ cursor: "pointer", fontWeight: 700 }}>Recent Batch Fabric Usage History ({batches.length})</summary>
        <table style={{ marginTop: 12 }}>
          <thead><tr><th>Date</th><th>SKU</th><th>Item Name</th><th>Fabric</th><th>Batch Qty</th><th>Fabric / Unit</th><th>Total Fabric</th><th>Print Rate</th></tr></thead>
          <tbody>
            {batches.map((b) => (
              <tr key={b.id}>
                <td>{b.date}</td><td><b>{b.sku}</b></td><td>{b.itemName || "—"}</td>
                <td>{b.fabricId ? fabName.get(b.fabricId) ?? "—" : "—"}</td>
                <td>{fmt(b.qty)}</td><td>{fmt(b.fabricPerUnit)}</td><td><b>{fmt(b.qty * b.fabricPerUnit)}</b></td><td>৳ {fmt(b.printRate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}
