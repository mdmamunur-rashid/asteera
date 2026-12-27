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
  courierName: string;
  status: string;
};

export default function ModeratorOrdersClient({
  rows,
  canSendToSheet,
  sendAction,
  deleteAction,
  returnTo,
  updateAction,
  pages,
}: {
  rows: ModeratorOrderRow[];
  canSendToSheet: boolean;
  sendAction: (f: FormData) => Promise<void>;
  deleteAction: (f: FormData) => Promise<void>;
  returnTo: string;
  updateAction: (f: FormData) => Promise<{ ok: boolean; error?: string }>;
  pages: string[];
}) {
  const [selected, setSelected] = useState<number[]>([]);
  // One row at a time can be edited in place; only that draft is held here.
  const [editId, setEditId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const startEdit = (r: ModeratorOrderRow) => {
    setEditId(r.id);
    setError("");
    setDraft({
      pageName: r.pageName, productSku: r.productSku, productQty: r.productQty, size: r.size,
      total: String(r.total), paid: String(r.paid), deliveryCharge: String(r.deliveryCharge),
      customerName: r.customerName, phone: r.phone, address: r.address, district: r.district,
      note: r.note, courier: r.courierName,
    });
  };
  const cancelEdit = () => { setEditId(null); setError(""); };
  const saveEdit = async () => {
    if (editId === null || saving) return;
    setSaving(true);
    setError("");
    const f = new FormData();
    f.set("id", String(editId));
    for (const [k, v] of Object.entries(draft)) f.set(k, v);
    try {
      const res = await updateAction(f);
      if (res.ok) setEditId(null); else setError(res.error ?? "Could not save.");
    } catch {
      setError("Could not save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };
  const onKeys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") { e.preventDefault(); void saveEdit(); }
    else if (e.key === "Escape") cancelEdit();
  };
  const input = (key: string, width: number, label: string) => (
    <input value={draft[key] ?? ""} aria-label={label} placeholder={label} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} onKeyDown={onKeys} style={{ width, margin: "1px 0", padding: "3px 6px", fontSize: 12, display: "block" }} />
  );
  const choose = (key: string, width: number, label: string, options: string[]) => {
    const value = draft[key] ?? "";
    return (
      <select value={value} aria-label={label} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} style={{ width, margin: "1px 0", padding: "3px 6px", fontSize: 12 }}>
        {(options.includes(value) ? options : [value, ...options]).map((o) => <option key={o} value={o}>{o || "—"}</option>)}
      </select>
    );
  };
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
        <div style={{ overflowX: "auto" }}>
          <table style={{ fontSize: 12.5, whiteSpace: "nowrap" }}>
            <thead>
              <tr>
                {canSendToSheet && (
                  <th style={{ width: 32 }}>
                    <input type="checkbox" checked={allChecked} onChange={toggleAll} aria-label="Select all orders" />
                  </th>
                )}
                <th>Date / #</th>
                <th>Page Name</th>
                <th>Initiate By</th>
                <th>SKU</th>
                <th>Size</th>
                <th>Total</th>
                <th>Name</th>
                <th>Phone</th>
                <th>Address</th>
                <th>District</th>
                <th>Note</th>
                <th>Courier</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const due = Math.max(0, r.total - r.paid);
                const editing = editId === r.id;
                return (
                  <tr key={r.id} style={editing ? { background: "#fffbeb", verticalAlign: "top" } : undefined}>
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
                      {editing ? choose("pageName", 110, "Page", pages) : <span className="badge info" style={{ fontWeight: 700 }}>{r.pageName || "—"}</span>}
                    </td>
                    <td>
                      <b>{r.initiateBy || "—"}</b>
                    </td>
                    <td style={{ whiteSpace: "normal", minWidth: 110 }}>
                      {editing ? (
                        <>{input("productSku", 110, "SKU")}{input("productQty", 110, "Qty")}</>
                      ) : (
                        <>
                          <b>{r.productSku || "—"}</b>
                          {r.productQty && <small style={{ display: "block", color: "var(--muted)" }}>Qty: {r.productQty}</small>}
                          {r.productNameList && <small style={{ display: "block", color: "var(--muted)", maxWidth: 160 }}>{r.productNameList}</small>}
                        </>
                      )}
                    </td>
                    <td>{editing ? input("size", 70, "Size") : r.size || "—"}</td>
                    <td>
                      {editing ? (
                        <>
                          {input("total", 90, "Total")}
                          {input("deliveryCharge", 90, "Delivery")}
                          {input("paid", 90, "Paid")}
                          {(draft.productSku !== r.productSku || draft.productQty !== r.productQty) && <small style={{ display: "block", color: "#b45309" }}>Check the total</small>}
                        </>
                      ) : (
                        <>
                          <b>৳ {fmt(r.total)}</b><br />
                          <small style={{ color: "var(--muted)" }}>
                            {r.paid > 0 ? `Paid ৳${fmt(r.paid)} · ` : ""}COD ৳{fmt(due)}
                          </small>
                        </>
                      )}
                    </td>
                    <td>{editing ? input("customerName", 130, "Name") : <b>{r.customerName}</b>}</td>
                    <td>{editing ? input("phone", 120, "Phone") : r.phone || "—"}</td>
                    <td style={{ whiteSpace: "normal", minWidth: 170, maxWidth: 250 }}>
                      {editing ? (
                        <textarea value={draft.address ?? ""} aria-label="Address" rows={3} onChange={(e) => setDraft((d) => ({ ...d, address: e.target.value }))} onKeyDown={onKeys} style={{ width: 200, margin: 0, padding: "3px 6px", fontSize: 12 }} />
                      ) : r.address || "—"}
                    </td>
                    <td>{editing ? input("district", 100, "District") : r.district || "—"}</td>
                    <td style={{ whiteSpace: "normal", minWidth: 110, maxWidth: 190, color: r.note ? "#92400e" : "var(--muted)" }}>
                      {editing ? input("note", 150, "Note") : r.note || "—"}
                    </td>
                    <td>{editing ? choose("courier", 100, "Courier", ["", "Pathao", "Steadfast", "Carrybee", "RedX", "Other"]) : r.courierName || "—"}</td>
                    <td>
                      <span className="badge warn">{r.status || "Pending"}</span>
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6, flexWrap: "nowrap", alignItems: "center" }}>
                        {editing ? (
                          <>
                            <button type="button" className="btn" disabled={saving} onClick={() => void saveEdit()} style={{ padding: "3px 10px", fontSize: 11.5 }}>{saving ? "Saving…" : "Save"}</button>
                            <button type="button" className="btn secondary" disabled={saving} onClick={cancelEdit} style={{ padding: "3px 8px", fontSize: 11.5 }}>Cancel</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn secondary" onClick={() => startEdit(r)} style={{ padding: "3px 8px", fontSize: 11.5 }}>✏️ Edit</button>
                            <Link href={`/sales/${r.id}`} title="Open the full order page" style={{ fontSize: 11.5 }}>Open ↗</Link>
                          </>
                        )}
                        {!editing && canSendToSheet && (
                          <form action={sendAction} style={{ margin: 0 }}>
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <input type="hidden" name="ids" value={r.id} />
                            <button className="btn" style={{ padding: "3px 8px", fontSize: 11.5 }}>→ Sheet</button>
                          </form>
                        )}
                        {!editing && canSendToSheet && (
                          <form action={deleteAction} style={{ margin: 0 }}>
                            <input type="hidden" name="id" value={r.id} />
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <button className="link" type="submit">Delete</button>
                          </form>
                        )}
                      </div>
                      {editing && error && <small style={{ display: "block", color: "#b91c1c", whiteSpace: "normal", maxWidth: 190 }}>{error}</small>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
