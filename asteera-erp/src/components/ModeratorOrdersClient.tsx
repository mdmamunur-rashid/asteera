"use client";
import { useState } from "react";
import Link from "next/link";

export type ModeratorOrderRow = {
  id: number;
  date: string;
  pageName: string;
  initiateBy: string;
  customerName: string;
  phone: string;
  address: string;
  district: string;
  productSku: string;
  productNameList: string;
  productQty: string;
  size: string;
  total: number;
  paid: number;
  deliveryCharge: number;
  paymentMode: string;
  note: string;
};

export default function ModeratorOrdersClient({
  rows,
  canSendToSheet,
  sendAction,
  deleteAction,
  returnTo,
}: {
  rows: ModeratorOrderRow[];
  canSendToSheet: boolean;
  sendAction: (f: FormData) => Promise<void>;
  deleteAction: (f: FormData) => Promise<void>;
  returnTo: string;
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
      {canSendToSheet && (
        <div className="toolbar" style={{ marginBottom: 10 }}>
          <form action={sendAction} style={{ display: "inline-flex", gap: 6, margin: 0 }}>
            <input type="hidden" name="returnTo" value={returnTo} />
            {selected.map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
            <button className="btn" disabled={selected.length === 0}>
              Send Selected ({selected.length}) to Order Sheet →
            </button>
          </form>
          <form action={sendAction} style={{ display: "inline-flex", gap: 6, margin: 0 }}>
            <input type="hidden" name="returnTo" value={returnTo} />
            {rows.map((r) => <input key={r.id} type="hidden" name="ids" value={r.id} />)}
            <button className="btn secondary" disabled={rows.length === 0}>
              Send All ({rows.length}) to Order Sheet →
            </button>
          </form>
        </div>
      )}

      {rows.length === 0 ? (
        <div style={{ padding: 24, textAlign: "center", color: "var(--muted)" }}>
          No pending moderator orders match this filter.
        </div>
      ) : (
        <table>
          <thead>
            <tr>
              {canSendToSheet && (
                <th style={{ width: 32 }}>
                  <input type="checkbox" checked={allChecked} onChange={toggleAll} aria-label="Select all orders" />
                </th>
              )}
              <th>Order / Date</th>
              <th>Moderator &amp; Page</th>
              <th>Customer</th>
              <th>Products</th>
              <th>Total / COD</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const due = Math.max(0, r.total - r.paid);
              return (
                <tr key={r.id}>
                  {canSendToSheet && (
                    <td>
                      <input type="checkbox" checked={selected.includes(r.id)} onChange={() => toggleOne(r.id)} />
                    </td>
                  )}
                  <td>
                    <b>#{r.id}</b><br />
                    <small style={{ color: "var(--muted)" }}>{r.date}</small>
                  </td>
                  <td>
                    <span className="badge info">{r.initiateBy || "Unknown"}</span><br />
                    <small style={{ color: "var(--teal-dark)", fontWeight: 700 }}>{r.pageName || "—"}</small>
                  </td>
                  <td>
                    <b>{r.customerName}</b><br />
                    <small>{r.phone}</small>
                    {r.address && <small style={{ display: "block", color: "var(--muted)", maxWidth: 240 }}>{r.address}</small>}
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{r.productNameList || r.productSku || "—"}</div>
                    <small style={{ color: "var(--muted)" }}>
                      {r.productSku ? `SKU: ${r.productSku}` : ""} {r.size ? `· ${r.size}` : ""} {r.productQty ? `· Qty: ${r.productQty}` : ""}
                    </small>
                    {r.note && <small style={{ display: "block", color: "#92400e" }}>Note: {r.note}</small>}
                  </td>
                  <td>
                    <b>৳ {fmt(r.total)}</b><br />
                    <small>Paid: ৳{fmt(r.paid)} · COD: ৳{fmt(due)}</small>
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      <Link href={`/sales/${r.id}`} className="btn secondary" style={{ padding: "3px 8px", fontSize: 11.5 }}>
                        Edit / View
                      </Link>
                      {canSendToSheet && (
                        <form action={sendAction} style={{ margin: 0 }}>
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <input type="hidden" name="ids" value={r.id} />
                          <button className="btn" style={{ padding: "3px 8px", fontSize: 11.5 }}>→ Sheet</button>
                        </form>
                      )}
                      {canSendToSheet && (
                        <form action={deleteAction} style={{ margin: 0 }}>
                          <input type="hidden" name="id" value={r.id} />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <button className="link" type="submit">Delete</button>
                        </form>
                      )}
                    </div>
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
