"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ALL_STATUSES, ORDER_STATUSES } from "@/lib/util";

export type PhoneMatchItem = {
  id: number;
  invoiceNo: string;
  date: string;
  customerName: string;
  phone: string;
  total: number;
  status: string;
  courier: string;
};

export type SaleRow = {
  id: number;
  invoiceNo: string;
  date: string;
  billDate: string;
  customerName: string;
  phone: string;
  address: string;
  status: string;
  paymentMode: string;
  total: number;
  paid: number;
  courier: string;
  trackingNo: string;
  printedAt: string | null;
  printCount?: number;
  orderCountLabel: string;
  sameDayDup: boolean;
  phoneMatches: PhoneMatchItem[];
  successRate: number | null;
  settledCount: number;
  deliveredCount: number;
  callCount: number;
  callStatus: string;
  initiateBy?: string;
  pageName?: string;
};

export default function SalesTableClient({
  rows,
  bulkAction,
  inlineStatusAction,
  markPrintedAction,
  resendPathaoAction,
  deleteAction,
  targetPageName = "",
  returnTo = "/sales",
  readOnlyStatus = false,
}: {
  rows: SaleRow[];
  bulkAction: (f: FormData) => Promise<void>;
  inlineStatusAction: (f: FormData) => Promise<void>;
  markPrintedAction: (f: FormData) => Promise<void>;
  resendPathaoAction?: (f: FormData) => Promise<void>;
  deleteAction?: (f: FormData) => Promise<void>;
  targetPageName?: string;
  returnTo?: string;
  readOnlyStatus?: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<number[]>([]);
  const [dupListFor, setDupListFor] = useState<{ phone: string; items: PhoneMatchItem[] } | null>(null);
  const [callStateMap, setCallStateMap] = useState<Record<number, { count: number; status: string }>>({});
  const allChecked = rows.length > 0 && selected.length === rows.length;
  const fmt = (n: number) => new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(n);

  function waPhone(raw: string): string {
    const d = raw.replace(/\D/g, "");
    if (d.startsWith("880")) return d;
    if (d.startsWith("0")) return `88${d}`;
    return d.length === 10 ? `880${d}` : d;
  }

  async function logCall(id: number, callStatus?: string, increment = false) {
    try {
      const res = await fetch("/api/orders/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, callStatus, increment }),
      });
      if (res.ok) {
        const json = (await res.json()) as { callCount: number; callStatus: string };
        setCallStateMap((prev) => ({ ...prev, [id]: { count: json.callCount, status: json.callStatus } }));
      }
    } catch {
      // ignore
    }
  }

  function toggleAll() {
    setSelected(allChecked ? [] : rows.map((r) => r.id));
  }
  function toggleOne(id: number) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  return (
    <>
      <div className="toolbar" style={{ alignItems: "center", gap: 8 }}>
        <button
          type="button"
          className="btn"
          disabled={selected.length === 0}
          onClick={() => router.push(`/sales/bulk-print?ids=${selected.join(",")}`)}
        >
          Bulk Print Selected ({selected.length})
        </button>
        <Link href="/sales/bulk-print" className="btn secondary">
          Print Unprinted
        </Link>

        {!readOnlyStatus && (
          <>
            <form action={bulkAction} style={{ display: "inline-flex", margin: 0 }}>
              <input type="hidden" name="returnTo" value={returnTo} />
              <input type="hidden" name="bulkAction" value="send_to_sheet" />
              {targetPageName && <input type="hidden" name="targetPageName" value={targetPageName} />}
              {selected.map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
              <button className="btn secondary" disabled={selected.length === 0}>
                Send Selected to Order Sheet ({selected.length})
              </button>
            </form>

            <form action={bulkAction} className="toolbar" style={{ marginBottom: 0 }}>
              <input type="hidden" name="returnTo" value={returnTo} />
              {targetPageName && <input type="hidden" name="targetPageName" value={targetPageName} />}
              {selected.map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
              <select name="bulkAction" defaultValue="">
                <option value="">Other Bulk Actions ({selected.length} selected)...</option>
                <option value="send_to_sheet">Send to Order Sheet (Confirmed)</option>
                <option value="print">Bulk Print Selected</option>
                <option value="steadfast">Steadfast Bulk Order</option>
                <option value="pathao">Pathao Bulk Order</option>
                {ORDER_STATUSES.map((s) => <option key={s} value={s}>Set Status: {s}</option>)}
              </select>
              <button className="btn secondary" disabled={selected.length === 0}>Apply</button>
            </form>
          </>
        )}
      </div>

      <div className="card">
        <table>
          <thead>
            <tr>
              <th><input type="checkbox" checked={allChecked} onChange={toggleAll} /></th>
              <th>Order / Invoice</th>
              <th>Customer</th>
              <th>Payment</th>
              <th>Print Status</th>
              <th>Courier</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => {
              const due = Math.max(0, o.total - o.paid);
              const hasMatches = o.phoneMatches.length > 1;
              return (
                <tr key={o.id} style={{ background: o.sameDayDup ? "#fef2f2" : undefined }}>
                  <td><input type="checkbox" checked={selected.includes(o.id)} onChange={() => toggleOne(o.id)} /></td>
                  <td>
                    <Link href={`/sales/${o.id}`}><b>{o.invoiceNo}</b></Link><br />
                    <small style={{ color: "var(--muted)" }} title={`Bill date (order date: ${o.date})`}>{o.billDate}</small>{" "}
                    {hasMatches ? (
                      <button
                        type="button"
                        className="badge info"
                        style={{ border: "none", cursor: "pointer" }}
                        title="Click to view all orders with this phone number"
                        onClick={() => setDupListFor({ phone: o.phone, items: o.phoneMatches })}
                      >
                        {o.orderCountLabel}
                      </button>
                    ) : (
                      <span className="badge info">{o.orderCountLabel}</span>
                    )}
                    {o.initiateBy && (
                      <>
                        {" "}
                        <span className="badge" title="Entered by">{o.initiateBy}</span>
                      </>
                    )}
                    {o.sameDayDup && (
                      <>
                        {" "}
                        <button
                          type="button"
                          className="badge bad"
                          style={{ border: "none", cursor: "pointer" }}
                          title="Click to view duplicate phone order list"
                          onClick={() => setDupListFor({ phone: o.phone, items: o.phoneMatches })}
                        >
                          Same-day duplicate
                        </button>
                      </>
                    )}
                  </td>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <b>{o.customerName}</b>
                      {o.successRate !== null ? (
                        <span
                          className={`badge ${o.successRate >= 80 ? "ok" : o.successRate >= 50 ? "warn" : "bad"}`}
                          title={`${o.deliveredCount}/${o.settledCount} delivered vs returned/cancelled`}
                        >
                          {o.successRate}% ({o.deliveredCount}/{o.settledCount})
                        </span>
                      ) : (
                        <span className="badge info">New</span>
                      )}
                    </div>
                    {o.phone && (
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 2 }}>
                        {hasMatches ? (
                          <button
                            type="button"
                            className="link"
                            style={{ padding: 0, color: o.sameDayDup ? "#dc2626" : undefined, fontWeight: 600 }}
                            onClick={() => setDupListFor({ phone: o.phone, items: o.phoneMatches })}
                          >
                            {o.phone}
                          </button>
                        ) : (
                          <a href={`tel:${o.phone}`}>{o.phone}</a>
                        )}
                        <a
                          href={`tel:${o.phone}`}
                          className="btn secondary"
                          style={{ padding: "1px 6px", fontSize: 11 }}
                          onClick={() => void logCall(o.id, undefined, true)}
                        >
                          Call
                        </a>
                        <a
                          href={`https://wa.me/${waPhone(o.phone)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn secondary"
                          style={{ padding: "1px 6px", fontSize: 11 }}
                          onClick={() => void logCall(o.id, undefined, true)}
                        >
                          WA
                        </a>
                        <select
                          value={callStateMap[o.id]?.status ?? o.callStatus}
                          onChange={(e) => void logCall(o.id, e.target.value, false)}
                          style={{ padding: "1px 4px", fontSize: 11 }}
                          title={`Calls logged: ${callStateMap[o.id]?.count ?? o.callCount}`}
                        >
                          {["Not Called", "Tried 1x", "Tried 2x", "Tried 3x+", "Talked", "No Response"].map((cs) => (
                            <option key={cs} value={cs}>{cs}</option>
                          ))}
                        </select>
                      </div>
                    )}
                    {o.address && <small style={{ color: "var(--muted)", display: "block", marginTop: 2 }}>{o.address}</small>}
                  </td>
                  <td>
                    <b>৳ {fmt(o.total)}</b><br />
                    <small>Paid: ৳ {fmt(o.paid)} · Due: ৳ {fmt(due)}</small><br />
                    <span className={`badge ${due === 0 ? "ok" : "warn"}`}>{due === 0 ? "Paid" : o.paymentMode}</span>
                  </td>
                  <td>
                    {(() => {
                      const pCount = o.printCount ?? (o.printedAt ? 1 : 0);
                      if (pCount > 0 || o.printedAt) {
                        const label = pCount > 1 ? `Printed (${pCount})` : "Printed";
                        return (
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <span className="badge ok" title={o.printedAt ? `Last printed at ${o.printedAt}` : undefined}>{label}</span>
                            <Link href={`/sales/bulk-print?ids=${o.id}`} className="btn secondary" style={{ padding: "3px 8px", fontSize: 11 }}>
                              Single Print
                            </Link>
                          </div>
                        );
                      }
                      return (
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <span className="badge warn">Not Printed</span>
                          <Link href={`/sales/bulk-print?ids=${o.id}`} className="btn secondary" style={{ padding: "3px 8px", fontSize: 11 }}>
                            Single Print
                          </Link>
                        </div>
                      );
                    })()}
                  </td>
                  <td>{o.courier ? <><b>{o.courier}</b><br /><small>{o.trackingNo}</small></> : "—"}</td>
                  <td>
                    {readOnlyStatus ? (
                      <span className={`badge ${o.status === "Delivered" ? "ok" : o.status === "Returned" || o.status === "Cancelled" || o.status === "Hold" || o.status === "Pickup Failed" ? "bad" : "info"}`}>
                        {o.status || "—"}
                      </span>
                    ) : (
                      <form action={inlineStatusAction} style={{ margin: 0 }}>
                        <input type="hidden" name="id" value={o.id} />
                        <input type="hidden" name="returnTo" value={returnTo} />
                        <select name="status" defaultValue={o.status} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
                          {o.status === "" && <option value="">(Blank — Pending)</option>}
                          {ALL_STATUSES.map((s) => <option key={s}>{s}</option>)}
                        </select>
                      </form>
                    )}
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      <Link href={`/sales/${o.id}`} className="btn secondary" style={{ padding: "5px 10px", fontSize: 12 }}>
                        Edit / Invoice
                      </Link>
                      {deleteAction && (
                        <form action={deleteAction} style={{ margin: 0 }}>
                          <input type="hidden" name="id" value={o.id} />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <button className="link" style={{ padding: "4px 6px", fontSize: 12 }}>
                            Delete
                          </button>
                        </form>
                      )}
                      {(o.status === "Hold" || o.status === "Pickup Failed") && resendPathaoAction && (
                        <form action={resendPathaoAction} style={{ margin: 0 }}>
                          <input type="hidden" name="id" value={o.id} />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <button className="btn" style={{ padding: "5px 10px", fontSize: 12 }}>
                            Re-send Pathao
                          </button>
                        </form>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p>No orders match this filter.</p>}
      </div>

      {dupListFor && (
        <div
          style={{
            position: "fixed", inset: 0, background: "rgba(15, 23, 42, 0.55)", zIndex: 210,
            display: "flex", justifyContent: "center", alignItems: "center", padding: 16,
          }}
          onClick={(e) => { if (e.target === e.currentTarget) setDupListFor(null); }}
        >
          <div style={{ background: "#fff", borderRadius: 10, maxWidth: 640, width: "100%", padding: 16, boxShadow: "0 18px 40px rgba(0,0,0,.28)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--line)", paddingBottom: 8, marginBottom: 10 }}>
              <div>
                <b style={{ color: "var(--teal)" }}>Orders for Phone: {dupListFor.phone}</b>
                <br />
                <small style={{ color: "var(--muted)" }}>Matched by last 10 digits ({dupListFor.items.length} orders)</small>
              </div>
              <button type="button" className="btn secondary" onClick={() => setDupListFor(null)}>✕</button>
            </div>
            <table style={{ fontSize: 13 }}>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>Amount</th>
                  <th>Delivery Status</th>
                  <th>Date / Invoice</th>
                </tr>
              </thead>
              <tbody>
                {dupListFor.items.map((m) => (
                  <tr key={m.id}>
                    <td>{m.customerName}</td>
                    <td>{m.phone}</td>
                    <td><b>৳ {fmt(m.total)}</b></td>
                    <td>
                      <span className={`badge ${m.status === "Delivered" ? "ok" : m.status === "Returned" || m.status === "Cancelled" ? "bad" : "info"}`}>
                        {m.status}
                      </span>
                      {m.courier ? <small style={{ color: "var(--muted)", marginLeft: 4 }}>({m.courier})</small> : null}
                    </td>
                    <td>
                      <Link href={`/sales/${m.id}`} onClick={() => setDupListFor(null)}><b>{m.invoiceNo}</b></Link>
                      <br /><small style={{ color: "var(--muted)" }}>{m.date}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
