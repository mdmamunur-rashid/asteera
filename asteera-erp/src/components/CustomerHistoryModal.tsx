"use client";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import type { DupOrder } from "@/components/DuplicatesModalClient";

/** One colour per repeat customer: the phone cell, the count badge and this window share it. */
export type DupColor = { bg: string; fg: string };
export const DUP_COLORS: DupColor[] = [
  { bg: "#fee2e2", fg: "#b91c1c" },
  { bg: "#ffedd5", fg: "#c2410c" },
  { bg: "#fef9c3", fg: "#a16207" },
  { bg: "#dcfce7", fg: "#15803d" },
  { bg: "#cffafe", fg: "#0e7490" },
  { bg: "#e0e7ff", fg: "#4338ca" },
  { bg: "#f3e8ff", fg: "#7e22ce" },
  { bg: "#fce7f3", fg: "#be185d" },
];

export type HistoryOrder = DupOrder & { queryNo?: string; discount?: number };

type Log = { id: number; at: string; user: string; field: string; label: string; oldValue: string; newValue: string };

const fmt = (n: number) => new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(n);
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true });
const badgeOf = (status: string) => (status === "Delivered" ? "ok" : status === "Returned" || status === "Cancelled" ? "bad" : "info");

export default function CustomerHistoryModal({ phone10, orders, color, acceptAction, deleteAction, onClose }: {
  phone10: string;
  orders: HistoryOrder[];
  color: DupColor;
  acceptAction: (formData: FormData) => void | Promise<void>;
  deleteAction: (formData: FormData) => void | Promise<void>;
  onClose: () => void;
}) {
  const [logs, setLogs] = useState<Record<number, Log[]>>({});
  const [loading, setLoading] = useState(true);
  const [allEdits, setAllEdits] = useState<number | null>(null);
  const idKey = orders.map((o) => o.id).join(",");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const ids = idKey ? idKey.split(",").slice(0, 25) : [];
    Promise.all(ids.map(async (id) => {
      try {
        const res = await fetch(`/api/history?orderId=${id}&limit=100`, { cache: "no-store" });
        const json = (await res.json()) as { rows?: Log[] };
        return [Number(id), json.rows ?? []] as const;
      } catch {
        return [Number(id), [] as Log[]] as const;
      }
    })).then((pairs) => {
      if (!alive) return;
      setLogs(Object.fromEntries(pairs));
      setLoading(false);
    });
    return () => { alive = false; };
  }, [idKey]);

  const sorted = [...orders].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const count = (test: (status: string) => boolean) => orders.filter((o) => test(o.status)).length;
  const delivered = count((s) => s === "Delivered");
  const partial = count((s) => s === "Partial Delivery");
  const returned = count((s) => s === "Returned");
  const cancelled = count((s) => s === "Cancelled");
  const open = orders.length - delivered - partial - returned - cancelled;
  const finished = delivered + partial + returned;
  const live = orders.filter((o) => o.status !== "Cancelled");
  const name = sorted[0]?.customerName || "Customer";

  const stat = (label: string, value: string | number, tone?: string) => (
    <div style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "6px 12px", minWidth: 92, background: "#fff" }}>
      <div style={{ fontSize: 10.5, color: "var(--muted)" }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 700, color: tone }}>{value}</div>
    </div>
  );

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(15, 23, 42, 0.65)", zIndex: 220, overflowY: "auto", padding: 24, display: "flex", justifyContent: "center", alignItems: "flex-start" }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div style={{ background: "#fff", borderRadius: 12, maxWidth: 900, width: "100%", boxShadow: "0 20px 50px rgba(0,0,0,.3)", overflow: "hidden" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "12px 20px", background: color.bg }}>
          <div>
            <h3 style={{ margin: 0, color: color.fg }}>{name} — {sorted[0]?.phone || phone10}</h3>
            <small style={{ color: color.fg }}>{orders.length} order(s) from this number</small>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {live.length > 1 && live.some((o) => o.dupAccepted !== 1) && (
              <form action={acceptAction} style={{ margin: 0 }}>
                <input type="hidden" name="returnTo" value="/sheet-edit?tab=orders" />
                {live.map((o) => <input key={o.id} type="hidden" name="ids" value={o.id} />)}
                <button className="btn secondary">Accept Duplication</button>
              </form>
            )}
            <button type="button" className="btn secondary" onClick={onClose}>Close ✕</button>
          </div>
        </div>

        <div style={{ padding: 20 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
            {stat("Orders", orders.length)}
            {stat("Delivered", delivered, "#15803d")}
            {partial > 0 && stat("Partial", partial, "#a16207")}
            {stat("In progress", open, "#1d4ed8")}
            {stat("Returned", returned, returned > 0 ? "#b91c1c" : undefined)}
            {stat("Cancelled", cancelled, cancelled > 0 ? "#b91c1c" : undefined)}
            {stat("Success rate", finished > 0 ? `${Math.round(((delivered + partial) / finished) * 100)}%` : "—")}
            {stat("Delivered value", `৳ ${fmt(orders.filter((o) => o.status === "Delivered").reduce((s, o) => s + o.total, 0))}`)}
          </div>

          {sorted.map((o) => {
            const all = logs[o.id] ?? [];
            const steps = all.filter((l) => l.field === "status" || l.field === "_row").slice().reverse();
            return (
              <div key={o.id} style={{ border: "1px solid var(--line)", borderLeftWidth: 3, borderLeftColor: color.fg, borderRadius: 8, padding: 12, marginBottom: 10, fontSize: 13, opacity: o.status === "Cancelled" ? 0.75 : 1 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <div>
                    <Link href={`/sales/${o.id}`}><b>{o.invoiceNo ? `#${o.invoiceNo}` : `Query ${o.queryNo || o.id}`}</b></Link>
                    <span style={{ color: "var(--muted)" }}> · {o.date}{o.pageName ? ` · ${o.pageName}` : ""}</span>
                  </div>
                  <span>
                    <span className={`badge ${badgeOf(o.status)}`}>{o.status || "New entry"}</span>{" "}
                    {o.dupAccepted === 1 && <span className="badge ok">Accepted</span>}
                  </span>
                </div>
                <div style={{ marginTop: 6 }}>
                  {o.items.length > 0 ? o.items.map((it) => `${it.sku} ${it.name} ${it.size} × ${fmt(it.qty)}`).join(", ") : "No product lines"}
                </div>
                <div><b>Price:</b> ৳ {fmt(o.total)}{o.discount ? <> · <b>Discount:</b> ৳ {fmt(o.discount)}</> : null} · <b>Paid:</b> ৳ {fmt(o.paid)} · <b>COD:</b> ৳ {fmt(o.status === "Cancelled" ? 0 : Math.max(0, o.total - o.paid))}</div>
                <div><b>Address:</b> {o.address || "—"}</div>
                <div><b>Courier:</b> {o.courier ? `${o.courier} (${o.trackingNo || "—"})` : "—"}</div>
                {o.note && <div><b>Note:</b> {o.note}</div>}

                <div style={{ marginTop: 8, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  {loading ? <small style={{ color: "var(--muted)" }}>Loading history…</small>
                    : steps.length === 0 ? <small style={{ color: "var(--muted)" }}>No status changes recorded for this order.</small>
                    : steps.map((l, i) => (
                      <React.Fragment key={l.id}>
                        {i > 0 && <span style={{ color: "var(--muted)" }}>→</span>}
                        <span style={{ background: "#f1f5f9", borderRadius: 6, padding: "2px 8px", fontSize: 11.5 }} title={l.user}>
                          <b>{l.field === "_row" ? l.label.replace(/[()]/g, "") : l.newValue || "New entry"}</b> · {when(l.at)} · {l.user}
                        </span>
                      </React.Fragment>
                    ))}
                </div>

                {allEdits === o.id && (
                  <table style={{ marginTop: 8, fontSize: 11.5 }}>
                    <thead><tr><th>When</th><th>Who</th><th>Field</th><th>From</th><th>To</th></tr></thead>
                    <tbody>
                      {all.map((l) => <tr key={l.id}><td>{when(l.at)}</td><td>{l.user}</td><td>{l.label}</td><td>{l.oldValue || "—"}</td><td>{l.newValue || "—"}</td></tr>)}
                    </tbody>
                  </table>
                )}

                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <Link href={`/sales/${o.id}`} className="btn secondary" style={{ padding: "4px 12px", fontSize: 12 }}>Open</Link>
                  {all.length > 0 && (
                    <button type="button" className="btn secondary" style={{ padding: "4px 12px", fontSize: 12 }} onClick={() => setAllEdits(allEdits === o.id ? null : o.id)}>
                      {allEdits === o.id ? "Hide edits" : `All edits (${all.length})`}
                    </button>
                  )}
                  <form action={deleteAction} style={{ margin: 0, marginLeft: "auto" }}>
                    <input type="hidden" name="id" value={o.id} />
                    <input type="hidden" name="returnTo" value="/sheet-edit?tab=orders" />
                    <button className="btn danger" style={{ padding: "4px 12px", fontSize: 12 }}>Delete</button>
                  </form>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
