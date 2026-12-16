"use client";
import { useState } from "react";
import Link from "next/link";

export type WebsiteOrderRow = {
  id: number;
  invoiceNo: string;
  websiteOrderNo: string;
  pageName: string;
  date: string;
  customerName: string;
  phone: string;
  address: string;
  district: string;
  productSku: string;
  productNameList: string;
  productQty: string;
  size: string;
  deliveryCharge: number;
  discount: number;
  paid: number;
  total: number;
  paymentMode: string;
  note: string;
  status: string;
};

export default function WebsiteOrdersClient({
  rows,
  brandNames,
  sendAction,
  updateAction,
  deleteAction,
}: {
  rows: WebsiteOrderRow[];
  brandNames: string[];
  sendAction: (f: FormData) => Promise<void>;
  updateAction: (f: FormData) => Promise<void>;
  deleteAction: (f: FormData) => Promise<void>;
}) {
  const [selected, setSelected] = useState<number[]>([]);
  const [targetPage, setTargetPage] = useState<string>("");
  const [editing, setEditing] = useState<WebsiteOrderRow | null>(null);

  const pendingRows = rows.filter((r) => r.status === "");
  const allChecked = pendingRows.length > 0 && selected.length === pendingRows.length;
  const fmt = (n: number) => new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(n);

  function toggleAll() {
    setSelected(allChecked ? [] : pendingRows.map((r) => r.id));
  }
  function toggleOne(id: number) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  return (
    <>
      <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600 }}>
            Page / Website Name:
            <select value={targetPage} onChange={(e) => setTargetPage(e.target.value)}>
              <option value="">Keep Each Order&apos;s Website Name</option>
              {brandNames.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>

          <form action={sendAction} style={{ display: "inline-flex", gap: 8, margin: 0 }}>
            <input type="hidden" name="mode" value="selected" />
            <input type="hidden" name="targetPageName" value={targetPage} />
            {selected.map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
            <button className="btn" disabled={selected.length === 0}>
              Send Selected to Order Sheet ({selected.length})
            </button>
          </form>

          <form action={sendAction} style={{ display: "inline-flex", gap: 8, margin: 0 }}>
            <input type="hidden" name="mode" value="all" />
            <input type="hidden" name="targetPageName" value={targetPage} />
            <button className="btn secondary" disabled={pendingRows.length === 0}>
              Send All Pending to Order Sheet ({pendingRows.length})
            </button>
          </form>
        </div>

        <Link href="/sheet-edit?tab=orders" className="btn secondary">
          Open Order Sheet →
        </Link>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead>
            <tr>
              <th><input type="checkbox" checked={allChecked} onChange={toggleAll} /></th>
              <th>Web Order / Invoice</th>
              <th>Website / Page</th>
              <th>Customer</th>
              <th>Products</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>
                  No pending website orders. Orders sent via <code>/api/orders/website</code> will appear here with blank status for review.
                </td>
              </tr>
            )}
            {rows.map((o) => {
              const due = Math.max(0, o.total - o.paid);
              return (
                <tr key={o.id}>
                  <td>
                    {o.status === "" && (
                      <input type="checkbox" checked={selected.includes(o.id)} onChange={() => toggleOne(o.id)} />
                    )}
                  </td>
                  <td>
                    <b>{o.websiteOrderNo || o.invoiceNo}</b><br />
                    <small style={{ color: "var(--muted)" }}>{o.invoiceNo} · {o.date}</small>
                  </td>
                  <td><span className="badge info">{o.pageName || "Website"}</span></td>
                  <td>
                    <b>{o.customerName}</b><br />
                    {o.phone && <small>{o.phone}<br /></small>}
                    <small style={{ color: "var(--muted)" }}>{o.address}{o.district ? ` (${o.district})` : ""}</small>
                  </td>
                  <td>
                    <b>{o.productSku || "—"}</b><br />
                    <small>{o.productNameList || "—"} {o.size ? `(${o.size})` : ""} × {o.productQty || "1"}</small>
                    {o.note && <><br /><small style={{ color: "var(--muted)" }}>Note: {o.note}</small></>}
                  </td>
                  <td>
                    <b>৳ {fmt(o.total)}</b><br />
                    <small>Del: ৳{fmt(o.deliveryCharge)} · Disc: ৳{fmt(o.discount)}</small><br />
                    <span className={`badge ${due === 0 ? "ok" : "warn"}`}>{due === 0 ? "Paid" : `COD ৳${fmt(due)}`}</span>
                  </td>
                  <td>
                    {o.status === "" ? <span className="badge warn">(Blank — Pending)</span> : <span className="badge ok">{o.status}</span>}
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button type="button" className="btn secondary" style={{ padding: "4px 10px", fontSize: 12, marginRight: 6 }} onClick={() => setEditing(o)}>
                      Edit
                    </button>
                    <form action={deleteAction} style={{ display: "inline", margin: 0 }}>
                      <input type="hidden" name="id" value={o.id} />
                      <button className="btn danger" style={{ padding: "4px 10px", fontSize: 12 }}>Delete</button>
                    </form>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editing && (
        <div
          style={{
            position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", zIndex: 1000,
            display: "flex", alignItems: "center", justifyContent: "center", padding: 16,
          }}
          onClick={() => setEditing(null)}
        >
          <div className="card" style={{ width: "min(760px, 100%)", maxHeight: "90vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Edit Website Order ({editing.invoiceNo})</h3>
              <button type="button" className="btn secondary" onClick={() => setEditing(null)}>Close</button>
            </div>
            <form action={updateAction} className="form">
              <input type="hidden" name="id" value={editing.id} />
              <label>Website Order #<input name="websiteOrderNo" defaultValue={editing.websiteOrderNo} /></label>
              <label>Website / Page Name
                <input name="pageName" list="brand-list" defaultValue={editing.pageName} />
                <datalist id="brand-list">
                  {brandNames.map((b) => <option key={b} value={b} />)}
                </datalist>
              </label>
              <label>Date<input type="date" name="date" defaultValue={editing.date} /></label>
              <label>Customer Name<input name="customerName" defaultValue={editing.customerName} required /></label>
              <label>Phone<input name="phone" defaultValue={editing.phone} /></label>
              <label>District<input name="district" defaultValue={editing.district} /></label>
              <label style={{ gridColumn: "1 / -1" }}>Address<input name="address" defaultValue={editing.address} /></label>
              <label>Product SKU(s)<input name="productSku" defaultValue={editing.productSku} /></label>
              <label>Product Name(s)<input name="productNameList" defaultValue={editing.productNameList} /></label>
              <label>Qty<input name="productQty" defaultValue={editing.productQty} /></label>
              <label>Size<input name="size" defaultValue={editing.size} /></label>
              <label>Delivery Charge<input type="number" step="any" name="deliveryCharge" defaultValue={editing.deliveryCharge} /></label>
              <label>Discount<input type="number" step="any" name="discount" defaultValue={editing.discount} /></label>
              <label>Paid<input type="number" step="any" name="paid" defaultValue={editing.paid} /></label>
              <label>Total<input type="number" step="any" name="total" defaultValue={editing.total} /></label>
              <label>Payment Mode
                <select name="paymentMode" defaultValue={editing.paymentMode}>
                  <option value="COD">COD</option>
                  <option value="Paid">Paid</option>
                </select>
              </label>
              <label style={{ gridColumn: "1 / -1" }}>Note<input name="note" defaultValue={editing.note} /></label>
              <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <button type="button" className="btn secondary" onClick={() => setEditing(null)}>Cancel</button>
                <button className="btn">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
