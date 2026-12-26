"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

const CHUNK_SIZE = 10;

export type CourierBilledRow = {
  id: number;
  invoiceNo: string;
  date: string;
  billDate: string;
  pageName: string;
  merchantLabel?: string;
  customerName: string;
  phone: string;
  address: string;
  district: string;
  productNameList: string;
  productSku: string;
  total: number;
  paid: number;
  paymentMode: string;
  printCount: number;
  printedAt: string | null;
};

export default function CourierDispatchClient({
  courier,
  rows,
  dispatchAction,
  dispatchChunkAction,
}: {
  courier: "Pathao" | "Steadfast" | "Carrybee";
  rows: CourierBilledRow[];
  dispatchAction: (f: FormData) => Promise<void>;
  dispatchChunkAction: (courier: string, ids: number[]) => Promise<{ okCount: number; skipped: number; errors: string[] }>;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<number[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [summary, setSummary] = useState<{ ok: number; skipped: number; total: number; errors: string[] } | null>(null);
  const busy = progress !== null;
  const canSend = courier !== "Carrybee"; // no API connection
  const allChecked = rows.length > 0 && selected.length === rows.length;
  const fmt = (n: number) => new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(n);

  function toggleAll() {
    setSelected(allChecked ? [] : rows.map((r) => r.id));
  }

  // Sends the orders as several short requests (CHUNK_SIZE at a time) so a big batch never hits a request timeout.
  async function sendInChunks(ids: number[]) {
    if (ids.length === 0 || busy) return;
    setSummary(null);
    setProgress({ done: 0, total: ids.length });
    let ok = 0;
    let skipped = 0;
    const errors: string[] = [];
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      const chunk = ids.slice(i, i + CHUNK_SIZE);
      try {
        const res = await dispatchChunkAction(courier, chunk);
        ok += res.okCount;
        skipped += res.skipped;
        errors.push(...res.errors);
      } catch (e) {
        errors.push(`${chunk.length} order(s) #${chunk[0]}…: ${e instanceof Error ? e.message : "request failed"} (check Pathao before retrying)`);
      }
      setProgress({ done: Math.min(i + chunk.length, ids.length), total: ids.length });
    }
    setProgress(null);
    setSelected([]);
    setSummary({ ok, skipped, total: ids.length, errors });
    router.refresh();
  }

  function toggleOne(id: number) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  return (
    <div className="card">
      {canSend && <div className="toolbar" style={{ marginBottom: 10 }}>
        <button className="btn" disabled={selected.length === 0 || busy} onClick={() => sendInChunks(selected)}>
          Send Selected ({selected.length}) to {courier} →
        </button>
        <button className="btn secondary" disabled={rows.length === 0 || busy} onClick={() => sendInChunks(rows.map((r) => r.id))}>
          Send All ({rows.length}) to {courier}
        </button>
      </div>}

      {progress && (
        <div style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 12.5, marginBottom: 4 }}>
            Sending to {courier}… <b>{progress.done}/{progress.total}</b> — keep this page open.
          </div>
          <div style={{ height: 8, borderRadius: 6, background: "#e5e7eb", overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${Math.round((progress.done / progress.total) * 100)}%`, background: "#0f766e", transition: "width .3s" }} />
          </div>
        </div>
      )}
      {summary && (
        <div
          className={summary.errors.length ? "err" : "card"}
          style={summary.errors.length ? { marginBottom: 10 } : { background: "#d1fae5", color: "#065f46", marginBottom: 10 }}
        >
          Sent <b>{summary.ok}/{summary.total}</b> order(s) to {courier}.{summary.skipped > 0 && <> {summary.skipped} already sent (skipped).</>}
          {summary.errors.length > 0 && (
            <> Failed {summary.errors.length}: {summary.errors.slice(0, 5).join(" | ")}{summary.errors.length > 5 ? ` (+${summary.errors.length - 5} more)` : ""}</>
          )}
        </div>
      )}

      {rows.length === 0 ? (
        <div style={{ padding: 24, textAlign: "center", color: "var(--muted)" }}>
          No <b>Billed</b> orders waiting for <b>{courier}</b>. Mark orders as <b>Ready to Bill</b> with Courier = <b>{courier}</b> in the Order Sheet and click <b>Generate Bill</b>.
        </div>
      ) : (
        <table>
          <thead>
            <tr>
              <th style={{ width: 32 }}>
                <input type="checkbox" checked={allChecked} onChange={toggleAll} aria-label="Select all billed orders" />
              </th>
              <th>Invoice / Date</th>
              <th>Brand / Page</th>
              <th>Customer &amp; Address</th>
              <th>Products</th>
              <th>COD / Total</th>
              <th>Print</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const cod = Math.max(0, r.total - r.paid);
              const pCount = r.printCount || (r.printedAt ? 1 : 0);
              return (
                <tr key={r.id}>
                  <td>
                    <input type="checkbox" checked={selected.includes(r.id)} onChange={() => toggleOne(r.id)} />
                  </td>
                  <td>
                    <Link href={`/sales/${r.id}`}><b>{r.invoiceNo}</b></Link><br />
                    <small style={{ color: "var(--muted)" }}>{r.billDate || r.date}</small>
                  </td>
                  <td>
                    <span className="badge info">{r.pageName || "Asteera"}</span>
                    {r.merchantLabel && <small style={{ display: "block", color: "var(--muted)", marginTop: 2 }}>{r.merchantLabel}</small>}
                  </td>
                  <td>
                    <b>{r.customerName}</b> · <small>{r.phone}</small>
                    {r.address && <small style={{ display: "block", color: "var(--muted)", maxWidth: 260 }}>{r.address}</small>}
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{r.productNameList || r.productSku || "—"}</div>
                  </td>
                  <td>
                    <b>৳ {fmt(cod)}</b> <small style={{ color: "var(--muted)" }}>/ ৳{fmt(r.total)}</small><br />
                    <span className={`badge ${cod === 0 ? "ok" : "warn"}`}>{cod === 0 ? "Paid" : "COD"}</span>
                  </td>
                  <td>
                    <span className={`badge ${pCount > 0 ? "ok" : "warn"}`}>
                      {pCount === 0 ? "Not Printed" : pCount > 1 ? `Printed (${pCount})` : "Printed"}
                    </span>
                  </td>
                  <td>
                    {!canSend ? <Link href={`/sales/${r.id}`} className="btn secondary" style={{ padding: "4px 10px", fontSize: 11.5 }}>Open</Link> : <form action={dispatchAction} style={{ margin: 0 }}>
                      <input type="hidden" name="courier" value={courier} />
                      <input type="hidden" name="ids" value={r.id} />
                      <button className="btn" style={{ padding: "4px 10px", fontSize: 11.5 }}>
                        Send to {courier}
                      </button>
                    </form>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
