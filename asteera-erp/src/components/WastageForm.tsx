"use client";
import Link from "next/link";
import { useState } from "react";
import DateField from "./DateField";
import { saveWastage } from "@/app/(app)/fabric-stock/actions";

export type WasteKind = { type: string; label: string; fromStock: boolean };
export type WasteEditing = { kind: string; id: number; date: string; fabricId?: number; itemId?: number; sku?: string; qty: number; reason: string };

/** One entry of wasted cloth (goj) or of wasted pieces after a work. */
export default function WastageForm({ back, today, fabrics, kinds, ready, items, editing }: {
  back: string; today: string; fabrics: { id: number; name: string }[]; kinds: WasteKind[];
  /** Pieces ready after each work, and the finished products that can be written off. */
  ready: Record<string, { sku: string; qty: number }[]>; items: { id: number; label: string }[]; editing?: WasteEditing;
}) {
  const [kind, setKind] = useState(editing?.kind ?? "Fabric");
  const picked = kinds.find((k) => k.type === kind);
  const skus = [...(ready[kind] ?? [])];
  if (editing?.sku && editing.kind === kind && !skus.some((s) => s.sku === editing.sku)) skus.push({ sku: editing.sku, qty: 0 });
  return (
    <form action={saveWastage} className="card toolbar noprint">
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="id" value={editing?.id ?? ""} />
      <input type="hidden" name="kind" value={kind} />
      <DateField key={editing?.date ?? today} name="date" defaultValue={editing?.date ?? today} max={today} />
      <select value={kind} onChange={(e) => setKind(e.target.value)} disabled={Boolean(editing)} aria-label="What was wasted">
        <option value="Fabric">Fabric (goj)</option>
        {kinds.map((k) => <option key={k.type} value={k.type}>{k.label}</option>)}
      </select>
      {!picked ? (
        <select key="fabric" name="fabricId" defaultValue={editing?.fabricId ?? ""} required>
          <option value="">Choose fabric</option>
          {fabrics.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      ) : picked.fromStock ? (
        <select key={`item-${kind}`} name="itemId" defaultValue={editing?.itemId ?? ""} required>
          <option value="">Choose product</option>
          {items.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
        </select>
      ) : (
        <select key={`sku-${kind}`} name="sku" defaultValue={editing?.sku ?? ""} required>
          <option value="">{skus.length ? "Choose SKU" : "No pieces ready"}</option>
          {skus.map((s) => <option key={s.sku} value={s.sku}>{s.sku} ({s.qty} ready)</option>)}
        </select>
      )}
      <input key={picked ? "pcs" : "goj"} type="number" step={picked ? "1" : "any"} min={picked ? 1 : 0.01} name="qty" defaultValue={editing?.qty}
        placeholder={picked ? "Wasted pcs" : "Wasted goj"} required style={{ width: 110 }} />
      <input name="reason" defaultValue={editing?.reason} placeholder="Reason (optional)" maxLength={200} />
      <button className="btn">{editing ? "Save changes" : "+ Add wastage"}</button>
      {editing && <Link href={`/fabric-stock?${back}`} className="btn secondary">Cancel</Link>}
    </form>
  );
}
