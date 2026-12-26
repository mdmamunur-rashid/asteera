"use client";
import { useState } from "react";
import { checkConsignment, type CheckResult } from "@/app/(app)/settings/pathao-check";

/** Ready-made choices: label -> the value names that answer it. */
const CHOICES: Record<string, string[]> = {
  "Summary": ["erp.invoice", "order.order_status", "order.delivery_fee", "price.discount", "price.promo_discount", "price.final_price", "erp.delivery_fee", "erp.discount", "erp.district", "erp.address", "api.location_used"],
  "Order status": ["order.order_status", "order.order_status_slug", "erp.status"],
  "Delivery fee": ["order.delivery_fee", "price.price", "price.final_price", "erp.delivery_fee"],
  "Discount": ["price.discount", "price.promo_discount", "erp.discount", "erp.district", "erp.address", "api.location_used"],
  "COD charge": ["price.cod_percentage", "live.cod_charge", "erp.cod_charge"],
};
const ALL = "All values";

/** Paste a consignment ID, pick from the dropdown what to see. */
export default function PathaoCheck({ pages }: { pages: string[] }) {
  const [id, setId] = useState("");
  const [page, setPage] = useState("");
  const [choice, setChoice] = useState("Summary");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);

  async function check() {
    if (!id.trim() || busy) return;
    setBusy(true);
    try { setResult(await checkConsignment(id, page)); }
    catch (e) { setResult({ ok: false, message: e instanceof Error ? e.message : "Check failed", values: [] }); }
    finally { setBusy(false); }
  }

  const values = result?.values ?? [];
  const shown = choice === ALL ? values : values.filter((v) => (CHOICES[choice] ?? [choice]).includes(v.key));
  return (
    <div>
      <div className="toolbar">
        <input value={id} onChange={(e) => setId(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void check(); } }} placeholder="Paste consignment ID" style={{ minWidth: 240 }} />
        <select value={page} onChange={(e) => setPage(e.target.value)} aria-label="Page">
          <option value="">Page: automatic</option>
          {pages.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="Value to return">
          {Object.keys(CHOICES).map((c) => <option key={c} value={c}>{c}</option>)}
          <option value={ALL}>{ALL}</option>
          {values.length > 0 && (
            <optgroup label="Single value">
              {values.map((v) => <option key={v.key} value={v.key}>{v.key}</option>)}
            </optgroup>
          )}
        </select>
        <button type="button" className="btn" disabled={busy || !id.trim()} onClick={() => void check()}>{busy ? "Checking…" : "Check"}</button>
      </div>
      {result?.message && <p style={{ fontSize: 13, color: "#b91c1c" }}>{result.message}</p>}
      {values.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead><tr><th>Value</th><th>Result</th></tr></thead>
            <tbody>
              {shown.map((v) => (
                <tr key={v.key}><td>{v.key}</td><td style={{ wordBreak: "break-word" }}>{v.value || "—"}</td></tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <p style={{ fontSize: 13 }}>Pathao did not return this value. Choose “All values” to see what came back.</p>}
        </div>
      )}
    </div>
  );
}
