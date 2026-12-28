"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import type { OrderSheetRow } from "@/components/OrderSheetClient";
import type { DupColor } from "@/components/CustomerHistoryModal";
import type { CellMeta, MetaMap } from "@/lib/order-cell-meta";
import { ORDER_STATUSES } from "@/lib/util";
import { TONES, toneOf } from "@/lib/status-tones";
import RowFilterBar from "@/components/RowFilterBar";
import { applyRowFilters, type RowFilter } from "@/lib/row-filters";

/** Cards and Rows views of the order sheet: the same orders and auto-save, colour-coded, with action buttons. */

const PAGE = 60;

/** First phone number in the cell as 8801XXXXXXXXX, or "" when there is none. */
function intlPhone(phone: string): string {
  const first = String(phone).split(/[,/;|]+/)[0]?.replace(/\D/g, "") ?? "";
  const ten = first.slice(-10);
  return ten.length === 10 && ten.startsWith("1") ? `880${ten}` : "";
}

const money = (n: number) => `৳${new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(Number(n) || 0)}`;

type MapAt = { id: number; query: string; x: number; y: number };

/** The final "checked" flag of an order is kept with the cell notes, under this key. */
export const CHECKED_KEY = "_checked";

// Saved in this order, so a value typed by hand wins over one worked out from an earlier field.
const FIELDS: { key: keyof OrderSheetRow; label: string; number?: boolean; wide?: boolean; options?: string[] }[] = [
  { key: "customerName", label: "Customer name" },
  { key: "phone", label: "Phone" },
  { key: "address", label: "Address", wide: true },
  { key: "district", label: "District" },
  { key: "productSku", label: "Product SKU" },
  { key: "productQty", label: "Qty" },
  { key: "size", label: "Size" },
  { key: "courier", label: "Delivery method", options: ["", "Pathao", "Steadfast", "Carrybee", "RedX", "Other"] },
  { key: "trackingNo", label: "Tracking no" },
  { key: "total", label: "Product price", number: true },
  { key: "deliveryCharge", label: "Delivery charge", number: true },
  { key: "paid", label: "Paid", number: true },
  { key: "discount", label: "Discount", number: true },
];

type Change = { key: keyof OrderSheetRow; value: string | number };

/**
 * Edit mode of one card. Only the fields actually typed in are saved: with Save for a single card,
 * or field by field as each is left when `live` (Edit all).
 */
function EditForm({ r, live, onSave, onCancel }: { r: OrderSheetRow; live: boolean; onSave: (changes: Change[]) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<Partial<Record<string, string>>>({});
  const toChange = (f: (typeof FIELDS)[number], v: string | undefined): Change | null =>
    v === undefined || v === String(r[f.key] ?? "") ? null : { key: f.key, value: f.number ? Number(v.replace(/,/g, "")) || 0 : v };
  const drop = (k: string) => setDraft((d) => { const next = { ...d }; delete next[k]; return next; });
  const commit = (f: (typeof FIELDS)[number], v: string | undefined) => {
    const change = toChange(f, v);
    if (change) onSave([change]);
    drop(String(f.key));
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const changes: Change[] = [];
    for (const f of FIELDS) {
      const change = toChange(f, draft[String(f.key)]);
      if (change) changes.push(change);
    }
    if (live) { if (changes.length > 0) onSave(changes); setDraft({}); }
    else onSave(changes);
  };
  return (
    <form className="om-form" onSubmit={submit} onKeyDown={(e) => { if (e.key !== "Escape") return; if (live) setDraft({}); else onCancel(); }}>
      {FIELDS.map((f) => {
        const k = String(f.key);
        const value = draft[k] ?? String(r[f.key] ?? "");
        const change = (v: string) => setDraft((d) => ({ ...d, [k]: v }));
        return (
          <label key={k} className={f.wide ? "wide" : undefined}>
            <span>{f.label}</span>
            {f.options ? (
              <select value={value} onChange={(e) => (live ? commit(f, e.target.value) : change(e.target.value))}>
                {(f.options.includes(value) ? f.options : [value, ...f.options]).map((o) => <option key={o} value={o}>{o || "—"}</option>)}
              </select>
            ) : (
              <input
                value={value}
                inputMode={f.number ? "decimal" : undefined}
                onChange={(e) => change(e.target.value)}
                onBlur={live ? () => commit(f, draft[k]) : undefined}
                onKeyDown={live ? (e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } } : undefined}
              />
            )}
          </label>
        );
      })}
      {live ? (
        <div className="om-form-actions wide"><small>COD <b>{money(r.cod)}</b> · saves when you leave a field</small></div>
      ) : (
        <div className="om-form-actions wide">
          <button type="submit" className="btn">Save</button>
          <button type="button" className="btn secondary" onClick={onCancel}>Cancel</button>
        </div>
      )}
    </form>
  );
}

/** "2026-12-27 03:10" (UTC) shown in Bangladesh time. */
function bdTime(at?: string): string {
  const d = new Date(`${String(at ?? "").replace(" ", "T")}Z`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
}

export default function OrderSheetModern({
  layout,
  rows,
  selectedIds,
  dupCounts,
  dupSerials,
  dupInfos,
  dupColors,
  dupColoursOn,
  dirtyIds,
  onToggle,
  onUpdate,
  onOpenDup,
  onOpenInSheet,
  meta,
  onSaveFields,
  onCheck,
  tools,
}: {
  layout: "cards" | "rows";
  rows: OrderSheetRow[];
  selectedIds: number[];
  dupCounts: Map<string, number>;
  /** Each order's place among the orders of its number (1 = oldest), and that number's order list. */
  dupSerials: Map<number, number>;
  dupInfos: Map<string, string>;
  dupColors: Map<string, DupColor>;
  dupColoursOn: boolean;
  dirtyIds: Set<number>;
  onToggle: (id: number) => void;
  onUpdate: (id: number, key: keyof OrderSheetRow, val: string) => void;
  onOpenDup: (p10: string) => void;
  onOpenInSheet: (id: number) => void;
  meta: MetaMap;
  onSaveFields: (id: number, changes: Change[]) => void;
  onCheck: (id: number, checked: boolean) => void;
  tools: React.ReactNode;
}) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [map, setMap] = useState<MapAt | null>(null);
  const [copied, setCopied] = useState(0);
  const [editIds, setEditIds] = useState<number[]>([]);
  const [editAll, setEditAll] = useState(false);
  // True once the list is scrolled past the top: the sticky bar then also carries the main buttons.
  const [stuck, setStuck] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = top.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => setStuck(!e[0].isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  // Opens on what is still left to check; another choice is remembered per browser.
  const [flag, setFlag] = useState<"todo" | "done" | "all">("todo");
  useEffect(() => { try { const v = localStorage.getItem("sheetCheckFilter"); if (v === "done" || v === "all") setFlag(v); } catch { /* unchecked only */ } }, []);
  const pickFlag = (v: "todo" | "done" | "all") => {
    setFlag(v);
    try { localStorage.setItem("sheetCheckFilter", v); } catch { /* not remembered */ }
  };
  const checkedOf = (id: number): CellMeta | undefined => meta[id]?.[CHECKED_KEY];
  const matchesFlag = (r: OrderSheetRow) => flag === "all" || Boolean(checkedOf(r.id)) === (flag === "done");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const more = useRef<HTMLDivElement>(null);

  // Filters built by the user, remembered per browser.
  const [filters, setFilters] = useState<RowFilter[]>([]);
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem("sheetRowFilters") ?? "[]"); if (Array.isArray(v)) setFilters(v); } catch { /* none */ } }, []);
  const pickFilters = (next: RowFilter[]) => {
    setFilters(next);
    try { localStorage.setItem("sheetRowFilters", JSON.stringify(next)); } catch { /* not remembered */ }
  };

  const searched = useMemo(() => {
    const text = q.trim().toLowerCase();
    const kept = applyRowFilters(rows, filters);
    if (!text) return kept;
    return kept.filter((r) =>
      [r.queryNo, r.invoiceNo, r.websiteOrderNo, r.customerName, r.phone, r.address, r.district, r.productNameList, r.productSku, r.trackingNo, r.note, r.pageName]
        .some((v) => String(v ?? "").toLowerCase().includes(text)));
  }, [rows, q, filters]);

  const flagged = searched.filter(matchesFlag);
  const counts = (() => {
    const m = new Map<string, number>();
    for (const r of flagged) m.set(r.status || "New", (m.get(r.status || "New") ?? 0) + 1);
    const known = Object.keys(TONES);
    return [...m].sort((a, b) => (known.indexOf(a[0]) + 1 || 99) - (known.indexOf(b[0]) + 1 || 99));
  })();

  const byStatus = status === null ? searched : searched.filter((r) => (r.status || "New") === status);
  const doneCount = byStatus.filter((r) => checkedOf(r.id)).length;
  const list = byStatus.filter(matchesFlag);
  const shown = list.slice(0, limit);
  const codTotal = list.reduce((s, r) => s + (Number(r.cod) || 0), 0);

  useEffect(() => { setLimit(PAGE); }, [q, status, flag, filters]);

  // Draws more cards as the bottom comes into view.
  useEffect(() => {
    const el = more.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) setLimit((n) => n + PAGE); }, { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [list.length, limit]);

  const cancelTimer = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => cancelTimer, []);

  function placeMap(el: HTMLElement, r: OrderSheetRow): MapAt {
    const box = el.getBoundingClientRect();
    const w = 320, h = 270;
    const x = Math.max(8, Math.min(box.left, window.innerWidth - w - 8));
    const y = box.bottom + h + 8 > window.innerHeight ? Math.max(8, box.top - h - 6) : box.bottom + 6;
    const parts = [r.address, String(r.district || ""), "Bangladesh"].filter((v) => v.trim() !== "");
    return { id: r.id, query: parts.join(", "), x, y };
  }

  // A short pause before opening, so sweeping the mouse across cards does not load maps.
  const hoverMap = (el: HTMLElement, r: OrderSheetRow) => {
    cancelTimer();
    timer.current = setTimeout(() => setMap(placeMap(el, r)), 350);
  };
  const leaveMap = () => {
    cancelTimer();
    timer.current = setTimeout(() => setMap(null), 250);
  };

  // The popup is placed once, so it closes when the page scrolls under it.
  useEffect(() => {
    if (!map) return;
    const close = () => setMap(null);
    window.addEventListener("scroll", close, true);
    return () => window.removeEventListener("scroll", close, true);
  }, [map]);

  return (
    <div className="om">
      <div ref={top} style={{ height: 1 }} />
      <div className={`om-stick ${stuck ? "stuck" : ""}`}>
      <div className="om-top">
        <input className="om-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 Search name, phone, address, invoice, product…" />
        <div className="om-total"><b>{list.length}</b> orders · COD <b>{money(codTotal)}</b></div>
        <button
          type="button"
          className={`btn ${editAll ? "" : "secondary"}`}
          aria-pressed={editAll}
          title="Open every unchecked order for typing"
          onClick={() => { setEditAll((v) => !v); setEditIds([]); }}
        >{editAll ? "✓ Done editing" : "✏️ Edit all"}</button>
        {stuck && (
          <div className="om-tools">
            {tools}
            <button type="button" className="btn secondary" title="Back to top" onClick={() => top.current?.scrollIntoView({ behavior: "smooth", block: "center" })}>↑ Top</button>
          </div>
        )}
      </div>

      <RowFilterBar rows={rows} filters={filters} onChange={pickFilters} />

      <div className="om-filters">
      <div className="om-flags">
        {([["todo", `⚑ Unchecked (${byStatus.length - doneCount})`], ["done", `✔ Checked (${doneCount})`], ["all", `All (${byStatus.length})`]] as const).map(([k, label]) => (
          <button key={k} type="button" className={flag === k ? "on" : ""} aria-pressed={flag === k} onClick={() => pickFlag(k)}>{label}</button>
        ))}
      </div>

      <div className="om-chips">
        <button type="button" className={`om-chip ${status === null ? "on" : ""}`} style={{ "--c": "#0f4c46", "--s": "#e6f2f0" } as React.CSSProperties} onClick={() => setStatus(null)}>
          All <span>{flagged.length}</span>
        </button>
        {counts.map(([s, n]) => {
          const [c, soft] = toneOf(s);
          return (
            <button key={s} type="button" className={`om-chip ${status === s ? "on" : ""}`} style={{ "--c": c, "--s": soft } as React.CSSProperties} onClick={() => setStatus(status === s ? null : s)}>
              {s} <span>{n}</span>
            </button>
          );
        })}
      </div>

      </div>
      </div>

      <div className={`om-grid ${layout === "rows" ? "om-list" : ""}`}>
        {shown.map((r) => {
          const [c, soft] = toneOf(r.status);
          const tel = intlPhone(r.phone);
          const p10 = String(r.phone).replace(/\D/g, "").slice(-10);
          const dup = dupCounts.get(p10) ?? 0;
          const color = dupColors.get(p10);
          const done = checkedOf(r.id);
          const single = !done && !editAll && editIds.includes(r.id);
          const editing = !done && (editAll || single);
          const stopEdit = () => setEditIds((ids) => ids.filter((x) => x !== r.id));
          const statusOptions = ORDER_STATUSES.includes(r.status) ? ORDER_STATUSES : [r.status, ...ORDER_STATUSES].filter(Boolean);
          return (
            <article key={r.id} className={`om-card ${dirtyIds.has(r.id) ? "dirty" : ""} ${done ? "done" : ""} ${editing ? "editing" : ""}`} style={{ "--c": c, "--s": soft } as React.CSSProperties}>
              <header>
                <label className="om-ref">
                  <input type="checkbox" checked={selectedIds.includes(r.id)} onChange={() => onToggle(r.id)} />
                  <b>{r.invoiceNo || `Q ${r.queryNo || r.id}`}</b>
                </label>
                <select className="om-status" disabled={Boolean(done)} value={r.status || "New"} onChange={(e) => onUpdate(r.id, "status", e.target.value)} aria-label="Order status">
                  {statusOptions.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </header>
              <div className="om-meta">{[r.date, r.pageName, r.initiateBy].filter(Boolean).join(" · ")}</div>

              {editing && <EditForm key={editAll ? "all" : "one"} r={r} live={editAll} onCancel={stopEdit} onSave={(changes) => { onSaveFields(r.id, changes); stopEdit(); }} />}

              {!editing && (
              <>
              <div className="om-who">
                <span className="om-avatar">{(r.customerName || "?").trim().charAt(0).toUpperCase()}</span>
                <div>
                  <b>{r.customerName || "No name"}</b>
                  <div className="om-phone">
                    {r.phone || "No phone"}
                    {dup > 1 && (
                      <button type="button" className="om-dup" title={`Order ${dupSerials.get(r.id) ?? 1} of ${dup} from this number:\n${dupInfos.get(p10) ?? ""}`} onClick={() => onOpenDup(p10)} style={dupColoursOn && color ? { background: color.bg, borderColor: color.fg, color: color.fg } : undefined}>{dupSerials.get(r.id) ?? 1}/{dup}</button>
                    )}
                  </div>
                </div>
              </div>

              <div className="om-address">{[r.address, r.district].filter(Boolean).join(" — ") || "No address"}</div>

              <div className="om-actions">
                {tel && <a className="om-act call" href={`tel:+${tel}`} title="Call">📞<span className="om-lbl"> Call</span></a>}
                {tel && <a className="om-act wa" href={`https://wa.me/${tel}`} target="_blank" rel="noreferrer" title="WhatsApp">💬<span className="om-lbl"> WhatsApp</span></a>}
                {r.address && (
                  <button
                    type="button"
                    className="om-act loc"
                    onMouseEnter={(e) => hoverMap(e.currentTarget, r)}
                    onMouseLeave={leaveMap}
                    onClick={(e) => { cancelTimer(); setMap(placeMap(e.currentTarget, r)); }}
                  >📍<span className="om-lbl"> Map</span></button>
                )}
                {(r.phone || r.address) && (
                  <button
                    type="button"
                    className="om-act"
                    title="Copy name, phone and address"
                    onClick={() => { void navigator.clipboard?.writeText([r.customerName, r.phone, r.address].filter(Boolean).join("\n")).then(() => { setCopied(r.id); setTimeout(() => setCopied(0), 1500); }); }}
                  >{copied === r.id ? "✓" : "📋"}<span className="om-lbl">{copied === r.id ? " Copied" : " Copy"}</span></button>
                )}
              </div>

              <div className="om-product">
                {r.productNameList || r.productSku || "No product"}
                {(r.size || r.productQty) && <small>{[r.size && `Size ${r.size}`, r.productQty && `Qty ${r.productQty}`].filter(Boolean).join(" · ")}</small>}
              </div>

              <div className="om-money">
                <div><span>Price</span><b>{money(r.total)}</b></div>
                <div><span>Delivery</span><b>{money(r.deliveryCharge)}</b></div>
                <div><span>Paid</span><b>{money(r.paid)}</b></div>
                <div className="cod"><span>COD</span><b>{money(r.cod)}</b></div>
              </div>
              </>
              )}

              <input
                key={String(r.note)}
                className="om-note"
                disabled={Boolean(done)}
                defaultValue={r.note}
                placeholder="Add a note…"
                onBlur={(e) => { if (e.target.value !== r.note) onUpdate(r.id, "note", e.target.value); }}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
              />

              <div className="om-final">
                {done ? (
                  <>
                    <span>✔ Checked by <b>{done.noteBy}</b>{bdTime(done.noteAt) && ` · ${bdTime(done.noteAt)}`}</span>
                    <button type="button" className="undo" onClick={() => { if (window.confirm("Remove the checked mark and unlock this card?")) onCheck(r.id, false); }}>Uncheck</button>
                  </>
                ) : (
                  <>
                    {!editAll && <button type="button" className="edit" onClick={() => (single ? stopEdit() : setEditIds((ids) => [...ids, r.id]))}>{single ? "✕ Close" : "✏️ Edit"}</button>}
                    <button type="button" className="check" disabled={single} onClick={() => onCheck(r.id, true)}>✔ Mark checked</button>
                  </>
                )}
              </div>

              <footer>
                <span>{[r.courier, r.trackingNo].filter(Boolean).join(" · ") || "Not sent to courier"}</span>
                <button type="button" onClick={() => onOpenInSheet(r.id)}>Open in sheet ↗</button>
              </footer>
            </article>
          );
        })}
      </div>

      {list.length === 0 && <div className="om-empty">{flag === "todo" && byStatus.length > 0 ? "✔ Everything here is checked." : "No orders match."}</div>}
      {shown.length < list.length && <div ref={more} className="om-empty">Loading more…</div>}

      {map && (
        <div className="om-map" style={{ left: map.x, top: map.y }} onMouseEnter={cancelTimer} onMouseLeave={leaveMap}>
          <iframe key={map.id} title="Customer location" loading="lazy" referrerPolicy="no-referrer" src={`https://maps.google.com/maps?q=${encodeURIComponent(map.query)}&z=14&output=embed`} />
          <div>
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(map.query)}`} target="_blank" rel="noreferrer">Open in Google Maps ↗</a>
            <button type="button" onClick={() => setMap(null)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
