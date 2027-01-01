"use client";
import { useState, type ReactNode } from "react";
import ChoiceInput from "./ChoiceInput";
import { STORE, poolKey, sourcesOf, type Edge } from "@/lib/flow";
import { fieldsFor, unitPrice, type FieldSettings, type SkuRate } from "@/lib/work-rows";

/**
 * The parts of the add-work form that depend on the kind of work and SKU. Rate and total cost are worked out here for
 * display only; the server works them out again when saving.
 */
export default function AddWorkFields({ work, types, settings, skuRates, skus, supplier, worker, sewingWorker, children, edges, fabrics, skuFabric, ready }: {
  work: string; types: string[]; settings: FieldSettings; skuRates: Record<string, SkuRate>; skus: { key: string; sku: string; name: string }[];
  /** Allowed steps, store balances, each SKU's fabric and the pieces ready after each work. */
  edges: Edge[]; fabrics: Record<number, { name: string; goj: number }>; skuFabric: Record<string, number>; ready: Record<string, number>;
  supplier: ReactNode; worker: ReactNode; sewingWorker: ReactNode; children: ReactNode;
}) {
  const [picked, setPicked] = useState("");
  const [sku, setSku] = useState("");
  const [qty, setQty] = useState("");
  const type = work || (picked === "__new__" ? "" : picked);
  const use = fieldsFor(settings, type);
  const price = unitPrice(type, skuRates[sku.trim().toLowerCase()], use.rate, use.perGoj);
  const pieces = Number(qty) || 0;
  const total = pieces * price.perPiece * price.rate;
  const fabricPerPiece = skuRates[sku.trim().toLowerCase()]?.fabricPerUnit ?? 0;
  const fabric = fabrics[skuFabric[sku.trim().toLowerCase()] ?? 0];
  const sources = sourcesOf(edges, type).map((from) => {
    if (from !== STORE) return { from, label: `${from} — ${ready[poolKey(from, sku)] ?? 0} pcs ready` };
    const pcs = fabric && fabricPerPiece > 0 ? Math.max(0, Math.floor(fabric.goj / fabricPerPiece)) : 0;
    return { from, label: fabric ? `Store: ${fabric.name} — ${fabric.goj} goj (${pcs} pcs)` : "Fabric store" };
  });
  const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return (
    <>
      {work ? <input type="hidden" name="type" value={work} /> : (
        <label>Work<ChoiceInput name="type" options={types} placeholder="Select work…" addLabel="+ Add new work…" required onPick={setPicked} /></label>
      )}
      {children}
      <label>SKU / work detail
        <input name="sku" list="work-skus" required maxLength={60} value={sku} onChange={(e) => setSku(e.target.value)} />
        <datalist id="work-skus">{skus.map((i) => <option key={i.key} value={i.sku}>{i.name}</option>)}</datalist>
      </label>
      <label>Source fabric
        <select name="source" required key={type} defaultValue="">
          <option value="" disabled>{type ? "Choose…" : "Choose the work first"}</option>
          {sources.map((s) => <option key={s.from} value={s.from}>{s.label}</option>)}
        </select>
        {type && sources.length === 0 && <small style={{ color: "#b91c1c" }}>No source ticked for {type} in ⚙ Works</small>}
      </label>
      <label>Qty<input type="number" step="any" name="qty" required value={qty} onChange={(e) => setQty(e.target.value)} /></label>
      <label>Needed fabric (goj)
        <input value={money(pieces * fabricPerPiece)} readOnly tabIndex={-1} style={{ background: "#f1f5f9" }} />
        {fabricPerPiece > 0 && pieces > 0 && <small>{money(pieces)} × {money(fabricPerPiece)} goj per piece</small>}
        {fabricPerPiece <= 0 && sku && <small style={{ color: "#b91c1c" }}>No fabric per unit for this SKU in SKU Fabric Need</small>}
      </label>
      <label>Total cost (৳)
        <input value={money(total)} readOnly tabIndex={-1} style={{ background: "#f1f5f9", fontWeight: 700 }} />
        {pieces > 0 && price.rate > 0 && <small>{money(pieces)}{price.goj ? ` × ${money(price.perPiece)} goj` : ""} × ৳{money(price.rate)}</small>}
        {price.missing && type && sku && <small style={{ color: "#b91c1c" }}>{price.missing}</small>}
      </label>
      {use.supplier && supplier}
      {use.worker && (type === "Sewing" ? sewingWorker : worker)}
    </>
  );
}
