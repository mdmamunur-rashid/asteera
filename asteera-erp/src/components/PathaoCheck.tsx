"use client";
import { useEffect, useState } from "react";
import { checkConsignment, type CheckResult } from "@/app/(app)/settings/pathao-check";

const KEEP = "pathaoCheckFields";
const DEFAULTS = ["erp.invoice", "erp.delivery_fee", "erp.discount", "api.page_used", "order.order_status", "order.delivery_fee", "price.price", "price.discount", "price.promo_discount", "price.final_price"];

/** Paste a consignment ID, see the values you ticked. The ticks are remembered in this browser. */
export default function PathaoCheck({ pages }: { pages: string[] }) {
  const [id, setId] = useState("");
  const [page, setPage] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [picked, setPicked] = useState<string[]>(DEFAULTS);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => {
    try { const saved = JSON.parse(localStorage.getItem(KEEP) || "null"); if (Array.isArray(saved)) setPicked(saved.map(String)); } catch { /* defaults */ }
  }, []);
  const toggle = (key: string) => setPicked((prev) => {
    const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
    try { localStorage.setItem(KEEP, JSON.stringify(next)); } catch { /* not remembered */ }
    return next;
  });

  async function check() {
    if (!id.trim() || busy) return;
    setBusy(true);
    try { setResult(await checkConsignment(id, page)); }
    catch (e) { setResult({ ok: false, message: e instanceof Error ? e.message : "Check failed", values: [] }); }
    finally { setBusy(false); }
  }

  const shown = result?.values.filter((v) => choosing || picked.includes(v.key)) ?? [];
  return (
    <div>
      <div className="toolbar">
        <input value={id} onChange={(e) => setId(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void check(); } }} placeholder="Paste consignment ID" style={{ minWidth: 240 }} />
        <select value={page} onChange={(e) => setPage(e.target.value)} aria-label="Page">
          <option value="">Page: automatic</option>
          {pages.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <button type="button" className="btn" disabled={busy || !id.trim()} onClick={() => void check()}>{busy ? "Checking…" : "Check"}</button>
        {result && result.values.length > 0 && <button type="button" className="btn secondary" onClick={() => setChoosing((v) => !v)}>{choosing ? "Done choosing" : "Choose values"}</button>}
      </div>
      {result?.message && <p style={{ fontSize: 13, color: "#b91c1c" }}>{result.message}</p>}
      {result && result.values.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead><tr>{choosing && <th>Show</th>}<th>Value</th><th>Result</th></tr></thead>
            <tbody>
              {shown.map((v) => (
                <tr key={v.key}>
                  {choosing && <td><input type="checkbox" checked={picked.includes(v.key)} onChange={() => toggle(v.key)} aria-label={`Show ${v.key}`} /></td>}
                  <td>{v.key}</td>
                  <td style={{ wordBreak: "break-word" }}>{v.value || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <p style={{ fontSize: 13 }}>None of your ticked values came back. Press Choose values.</p>}
        </div>
      )}
    </div>
  );
}
