"use client";
import { useState } from "react";
import Link from "next/link";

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
}: {
  courier: "Pathao" | "Steadfast";
  rows: CourierBilledRow[];
  dispatchAction: (f: FormData) => Promise<void>;
}) {
  const [selected, setSelected] = useState<number[]>([]);
  const allChecked = rows.length > 0 && selected.length === rows.length;
  const fmt = (n: number) => new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(n);

  function toggleAll() {
    setSelected(allChecked ? [] : rows.map((r) => r.id));
  }

  function toggleOne(id: number) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  return (
    <div className="card">
      <div className="toolbar" style={{ marginBottom: 10 }}>
        <form action={dispatchAction} style={{ display: "inline-flex", gap: 6, margin: 0 }}>
          <input type="hidden" name="courier" value={courier} />
          {selected.map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
          <button className="btn" disabled={selected.length === 0}>
            Send Selected ({selected.length}) to {courier} →
          </button>
        </form>
        <form action={dispatchAction} style={{ display: "inline-flex", gap: 6, margin: 0 }}>
          <input type="hidden" name="courier" value={courier} />
          {rows.map((r) => <input key={r.id} type="hidden" name="ids" value={r.id} />)}
          <button className="btn secondary" disabled={rows.length === 0}>
            Send All ({rows.length}) to {courier}
          </button>
        </form>
      </div>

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
                    <form action={dispatchAction} style={{ margin: 0 }}>
                      <input type="hidden" name="courier" value={courier} />
                      <input type="hidden" name="ids" value={r.id} />
                      <button className="btn" style={{ padding: "4px 10px", fontSize: 11.5 }}>
                        Send to {courier}
                      </button>
                    </form>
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
