"use client";
import { useEffect, useState } from "react";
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
  activeSite,
  sendAction,
  updateAction,
  deleteAction,
  createAction,
}: {
  rows: WebsiteOrderRow[];
  brandNames: string[];
  activeSite: string;
  sendAction: (f: FormData) => Promise<void>;
  updateAction: (f: FormData) => Promise<void>;
  deleteAction: (f: FormData) => Promise<void>;
  createAction: (f: FormData) => Promise<void>;
}) {
  const [selected, setSelected] = useState<number[]>([]);
  const [targetPage, setTargetPage] = useState<string>(activeSite);
  const [editing, setEditing] = useState<WebsiteOrderRow | null>(null);

  useEffect(() => {
    setTargetPage(activeSite);
    setSelected([]);
  }, [activeSite]);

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
      {/* TOP ACTION BAR: Visual Website Selection + Send to Order Sheet */}
      <div className="card" style={{ borderLeft: "4px solid var(--primary)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 10 }}>
          <div>
            <b style={{ fontSize: 14 }}>Send Website Orders to Order Sheet (Status → Confirmed)</b>
            <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
              Choose which Website / Page Name to assign when moving orders to the Order Sheet:
            </div>
          </div>
          <Link href="/sheet-edit?tab=orders" className="btn secondary">
            Open Order Sheet →
          </Link>
        </div>

        {/* Visual Website Selection Pills */}
        <div className="tabs" style={{ marginBottom: 12 }}>
          <button
            type="button"
            className={`tab ${targetPage === "" ? "active" : ""}`}
            style={{ cursor: "pointer" }}
            onClick={() => setTargetPage("")}
          >
            Keep Order&apos;s Website Name {targetPage === "" ? "✓" : ""}
          </button>
          {brandNames.map((b) => {
            const isSel = targetPage.toLowerCase() === b.toLowerCase();
            return (
              <button
                key={b}
                type="button"
                className={`tab ${isSel ? "active" : ""}`}
                style={{ cursor: "pointer" }}
                onClick={() => setTargetPage(b)}
              >
                {b} {isSel ? "✓" : ""}
              </button>
            );
          })}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <form action={sendAction} style={{ display: "inline-flex", margin: 0 }}>
            <input type="hidden" name="mode" value="selected" />
            <input type="hidden" name="targetPageName" value={targetPage} />
            <input type="hidden" name="siteFilter" value={activeSite} />
            {selected.map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
            <button className="btn" disabled={selected.length === 0}>
              Send Selected ({selected.length}) to Order Sheet{targetPage ? ` as ${targetPage}` : ""}
            </button>
          </form>

          <form action={sendAction} style={{ display: "inline-flex", margin: 0 }}>
            <input type="hidden" name="mode" value="all" />
            <input type="hidden" name="targetPageName" value={targetPage} />
            <input type="hidden" name="siteFilter" value={activeSite} />
            <button className="btn secondary" disabled={pendingRows.length === 0}>
              Send All Pending ({pendingRows.length}) to Order Sheet{targetPage ? ` as ${targetPage}` : ""}
            </button>
          </form>
        </div>
      </div>

      {/* Quick Manual / Test Website Order Entry */}
      <details className="card">
        <summary style={{ cursor: "pointer", fontWeight: 700, color: "var(--teal)" }}>
          + Add / Test Website Order (Blank Status)
        </summary>
        <form action={createAction} className="form" style={{ marginTop: 12 }}>
          <label>Website / Page Name
            <select name="pageName" defaultValue={activeSite || brandNames[0] || "Asteera"}>
              {brandNames.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
          <label>Website Order #<input name="websiteOrderNo" placeholder="e.g. WEB-1001" /></label>
          <label>Customer Name *<input name="customerName" required placeholder="Customer name" /></label>
          <label>Phone<input name="phone" placeholder="017..." /></label>
          <label>Address<input name="address" placeholder="Uttara, Dhaka..." /></label>
          <label>Product SKU(s)<input name="productSku" placeholder="e.g. 168" /></label>
          <label>Product Name(s)<input name="productNameList" placeholder="e.g. Kaftan" /></label>
          <label>Qty<input name="productQty" defaultValue="1" /></label>
          <label>Size<input name="size" placeholder="54" /></label>
          <label>Total Amount (৳)<input type="number" step="any" name="total" defaultValue={0} /></label>
          <label>Note<input name="note" placeholder="Optional note" /></label>
          <button className="btn">Add to Website Queue</button>
        </form>
      </details>

      {/* Website Orders Table */}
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
                  No pending website orders{activeSite ? ` for ${activeSite}` : ""}. Orders sent via <code>/api/orders/website</code> (or added above) appear here with blank status for review before sending to the Order Sheet.
                </td>
              </tr>
            )}
            {rows.map((o) => {
              const due = Math.max(0, o.total - o.paid);
              const isRowSelected = selected.includes(o.id);
              return (
                <tr key={o.id} style={isRowSelected ? { background: "#fff7ed" } : undefined}>
                  <td>
                    {o.status === "" && (
                      <input type="checkbox" checked={isRowSelected} onChange={() => toggleOne(o.id)} />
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
                    {o.status === "" && (
                      <form action={sendAction} style={{ display: "inline", marginRight: 6 }}>
                        <input type="hidden" name="mode" value="selected" />
                        <input type="hidden" name="targetPageName" value={targetPage || o.pageName} />
                        <input type="hidden" name="siteFilter" value={activeSite} />
                        <input type="hidden" name="ids" value={o.id} />
                        <button className="btn" style={{ padding: "4px 10px", fontSize: 12 }}>
                          Send → Sheet
                        </button>
                      </form>
                    )}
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
