"use client";
import { useState } from "react";

type SkuOpt = { sku: string; name: string; size: string };
type RefEntry = { sku: string; fabricId: number | null; fabricPerUnit: number; printRate: number; sewUnitCost: number };
type SimpleOpt = { id: number; name: string };

export default function ProductionBatchFormClient({
  defaultDate,
  items,
  refs,
  fabrics,
  printers,
  sewers,
  createAction,
}: {
  defaultDate: string;
  items: SkuOpt[];
  refs: RefEntry[];
  fabrics: SimpleOpt[];
  printers: SimpleOpt[];
  sewers: SimpleOpt[];
  createAction: (f: FormData) => Promise<void>;
}) {
  const [sku, setSku] = useState("");
  const [skuOpen, setSkuOpen] = useState(false);
  const [fabricId, setFabricId] = useState<string>("");
  const [fabricPerUnit, setFabricPerUnit] = useState<number>(0);
  const [printRate, setPrintRate] = useState<number>(35);
  const [sewUnitCost, setSewUnitCost] = useState<number>(100);

  const refMap = new Map(refs.map((r) => [r.sku.trim().toLowerCase(), r]));

  function selectSku(nextSku: string) {
    setSku(nextSku);
    const ref = refMap.get(nextSku.trim().toLowerCase());
    if (ref) {
      setFabricId(ref.fabricId ? String(ref.fabricId) : "");
      setFabricPerUnit(ref.fabricPerUnit);
      setPrintRate(ref.printRate);
      setSewUnitCost(ref.sewUnitCost);
    }
  }

  const q = sku.trim().toLowerCase();
  const matches = items
    .filter((i) => !q || i.sku.toLowerCase().includes(q) || i.name.toLowerCase().includes(q))
    .slice(0, 30);

  return (
    <form action={createAction} className="form" style={{ marginTop: 12 }}>
      <label>Date<input type="date" name="date" defaultValue={defaultDate} /></label>
      <label style={{ position: "relative" }}>
        SKU (Type to Search &amp; Auto-Fill)
        <input
          name="sku"
          value={sku}
          required
          autoComplete="off"
          placeholder="Type SKU or product..."
          onFocus={() => setSkuOpen(true)}
          onBlur={() => setTimeout(() => setSkuOpen(false), 160)}
          onChange={(e) => { selectSku(e.target.value); setSkuOpen(true); }}
        />
        {skuOpen && matches.length > 0 && (
          <div style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 40, maxHeight: 200, overflowY: "auto", background: "#fff", border: "1px solid var(--line)", borderRadius: 6, boxShadow: "0 8px 24px rgba(15,23,42,0.14)" }}>
            {matches.map((m) => (
              <button
                key={`${m.sku}-${m.size}`}
                type="button"
                onMouseDown={(e) => { e.preventDefault(); selectSku(m.sku); setSkuOpen(false); }}
                style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 10px", fontSize: 12.5, border: 0, borderBottom: "1px solid #f1f5f9", background: "#fff", cursor: "pointer" }}
              >
                <b>{m.sku}</b> — {m.name} {m.size}
              </button>
            ))}
          </div>
        )}
      </label>
      <label>Qty<input type="number" step="any" name="qty" required /></label>
      <label>Fabric
        <select name="fabricId" value={fabricId} onChange={(e) => setFabricId(e.target.value)}>
          <option value="">—</option>
          {fabrics.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>
      <label>Fabric per unit (Goj)
        <input type="number" step="any" name="fabricPerUnit" value={fabricPerUnit} onChange={(e) => setFabricPerUnit(Number(e.target.value) || 0)} />
      </label>
      <label>Print supplier
        <select name="printSupplierId"><option value="">—</option>{printers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      </label>
      <label>Print rate / fabric unit
        <input type="number" step="any" name="printRate" value={printRate} onChange={(e) => setPrintRate(Number(e.target.value) || 0)} />
      </label>
      <label>Print worker's name<input name="printWorker" list="worker-names" maxLength={100} /></label>
      <label>Sewing supplier
        <select name="sewSupplierId"><option value="">—</option>{sewers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      </label>
      <label>Sewing cost / unit
        <input type="number" step="any" name="sewUnitCost" value={sewUnitCost} onChange={(e) => setSewUnitCost(Number(e.target.value) || 0)} />
      </label>
      <label>Sewing worker's name<input name="sewWorker" list="worker-names" maxLength={100} /></label>
      <button className="btn">Create batch</button>
    </form>
  );
}
