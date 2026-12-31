"use client";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import type { DupOrder } from "@/components/DuplicatesModalClient";
import { BD_DISTRICTS, detectDistrict } from "@/lib/bd-districts";
import { ALL_STATUSES, ORDER_STATUSES } from "@/lib/util";
import HistoryRestoreButton from "@/components/HistoryRestoreButton";
import FormulaBar from "@/components/FormulaBar";
import OrderSheetModern, { CHECKED_KEY } from "@/components/OrderSheetModern";
import CustomerHistoryModal, { DUP_COLORS, type DupColor, type HistoryOrder } from "@/components/CustomerHistoryModal";
import CondFormatPanel from "@/components/CondFormatPanel";
import { condMatches, type CondRule } from "@/lib/cond-format";
import type { CellFmt, CellMeta, MetaMap } from "@/lib/order-cell-meta";
import { a1ToStable, colLetter, shiftStable, stableToA1 } from "@/lib/formula-refs";
import { evaluateFormulas, type FormulaMap } from "@/lib/sheet-formulas";
import { fillMissingCharges, syncAllPathaoInline } from "@/app/(app)/sales/pathao-actions";

export type SkuCatalogEntry = {
  sku: string;
  name: string;
  size: string;
  salePrice: number;
};

export type OrderSheetRow = {
  id: number;
  queryNo: string;
  websiteOrderNo: string;
  initiateBy: string;
  pageName: string;
  date: string;
  productNameList: string;
  productSku: string;
  productQty: string;
  size: string;
  total: number;
  deliveryCharge: number;
  paid: number;
  discount: number;
  cod: number;
  note: string;
  paymentMode: string;
  customerName: string;
  phone: string;
  address: string;
  district: string;
  status: string;
  courier: string;
  invoiceNo: string;
  trackingNo: string;
  billDate: string;
  courierFee: number;
  feeEst: number;
  pathaoDiscount?: number;
  codCharge: number;
  courierCost: number;
  courierPayable: number;
  courierPaid: number;
  dupAccepted: number;
  /** Values of user-created blank columns. */
  [custom: `custom_${string}`]: string | number;
};

type ColDef = {
  key: keyof OrderSheetRow;
  label: string;
  type?: "text" | "number" | "date" | "select";
  options?: string[];
  /** Custom dropdown list defined by users: values outside the list are kept as typed/pasted. */
  soft?: boolean;
  width: number;
  stickyLeft?: number;
};

export const BASE_COLUMNS: ColDef[] = [
  { key: "queryNo", label: "Query No", width: 82, stickyLeft: 36 },
  { key: "websiteOrderNo", label: "Website Order No", width: 120, stickyLeft: 118 },
  { key: "initiateBy", label: "Initiate By", width: 100 },
  { key: "pageName", label: "Page Name", width: 100 },
  { key: "date", label: "Order Date", type: "date", width: 120 },
  { key: "productNameList", label: "Product Name List", width: 185 },
  { key: "productSku", label: "Product SKU", width: 110 },
  { key: "productQty", label: "Product QTY", width: 90 },
  { key: "size", label: "Size", width: 85 },
  { key: "total", label: "Product Price", type: "number", width: 100 },
  { key: "deliveryCharge", label: "Delivery Charge", type: "number", width: 105 },
  { key: "paid", label: "Paid", type: "number", width: 85 },
  { key: "discount", label: "Discount", type: "number", width: 85 },
  { key: "cod", label: "COD", type: "number", width: 90 },
  { key: "note", label: "Note 1", width: 150 },
  { key: "paymentMode", label: "Payment Status", type: "select", options: ["COD", "Paid"], width: 110 },
  { key: "customerName", label: "Customer Name", width: 145 },
  { key: "phone", label: "Phone", width: 165 },
  { key: "address", label: "Customer Address", width: 200 },
  { key: "district", label: "District", width: 105 },
  { key: "status", label: "Order Status", type: "select", options: ALL_STATUSES, width: 120 },
  { key: "courier", label: "Delivery Method", type: "select", options: ["", "Pathao", "Steadfast", "Carrybee", "RedX", "Other"], width: 115 },
  { key: "invoiceNo", label: "Order Invoice No.", width: 130 },
  { key: "trackingNo", label: "Courier Tracking No", width: 135 },
  { key: "billDate", label: "Bill Date", type: "date", width: 120 },
  { key: "courierFee", label: "Pathao Delivery Fee", type: "number", width: 120 },
  { key: "pathaoDiscount", label: "Pathao Discount", type: "number", width: 110 },
  { key: "codCharge", label: "COD Charge", type: "number", width: 95 },
  { key: "courierCost", label: "Courier Cost", type: "number", width: 95 },
  { key: "courierPayable", label: "Courier Payable", type: "number", width: 105 },
  { key: "courierPaid", label: "Courier Paid", type: "number", width: 95 },
];

/** Which columns the sheet shows, in what order, and which are hidden / user-created. Shared by everyone. */
export type SheetLayout = { order: string[]; hidden: string[]; custom: { key: string; label: string }[]; dropdowns?: Record<string, string[]> };
const NO_DROPDOWN = new Set(["status", "paymentMode", "cod", "queryNo", "phone", "district", "courierPayable", "pathaoDiscount"]);

function resolveColumns(layout: SheetLayout): { visible: ColDef[]; hidden: ColDef[]; all: ColDef[] } {
  const customDefs: ColDef[] = layout.custom.map((c) => ({ key: c.key as keyof OrderSheetRow, label: c.label, width: 140 }));
  const known = new Map<string, ColDef>([...BASE_COLUMNS, ...customDefs].map((c) => [String(c.key), c]));
  const order: string[] = layout.order.filter((k, i, a) => known.has(k) && a.indexOf(k) === i);
  // Base columns missing from the saved order (never saved, or newly added by an update) go after their default predecessor.
  BASE_COLUMNS.forEach((b, i) => {
    const k = String(b.key);
    if (order.includes(k)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const pos = order.indexOf(String(BASE_COLUMNS[j].key));
      if (pos >= 0) { at = pos + 1; break; }
    }
    order.splice(at, 0, k);
  });
  for (const c of customDefs) if (!order.includes(String(c.key))) order.push(String(c.key));
  const hiddenSet = new Set(layout.hidden);
  const all = order.map((k) => {
    const base = known.get(k)!;
    const list = layout.dropdowns?.[k];
    if (!list || list.length === 0 || NO_DROPDOWN.has(k) || base.type === "select") return base;
    return { ...base, type: "select" as const, options: ["", ...list], soft: true };
  });
  const visible = all.filter((c) => !hiddenSet.has(String(c.key)));
  // The first two visible columns stay pinned to the left (row-number cell is 36px wide).
  let left = 36;
  const pinned = visible.map((c, i) => {
    const { stickyLeft: _drop, ...rest } = c;
    void _drop;
    if (i < 2) { const col: ColDef = { ...rest, stickyLeft: left }; left += c.width; return col; }
    return rest as ColDef;
  });
  return { visible: pinned, hidden: all.filter((c) => hiddenSet.has(String(c.key))), all };
}

type SelRange = { r1: number; c1: number; r2: number; c2: number };

function normSel(s: SelRange) {
  return {
    minR: Math.min(s.r1, s.r2),
    maxR: Math.max(s.r1, s.r2),
    minC: Math.min(s.c1, s.c2),
    maxC: Math.max(s.c1, s.c2),
  };
}

function last10Digits(phone: string): string {
  return phone.replace(/\D/g, "").slice(-10);
}

function normalizePhonePaste(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10 && digits.startsWith("1")) return "0" + digits;
  if (digits.length === 13 && digits.startsWith("880")) return digits.slice(2);
  return raw.trim();
}

const HEADER_ALIASES: Record<string, keyof OrderSheetRow> = {
  "query no": "queryNo", "query": "queryNo",
  "website order no": "websiteOrderNo", "web order no": "websiteOrderNo", "order no": "websiteOrderNo",
  "initiate by": "initiateBy", "moderator": "initiateBy",
  "page name": "pageName", "page": "pageName", "brand": "pageName", "website": "pageName",
  "order date": "date", "date": "date",
  "product name list": "productNameList", "product name": "productNameList", "products": "productNameList",
  "product sku": "productSku", "sku": "productSku",
  "product qty": "productQty", "qty": "productQty", "quantity": "productQty",
  "size": "size",
  "product price": "total", "total": "total", "grand total": "total", "total price": "total", "price": "total",
  "delivery charge": "deliveryCharge", "delivery": "deliveryCharge",
  "paid": "paid", "advance": "paid",
  "discount": "discount",
  "cod": "cod",
  "note 1": "note", "note": "note", "notes": "note",
  "payment status": "paymentMode", "payment": "paymentMode", "payment mode": "paymentMode",
  "customer name": "customerName", "name": "customerName",
  "phone": "phone", "phon": "phone", "mobile": "phone", "phone number": "phone",
  "customer address": "address", "address": "address",
  "district": "district", "dis": "district", "city": "district",
  "order status": "status", "status": "status",
  "delivery method": "courier", "courier": "courier",
  "order invoice no.": "invoiceNo", "order invoice no": "invoiceNo", "invoice no": "invoiceNo", "invoice": "invoiceNo",
  "courier tracking no": "trackingNo", "tracking no": "trackingNo", "tracking": "trackingNo",
  "bill date": "billDate",
  "courier paid": "courierPaid",
  "courier cost": "courierCost", "courier charge": "courierCost",
  "pathao delivery fee": "courierFee", "delivery fee": "courierFee", "cod charge": "codCharge",
};

function parseDelimitedText(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = firstLine.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], n = text[i + 1];
    if (inQ) {
      if (c === '"' && n === '"') { cur += '"'; i++; }
      else if (c === '"') inQ = false;
      else cur += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === delim) { row.push(cur); cur = ""; }
      else if (c === "\r" && n === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; i++; }
      else if (c === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
      else cur += c;
    }
  }
  if (cur.length || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function parsePastedAppendRows(rawText: string, defaultPageName: string, columns: ColDef[]): Partial<OrderSheetRow>[] {
  const grid = parseDelimitedText(rawText);
  if (grid.length === 0) return [];

  // Detect whether first row is a header row
  const firstMapped = grid[0].map((cell) => HEADER_ALIASES[cell.trim().toLowerCase()] ?? null);
  const headerMatches = firstMapped.filter(Boolean).length;
  const hasHeader = headerMatches >= 2;
  const colKeys: (keyof OrderSheetRow | null)[] = hasHeader
    ? firstMapped
    : columns.map((c) => c.key);
  const dataRows = hasHeader ? grid.slice(1) : grid;

  return dataRows.map((cells) => {
    const obj: Record<string, string | number> = {};
    cells.forEach((rawCell, idx) => {
      const key = colKeys[idx];
      if (!key) return;
      const val = rawCell.trim();
      if (key === "phone") obj[key] = normalizePhonePaste(val);
      else if (key === "total" || key === "deliveryCharge" || key === "paid" || key === "discount" || key === "courierPaid" || key === "courierCost" || key === "courierFee" || key === "codCharge") {
        const n = Number(val.replace(/[^\d.-]/g, ""));
        if (val !== "" && Number.isFinite(n)) obj[key] = n;
      } else {
        obj[key] = val;
      }
    });
    if (!obj.pageName && defaultPageName.trim()) {
      obj.pageName = defaultPageName.trim();
    }
    if (!obj.district && typeof obj.address === "string" && obj.address) {
      obj.district = detectDistrict(obj.address);
    }
    return obj as Partial<OrderSheetRow>;
  });
}

function nfText(txt: string, nf?: "comma" | "taka"): string {
  if (!nf || txt === "" || !/^-?\d+(\.\d+)?$/.test(txt)) return txt;
  const n = Number(txt);
  const t = new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(n);
  return nf === "taka" ? `৳ ${t}` : t;
}

/** A copied cell: its value, plus its formula and position when it has one. */
type SourceCell = { value: string; formula?: string; rowPos: number; colIdx: number };
type PasteTarget = { r: number; c: number; src: SourceCell };

const isComputed = (key: keyof OrderSheetRow) => key === "cod" || key === "courierPayable" || key === "pathaoDiscount";

/**
 * What the courier owes us: COD minus its cost. Once "Courier Paid" is filled, that received amount is used instead
 * (this is how a partial delivery is known). A return with nothing received goes negative.
 */
function courierPayableOf(r: OrderSheetRow): number {
  if (!String(r.courier ?? "").trim()) return 0;
  const cost = Number(r.courierCost) || 0;
  if (Number(r.courierPaid) > 0) return Number(r.courierPaid);
  if (r.status === "Returned" || r.status === "Cancelled") return -cost;
  if (r.status === "Partial Delivery") return 0; // unknown until Courier Paid is filled
  return Math.round((Math.max(0, (Number(r.total) || 0) - (Number(r.paid) || 0)) - cost) * 100) / 100;
}

const withPayable = (list: OrderSheetRow[]): OrderSheetRow[] => {
  let changed = false;
  const next = list.map((r) => {
    const p = courierPayableOf(r);
    if (r.courierPayable === p) return r;
    changed = true;
    return { ...r, courierPayable: p };
  });
  return changed ? next : list;
};

type RowViewProps = {
  columns: ColDef[];
  /** Employee names to pick in "Initiate By", and every name that counts as one (lower case). */
  people: string[];
  knownNames: Set<string>;
  editSeed: string | null;
  r: OrderSheetRow;
  idx: number;
  dirty: boolean;
  checked: boolean;
  dupCount: number;
  p10: string;
  dupColor?: DupColor;
  dupInfo?: string;
  dupSerial?: number;
  selMinC: number;
  selMaxC: number;
  isSelMaxR: boolean;
  inFillRow: boolean;
  fillMinC: number;
  fillMaxC: number;
  editingCol: number | null;
  onToggleCheck: (id: number) => void;
  onCellMouseDown: (e: React.MouseEvent, idx: number, cIdx: number) => void;
  onCellMouseEnter: (idx: number, cIdx: number) => void;
  onCellDoubleClick: (idx: number, cIdx: number) => void;
  onStartFill: (e: React.MouseEvent, idx: number) => void;
  onOpenDup: (p10: string) => void;
  onUpdateCell: (id: number, key: keyof OrderSheetRow, val: string | number) => void;
  onCommitText: (id: number, key: keyof OrderSheetRow, text: string) => void;
  rowFormulas?: Record<string, string>;
  rowMeta?: Record<string, CellMeta>;
  rowCond?: Record<string, CellFmt>;
  onNote: (id: number, key: string) => void;
  rowErrors?: Record<string, string>;
  toA1: (stable: string) => string;
  rowNo: number;
  onStopEdit: (moveRowDelta?: number) => void;
  selMinRFlag: boolean;
  selMaxRFlag: boolean;
};

/** "Website" is the system's own name for orders that came from a site. With no employees yet, nothing is flagged. */
const unknownName = (name: unknown, known: Set<string>) => {
  const n = String(name ?? "").trim().toLowerCase();
  return n !== "" && n !== "website" && known.size > 0 && !known.has(n);
};

const OrderSheetRowView = React.memo(function OrderSheetRowView({
  columns,
  people,
  knownNames,
  editSeed,
  r,
  idx,
  dirty,
  checked,
  dupCount,
  p10,
  dupColor = DUP_COLORS[0],
  dupInfo = "",
  dupSerial = 1,
  selMinC,
  selMaxC,
  isSelMaxR,
  inFillRow,
  fillMinC,
  fillMaxC,
  editingCol,
  onToggleCheck,
  onCellMouseDown,
  onCellMouseEnter,
  onCellDoubleClick,
  onStartFill,
  onOpenDup,
  onUpdateCell,
  onCommitText,
  rowFormulas,
  rowMeta,
  rowCond,
  onNote,
  rowErrors,
  toA1,
  rowNo,
  onStopEdit,
  selMinRFlag,
  selMaxRFlag,
}: RowViewProps) {
  const isDup = dupCount > 1;
  const rowBg = dirty ? "#fffbeb" : "#fff";

  return (
    <tr style={{ background: rowBg }}>
      <td style={{ position: "sticky", left: 0, zIndex: 2, background: rowBg, textAlign: "center", padding: 0, height: 30, borderRight: "1px solid #d1d5db", borderBottom: "1px solid #d1d5db" }}>
        <input type="checkbox" checked={checked} onChange={() => onToggleCheck(r.id)} />
        <div style={{ fontSize: 10, fontWeight: 600, color: "#475569", lineHeight: 1.1 }} title="Row number used in formulas (fixed, does not change when you sort or filter)">{rowNo}{rowMeta?.[CHECKED_KEY] && <span title={`Checked by ${rowMeta[CHECKED_KEY].noteBy}`} style={{ color: "#059669" }}> ✔</span>}</div>
      </td>
      {columns.map((c, cIdx) => {
        const stickyStyle = c.stickyLeft !== undefined
          ? { position: "sticky" as const, left: c.stickyLeft, zIndex: 2, background: rowBg }
          : {};
        const isPhoneCol = c.key === "phone";
        const inSel = selMinC >= 0 && cIdx >= selMinC && cIdx <= selMaxC;
        const inFillPreview = inFillRow && cIdx >= fillMinC && cIdx <= fillMaxC;
        const showHandle = isSelMaxR && cIdx === selMaxC;
        const isEditing = editingCol === cIdx && !isComputed(c.key);
        const cm = rowMeta?.[String(c.key)];
        const cond = rowCond?.[String(c.key)];
        const fm = cond ? { ...cm?.fmt, ...cond } : cm?.fmt;
        const badName = c.key === "initiateBy" && unknownName(r.initiateBy, knownNames);

        const selBorders = inSel ? {
          boxShadow: [
            selMinRFlag ? "inset 0 2px 0 0 #2563eb" : "",
            selMaxRFlag ? "inset 0 -2px 0 0 #2563eb" : "",
            cIdx === selMinC ? "inset 2px 0 0 0 #2563eb" : "",
            cIdx === selMaxC ? "inset -2px 0 0 0 #2563eb" : "",
          ].filter(Boolean).join(", ") || undefined,
        } : {};

        return (
          <td
            key={String(c.key)}
            data-cell-r={idx}
            data-cell-c={cIdx}
            onMouseDown={(e) => onCellMouseDown(e, idx, cIdx)}
            onMouseEnter={() => onCellMouseEnter(idx, cIdx)}
            onDoubleClick={() => onCellDoubleClick(idx, cIdx)}
            onContextMenu={(e) => { e.preventDefault(); onNote(r.id, String(c.key)); }}
            style={{
              padding: 0,
              height: 30,
              maxWidth: c.width,
              width: c.width,
              position: "relative",
              borderRight: "1px solid #d1d5db",
              borderBottom: "1px solid #d1d5db",
              cursor: "cell",
              ...stickyStyle,
              ...(fm?.bg ? { background: fm.bg } : {}),
              ...(isPhoneCol && isDup ? { background: dupColor.bg } : {}),
              ...(c.key === "district" && !String(r.district ?? "").trim() ? { background: "#fef3c7" } : {}),
              ...(badName ? { background: "#fee2e2" } : {}),
              ...(inSel ? { background: "#dbeafe" } : {}),
              ...(inFillPreview ? { background: "#eff6ff", outline: "1px dashed #2563eb" } : {}),
              ...selBorders,
            }}
          >
            {isEditing ? (
              c.type === "select" ? (
                <select
                  autoFocus
                  ref={(el) => { if (el) { try { el.showPicker?.(); } catch { /* needs a user gesture; the list still opens on click */ } } }}
                  value={String(r[c.key] ?? "")}
                  onChange={(e) => {
                    onUpdateCell(r.id, c.key, e.target.value);
                    onStopEdit(0);
                  }}
                  onBlur={() => onStopEdit(0)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); onStopEdit(e.key === "Enter" ? 1 : 0); }
                  }}
                  style={{ width: "100%", height: "100%", padding: "0 4px", fontSize: 12, border: "none", borderRadius: 0, background: "#fff", outline: "none" }}
                >
                  {(c.soft && String(r[c.key] ?? "") !== "" && !c.options?.includes(String(r[c.key])) ? [...(c.options ?? []), String(r[c.key])] : c.options)?.map((o) => <option key={o} value={o}>{o || "—"}</option>)}
                </select>
              ) : c.key === "initiateBy" ? (
                <>
                  <input
                    autoFocus
                    list="sheet-people"
                    placeholder={String(r.initiateBy || "Pick an employee")}
                    defaultValue={editSeed ?? ""}
                    onBlur={(e) => {
                      const typed = e.target.value.trim();
                      const hit = people.find((n) => n.toLowerCase() === typed.toLowerCase());
                      if (typed && (hit ?? typed) !== r.initiateBy) onUpdateCell(r.id, c.key, hit ?? typed);
                      onStopEdit(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                      else if (e.key === "Escape") { e.preventDefault(); e.currentTarget.value = ""; onStopEdit(0); }
                    }}
                    style={{ width: "100%", height: "100%", padding: "0 6px", fontSize: 12, border: "none", borderRadius: 0, background: "#fff", outline: "none" }}
                  />
                  <datalist id="sheet-people">{people.map((n) => <option key={n} value={n} />)}</datalist>
                </>
              ) : c.key === "district" ? (
                <>
                  <input
                    autoFocus
                    list="bd-districts-list"
                    placeholder="Type or pick a district"
                    defaultValue={editSeed !== null ? editSeed : String(r.district ?? "")}
                    ref={(el) => { if (el && editSeed !== null) { const n = el.value.length; el.setSelectionRange(n, n); } }}
                    onBlur={(e) => {
                      const typed = e.target.value.trim();
                      const hit = BD_DISTRICTS.find((d) => d.toLowerCase() === typed.toLowerCase());
                      const nextVal = hit ?? typed;
                      if (nextVal !== String(r.district ?? "")) onUpdateCell(r.id, c.key, nextVal);
                      onStopEdit(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const typed = e.currentTarget.value.trim();
                        const hit = BD_DISTRICTS.find((d) => d.toLowerCase() === typed.toLowerCase());
                        const nextVal = hit ?? typed;
                        if (nextVal !== String(r.district ?? "")) onUpdateCell(r.id, c.key, nextVal);
                        onStopEdit(1);
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        onStopEdit(0);
                      }
                    }}
                    style={{ width: "100%", height: "100%", padding: "0 6px", fontSize: 12, border: "none", borderRadius: 0, background: "#fff", outline: "none" }}
                  />
                  <datalist id="bd-districts-list">
                    {BD_DISTRICTS.map((d) => <option key={d} value={d} />)}
                  </datalist>
                </>
              ) : (
                <input
                  autoFocus
                  type={c.type === "date" ? "date" : "text"}
                  inputMode={c.type === "number" ? "decimal" : undefined}
                  defaultValue={editSeed !== null && c.type !== "date" ? editSeed : (rowFormulas?.[String(c.key)] ? toA1(rowFormulas[String(c.key)]) : String(r[c.key] ?? ""))}
                  ref={(el) => { if (el && editSeed !== null && el.type === "text") { const n = el.value.length; el.setSelectionRange(n, n); } }}
                  onBlur={(e) => {
                    const initial = rowFormulas?.[String(c.key)] ? toA1(rowFormulas[String(c.key)]) : String(r[c.key] ?? "");
                    if (e.target.value !== initial) onCommitText(r.id, c.key, e.target.value);
                    onStopEdit(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const initial = rowFormulas?.[String(c.key)] ? toA1(rowFormulas[String(c.key)]) : String(r[c.key] ?? "");
                      if (e.currentTarget.value !== initial) onCommitText(r.id, c.key, e.currentTarget.value);
                      onStopEdit(1);
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      onStopEdit(0);
                    }
                  }}
                  style={{ width: "100%", height: "100%", padding: "0 6px", fontSize: 12, border: "none", borderRadius: 0, background: "#fff", outline: "none" }}
                />
              )
            ) : (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: fm?.al ? (fm.al === "center" ? "center" : fm.al === "right" ? "flex-end" : "flex-start") : c.type === "number" ? "flex-end" : "space-between",
                  height: "100%",
                  padding: "0 6px",
                  overflow: "hidden",
                  whiteSpace: "nowrap",
                  textOverflow: "ellipsis",
                  background: isComputed(c.key) && !inSel ? "#f8fafc" : undefined,
                  color: isPhoneCol && isDup ? dupColor.fg : c.key === "courierPayable" && Number(r.courierPayable) < 0 ? "#b91c1c" : fm?.c,
                  fontWeight: c.key === "cod" || (isPhoneCol && isDup) || fm?.b ? 700 : undefined,
                  fontStyle: fm?.i ? "italic" : undefined,
                  textDecoration: fm?.u ? "underline" : undefined,
                }}
                title={badName ? `⚠ "${r.initiateBy}" is not in the employee list: no commission is counted for it` : cm?.note ? `📝 ${cm.note}\n— ${cm.noteBy ?? ""} ${cm.noteAt ?? ""}` : rowFormulas?.[String(c.key)] ? `ƒx ${toA1(rowFormulas[String(c.key)])}${rowErrors?.[String(c.key)] ? "  →  " + rowErrors[String(c.key)] : ""}` : String(r[c.key] ?? "")}
              >
                {cm?.note && (
                  <span style={{ position: "absolute", top: 0, right: 0, width: 0, height: 0, borderTop: "8px solid #dc2626", borderLeft: "8px solid transparent" }} />
                )}
                {rowFormulas?.[String(c.key)] && (
                  <span style={{ position: "absolute", top: 0, left: 0, width: 0, height: 0, borderTop: "7px solid #16a34a", borderRight: "7px solid transparent" }} />
                )}
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", color: rowErrors?.[String(c.key)] ? "#b91c1c" : undefined, fontWeight: rowErrors?.[String(c.key)] ? 700 : undefined }}>
                  {rowErrors?.[String(c.key)] ? rowErrors[String(c.key)] : nfText(c.key === "courierFee" && r.feeEst && Number(r.courierFee) ? `≈${r.courierFee}` : (c.key === "courierFee" || c.key === "codCharge" || (c.key === "cod" && r.status === "Cancelled") || c.key === "courierCost" || c.key === "courierPaid" || c.key === "courierPayable" || c.key === "pathaoDiscount") && !Number(r[c.key]) ? "" : (String(r[c.key] ?? "") || (c.type === "select" ? "—" : "")), fm?.nf)}
                </span>
                {(c.type === "select" || c.key === "initiateBy") && (
                  <span
                    style={{ fontSize: 11, color: "#64748b", marginLeft: 4, cursor: "pointer", padding: "0 2px" }}
                    title="Open list"
                    onClick={(e) => { e.stopPropagation(); onCellDoubleClick(idx, cIdx); }}
                  >▾</span>
                )}
                {isPhoneCol && isDup && (
                  <button
                    type="button"
                    className="badge"
                    style={{ border: "none", cursor: "pointer", flexShrink: 0, fontSize: 10.5, marginLeft: 4, background: dupColor.fg, color: "#fff" }}
                    title={`Order ${dupSerial} of ${dupCount} from this number:\n${dupInfo}\n\nClick to see the full history`}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => { e.stopPropagation(); onOpenDup(p10); }}
                  >
                    {dupSerial}/{dupCount}
                  </button>
                )}
              </div>
            )}

            {showHandle && !isEditing && (
              <div
                data-fill-handle="1"
                title="Drag down/up to fill cells"
                onMouseDown={(e) => onStartFill(e, idx)}
                style={{
                  position: "absolute",
                  right: -2,
                  bottom: -2,
                  width: 9,
                  height: 9,
                  background: "#2563eb",
                  border: "1.5px solid #fff",
                  borderRadius: 1,
                  cursor: "crosshair",
                  zIndex: 6,
                }}
              />
            )}
          </td>
        );
      })}
    </tr>
  );
});

export default function OrderSheetClient({
  initialRows,
  initialLayout,
  initialFormulas,
  initialMeta,
  initialRules,
  staff,
  skuCatalog,
  dupOrdersByPhone10,
  saveAction,
  bulkAction,
  acceptAction,
  deleteAction,
}: {
  initialRows: OrderSheetRow[];
  initialLayout: SheetLayout;
  initialFormulas: FormulaMap;
  initialMeta: MetaMap;
  initialRules: CondRule[];
  staff: { options: string[]; known: string[] };
  skuCatalog: SkuCatalogEntry[];
  dupOrdersByPhone10: Record<string, DupOrder[]>;
  saveAction: (f: FormData) => Promise<void>;
  bulkAction: (f: FormData) => Promise<void>;
  acceptAction: (f: FormData) => Promise<void>;
  deleteAction: (f: FormData) => Promise<void>;
}) {
  const [rows, setRows] = useState<OrderSheetRow[]>(() => withPayable(initialRows));
  const knownNames = useMemo(() => new Set(staff.known), [staff]);
  const badNames = useMemo(() => rows.filter((r) => unknownName(r.initiateBy, knownNames)).length, [rows, knownNames]);
  useEffect(() => { setRows((prev) => withPayable(prev)); }, [rows]);
  const serverIdsRef = useRef(new Set(initialRows.map((r) => r.id)));
  const appliedRef = useRef(initialRows);
  const [layout, setLayout] = useState<SheetLayout>(initialLayout);
  // Cell formulas (stable references, see lib/formula-refs.ts) and their current error text.
  const [formulas, setFormulas] = useState<FormulaMap>(initialFormulas);
  const [meta, setMeta] = useState<MetaMap>(initialMeta);
  const [rules, setRules] = useState<CondRule[]>(initialRules);
  const [condOpen, setCondOpen] = useState(false);
  const condCache = useRef(new Map<number, { sig: string; fmt: Record<string, CellFmt> }>());
  const [formulaErrors, setFormulaErrors] = useState<Record<number, Record<string, string>>>({});
  const formulasRef = useRef<FormulaMap>(initialFormulas);
  formulasRef.current = formulas;
  const colPosRef = useRef(new Map<string, number>());
  const rowPosRef = useRef(new Map<number, number>());
  // Menu opened by clicking a column header: insert a column left or right of it.
  const [colMenu, setColMenu] = useState<{ key: string; x: number; y: number; side: "left" | "right" | null } | null>(null);
  const [codBusy, setCodBusy] = useState(false);
  /** First character typed on a focused cell: starts editing and replaces the old value, like Google Sheets. */
  const [editSeed, setEditSeed] = useState<string | null>(null);
  const [newColName, setNewColName] = useState("");
  // Visible columns drive everything in the grid (selection, paste, fill, export); hidden ones are kept for re-adding.
  const { visible: COLUMNS, hidden: hiddenCols, all: allCols } = useMemo(() => resolveColumns(layout), [layout]);
  const [undoStack, setUndoStack] = useState<{ rows: OrderSheetRow[]; dirty: number[]; formulas: FormulaMap }[]>([]);
  const [dirtyIds, setDirtyIds] = useState<Set<number>>(() => new Set());
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [filters, setFilters] = useState<Record<string, string>>({});
  // All orders are listed; only this many are drawn at first and more are added while scrolling.
  const CHUNK = 100;
  const [shown, setShown] = useState(CHUNK);
  const [gridHeight, setGridHeight] = useState(420);
  const [dupPopupPhone10, setDupPopupPhone10] = useState<string | null>(null);
  const [dupListOpen, setDupListOpen] = useState(false);
  // Edit history of the selected cell / row (like Google Sheets version history).
  const [hist, setHist] = useState<{ scope: "cell" | "row" | "all"; orderId: number; field: string; address: string; label: string } | null>(null);
  const [histRows, setHistRows] = useState<{ id: number; at: string; user: string; ref: string; field: string; label: string; oldValue: string; newValue: string; source: string; entityId: number }[]>([]);
  const [histBusy, setHistBusy] = useState(false);
  const [histQ, setHistQ] = useState("");
  // Phones with 2+ open (not accepted) orders, for the Find Duplicates list.
  const [dupSearch, setDupSearch] = useState("");
  const [dupFilter, setDupFilter] = useState<"all" | "attention">("all");
  // Duplicate highlighting (colour + count on the phone cell), remembered per browser.
  const [dupColoursOn, setDupColoursOn] = useState(true);
  useEffect(() => { try { setDupColoursOn(localStorage.getItem("sheetDupColours") !== "off"); } catch { /* keep on */ } }, []);
  const toggleDupColours = () => setDupColoursOn((on) => {
    try { localStorage.setItem("sheetDupColours", on ? "off" : "on"); } catch { /* not remembered */ }
    return !on;
  });
  // Three looks of the same data: the spreadsheet, colour-coded cards ("app"), or one line per order ("rows"). Remembered per browser.
  const [view, setView] = useState<"sheet" | "app" | "rows">("sheet");
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => { try { const v = localStorage.getItem("sheetView"); if (v === "app" || v === "rows") setView(v); } catch { /* sheet */ } }, []);
  const [sel, setSel] = useState<SelRange | null>(null);
  const [editing, setEditing] = useState<{ r: number; c: number } | null>(null);
  const [isSelecting, setIsSelecting] = useState(false);
  const [fillTargetR, setFillTargetR] = useState<number | null>(null);
  const [copyToast, setCopyToast] = useState("");
  const [actionSlot, setActionSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setActionSlot(document.getElementById("sheet-actions")); }, []);
  /** What was last copied inside the sheet, so formulas travel with a paste. */
  const clipRef = useRef<{ text: string; cells: SourceCell[][] } | null>(null);
  const pasteCellsRef = useRef<(targets: PasteTarget[]) => void>(() => {});
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteDefaultPage, setPasteDefaultPage] = useState("");
  const [appending, setAppending] = useState(false);
  const [appendError, setAppendError] = useState("");
  const gridRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const savingInFlightRef = useRef(false);

  const saveLayout = useCallback((next: SheetLayout) => {
    setLayout(next);
    setSel(null);
    setEditing(null);
    void fetch("/api/sheet-layout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) }).catch(() => {});
  }, []);

  const fullOrder = useCallback(() => allCols.map((c) => String(c.key)), [allCols]);

  const hideColumn = useCallback((key: string) => {
    if (COLUMNS.length <= 1) return;
    saveLayout({ ...layout, order: fullOrder(), hidden: [...new Set([...layout.hidden, key])] });
  }, [COLUMNS.length, layout, fullOrder, saveLayout]);

  /** Re-adds a hidden column, or creates a new blank one, before the chosen column (or at the end). */
  const addColumn = useCallback((key: string, before: string, label?: string) => {
    let order = fullOrder().filter((k) => k !== key);
    const at = before === "__end__" ? -1 : order.indexOf(before);
    if (at < 0) order.push(key); else order.splice(at, 0, key);
    const custom = label ? [...layout.custom, { key, label }] : layout.custom;
    saveLayout({ ...layout, order, hidden: layout.hidden.filter((k) => k !== key), custom });
  }, [fullOrder, layout, saveLayout]);

  /** Scrolls a cell into the part of the grid not covered by the frozen header and columns. */
  const revealCell = useCallback((r: number, c: number) => {
    const box = scrollContainerRef.current;
    const cell = box?.querySelector<HTMLElement>(`[data-cell-r="${r}"][data-cell-c="${c}"]`);
    if (!box || !cell) return;
    const view = box.getBoundingClientRect();
    const at = cell.getBoundingClientRect();
    const top = view.top + (box.querySelector("thead")?.getBoundingClientRect().height ?? 0) + 1;
    const bottom = view.top + box.clientHeight;
    if (at.top < top) box.scrollTop -= top - at.top;
    else if (at.bottom > bottom) box.scrollTop += at.bottom - bottom;
    if (getComputedStyle(cell).position === "sticky") return; // a frozen column is always in view
    let left = view.left;
    cell.parentElement?.querySelectorAll<HTMLElement>("td").forEach((td) => {
      if (getComputedStyle(td).position === "sticky") left = Math.max(left, td.getBoundingClientRect().right);
    });
    const right = view.left + box.clientWidth;
    if (at.left < left) box.scrollLeft -= left - at.left;
    else if (at.right > right) box.scrollLeft += Math.min(at.right - right, at.left - left);
  }, []);

  const skuMap = useMemo(() => {
    const m = new Map<string, SkuCatalogEntry>();
    for (const item of skuCatalog) m.set(item.sku.trim().toLowerCase(), item);
    return m;
  }, [skuCatalog]);

  useEffect(() => {
    if (!hist) return;
    let alive = true;
    setHistBusy(true);
    const p = new URLSearchParams({ limit: "150" });
    if (hist.scope !== "all" && hist.orderId > 0) p.set("orderId", String(hist.orderId));
    if (hist.scope === "cell") p.set("field", hist.field);
    fetch("/api/history?" + p.toString(), { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; rows?: typeof histRows }) => { if (alive) setHistRows(j.ok && j.rows ? j.rows : []); })
      .catch(() => { if (alive) setHistRows([]); })
      .finally(() => { if (alive) setHistBusy(false); });
    return () => { alive = false; };
  }, [hist?.scope, hist?.orderId, hist?.field]); // eslint-disable-line react-hooks/exhaustive-deps

  const { phoneCounts, phoneColors } = useMemo(() => {
    const counts = new Map<string, number>();
    const inSheet = new Set(rows.map((r) => r.id));
    // Oldest first, so a customer keeps the same colour when new orders arrive.
    for (let i = rows.length - 1; i >= 0; i--) {
      const p10 = last10Digits(rows[i].phone);
      if (p10.length === 10) counts.set(p10, (counts.get(p10) ?? 0) + 1);
    }
    // Entries still waiting for review are not sheet rows but belong to the customer's history.
    for (const [p10, list] of Object.entries(dupOrdersByPhone10)) {
      const extra = list.filter((o) => !inSheet.has(o.id) && o.status === "New").length;
      if (extra > 0) counts.set(p10, (counts.get(p10) ?? 0) + extra);
    }
    const colors = new Map<string, DupColor>();
    for (const [p10, n] of counts) if (n > 1) colors.set(p10, DUP_COLORS[colors.size % DUP_COLORS.length]);
    return { phoneCounts: counts, phoneColors: colors };
  }, [rows, dupOrdersByPhone10]);

  // Every number with its orders, live from the sheet, whatever the status (plus entries waiting for review).
  const phoneGroups = useMemo(() => {
    type Item = { id: number; phone: string; name: string; status: string; ref: string; total: number; accepted: boolean };
    const map = new Map<string, Item[]>();
    const known = new Map(Object.values(dupOrdersByPhone10).flat().map((o) => [o.id, o]));
    const add = (p10: string, item: Item) => {
      if (p10.length !== 10) return;
      const list = map.get(p10);
      if (list) list.push(item); else map.set(p10, [item]);
    };
    for (const r of rows) add(last10Digits(r.phone), { id: r.id, phone: r.phone, name: r.customerName, status: r.status, ref: r.invoiceNo || `Q ${r.queryNo}`, total: Number(r.total) || 0, accepted: (known.get(r.id)?.dupAccepted ?? r.dupAccepted) === 1 });
    const inSheet = new Set(rows.map((r) => r.id));
    for (const o of known.values()) if (!inSheet.has(o.id) && o.status === "New") add(last10Digits(o.phone), { id: o.id, phone: o.phone, name: o.customerName, status: o.status, ref: o.invoiceNo || `#${o.id}`, total: o.total, accepted: o.dupAccepted === 1 });
    return [...map].map(([p10, list]) => {
      const live = list.filter((o) => o.status !== "Cancelled");
      list.sort((x, y) => x.id - y.id); // oldest first: its position is the duplicate serial
      return { p10, list, attention: live.length > 1 && live.some((o) => !o.accepted) };
    }).sort((x, y) => Number(y.attention) - Number(x.attention) || y.list.length - x.list.length);
  }, [rows, dupOrdersByPhone10]);
  const dupGroups = useMemo(() => phoneGroups.filter((g) => g.list.length > 1), [phoneGroups]);
  // Order numbers with their status, shown when the count is hovered.
  const dupInfos = useMemo(() => new Map(dupGroups.map((g) => [g.p10, g.list.map((o, i) => `${i + 1}. ${o.ref} — ${o.status || "New"}`).join("\n")])), [dupGroups]);
  const attentionCount = dupGroups.filter((g) => g.attention).length;
  const shownDupGroups = useMemo(() => {
    const q = dupSearch.replace(/\D/g, "").slice(-10);
    // A search also finds numbers that have only one order so far.
    const list = q.length >= 3 ? phoneGroups.filter((g) => `0${g.p10}`.includes(q)) : dupGroups;
    return dupFilter === "attention" ? list.filter((g) => g.attention) : list;
  }, [phoneGroups, dupGroups, dupSearch, dupFilter]);

  const dupSerials = useMemo(() => new Map(dupGroups.flatMap((g) => g.list.map((o, i) => [o.id, i + 1] as const))), [dupGroups]);

  // Says so the moment a number that already has orders is typed or pasted.
  const phoneSeenRef = useRef<Map<number, string> | null>(null);
  useEffect(() => {
    const seen = phoneSeenRef.current;
    phoneSeenRef.current = new Map(rows.map((r) => [r.id, last10Digits(r.phone)]));
    if (!seen) return;
    for (const r of rows) {
      const p10 = last10Digits(r.phone);
      if (p10.length !== 10 || seen.get(r.id) === p10) continue;
      const others = phoneGroups.find((g) => g.p10 === p10)?.list.filter((o) => o.id !== r.id) ?? [];
      if (others.length === 0) continue;
      setCopyToast(`⚠ ${r.phone} already has ${others.length} order(s): ${others.slice(0, 4).map((o) => `${o.ref} ${o.status || "New"}`).join(", ")}${others.length > 4 ? "…" : ""}`);
      setTimeout(() => setCopyToast(""), 8000);
      break;
    }
  }, [rows, phoneGroups]);

  // Display-only sort: row numbers, Query No and formula addresses stay attached to their orders.
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const filteredRows = useMemo(() => {
    const activeFilters = Object.entries(filters).filter(([, v]) => v.trim() !== "");
    let out = activeFilters.length === 0 ? rows : rows.filter((r) =>
      activeFilters.every(([k, v]) => {
        const cellVal = String(r[k as keyof OrderSheetRow] ?? "").toLowerCase();
        return cellVal.includes(v.trim().toLowerCase());
      })
    );
    if (sort) {
      const k = sort.key as keyof OrderSheetRow;
      out = [...out].sort((a, b) => {
        const x = String(a[k] ?? "").trim(), y = String(b[k] ?? "").trim();
        if (x === "" && y === "") return 0;
        if (x === "") return 1; // blanks always last
        if (y === "") return -1;
        const nx = Number(x.replace(/,/g, "")), ny = Number(y.replace(/,/g, ""));
        const c = Number.isFinite(nx) && Number.isFinite(ny) && /\d/.test(x) && /\d/.test(y) ? nx - ny : x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" });
        return c * sort.dir;
      });
    }
    return out;
  }, [rows, filters, sort]);

  const visibleRows = useMemo(() => {
    return shown >= filteredRows.length ? filteredRows : filteredRows.slice(0, shown);
  }, [filteredRows, shown]);

  // Size the grid to the space left on screen, so the sheet fits the display at any resolution.
  useEffect(() => {
    const measure = () => {
      const box = scrollContainerRef.current;
      if (!box) return;
      const main = box.closest(".main") as HTMLElement | null;
      const bounded = main !== null && getComputedStyle(main).overflowY !== "visible" && main.clientHeight > 0 && window.innerWidth > 900;
      const top = bounded
        ? box.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop
        : box.getBoundingClientRect().top + window.scrollY;
      const height = Math.max(260, Math.floor((bounded ? main.clientHeight : window.innerHeight) - top - 34));
      setGridHeight(height);
    };
    measure();
    window.addEventListener("resize", measure);
    const ro = new ResizeObserver(measure);
    if (gridRef.current) ro.observe(gridRef.current);
    const bar = document.getElementById("sheet-actions")?.parentElement;
    if (bar) ro.observe(bar);
    return () => { window.removeEventListener("resize", measure); ro.disconnect(); };
  }, []);

  const applyRowFormula = useCallback((r: OrderSheetRow, key: keyof OrderSheetRow, rawValue: string | number): OrderSheetRow => {
    const val = key === "phone" ? normalizePhonePaste(String(rawValue)) : rawValue;
    const next: OrderSheetRow = { ...r, [key]: val };

    if (key === "address") {
      const detected = detectDistrict(String(val));
      if (detected) {
        next.district = detected;
        next.deliveryCharge = detected.toLowerCase().includes("dhaka") ? 70 : 130;
      }
    }
    if (key === "district") {
      const d = String(val).toLowerCase();
      if (d) next.deliveryCharge = d.includes("dhaka") ? 70 : 130;
    }

    const computeSkuSubtotal = (skuStr: string, qtyStr: string): number => {
      const skus = String(skuStr).split(/[,/]+/).map((s) => s.trim()).filter(Boolean);
      const rawQtys = String(qtyStr || "1").split(/[,/]+/).map((q) => Math.max(0, Number(q.trim()) || 1));
      let sub = 0;
      skus.forEach((s, idx) => {
        const item = skuMap.get(s.toLowerCase());
        if (!item) return;
        const q = skus.length === 1
          ? (rawQtys[0] || 1)
          : rawQtys.length === skus.length
            ? rawQtys[idx]
            : (rawQtys[0] && rawQtys[0] % skus.length === 0 ? rawQtys[0] / skus.length : 1);
        sub += item.salePrice * q;
      });
      return sub;
    };

    if (key === "productSku" || key === "productQty") {
      const skus = String(next.productSku).split(/[,/]+/).map((s) => s.trim()).filter(Boolean);
      const names: string[] = [];
      const sizes: string[] = [];
      skus.forEach((s) => {
        const item = skuMap.get(s.toLowerCase());
        if (item) {
          names.push(item.name);
          if (item.size) sizes.push(item.size);
        } else {
          names.push(`Unknown SKU: ${s}`);
        }
      });
      const subtotal = computeSkuSubtotal(next.productSku, next.productQty);
      if (skus.length > 0) {
        next.productNameList = names.join(" / ");
        if (!next.size && sizes.length > 0) next.size = sizes.join(" / ");
        if (subtotal > 0) {
          const deliv = Number(next.deliveryCharge) || 0;
          if (Number(next.total) === 0) {
            next.total = subtotal;
          }
          next.discount = Math.max(0, subtotal + deliv - (Number(next.total) || 0));
        }
      } else {
        next.productNameList = "";
      }
    }

    if (key === "total" || key === "deliveryCharge" || key === "paid" || key === "discount" || key === "address" || key === "district" || key === "productSku" || key === "productQty") {
      const skuSub = computeSkuSubtotal(next.productSku, next.productQty);
      if (key === "discount") {
        if (skuSub > 0) {
          next.total = Math.max(0, skuSub + (Number(next.deliveryCharge) || 0) - (Number(next.discount) || 0));
        } else {
          next.total = Math.max(0, (Number(r.total) || 0) + (Number(r.discount) || 0) - (Number(next.discount) || 0));
        }
      } else if (key === "total" || key === "deliveryCharge" || key === "address" || key === "district") {
        if (skuSub > 0) {
          next.discount = Math.max(0, skuSub + (Number(next.deliveryCharge) || 0) - (Number(next.total) || 0));
        }
      }
      next.cod = Math.max(0, (Number(next.total) || 0) - (Number(next.paid) || 0));
      if (key === "total" || key === "paid" || key === "discount") {
        next.paymentMode = Number(next.total) > 0 && next.cod <= 0 ? "Paid" : "COD";
      }
    }

    // A cancelled order has nothing to collect.
    if (next.status === "Cancelled") { next.cod = 0; next.codCharge = 0; }
    else if (key === "status") next.cod = Math.max(0, (Number(next.total) || 0) - (Number(next.paid) || 0));

    if (key === "status" && val === "Billed" && !next.billDate) {
      next.billDate = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
    }

    return next;
  }, [skuMap]);

  // Undo / redo keep whole-sheet snapshots; the ref lets pushUndo stay stable.
  type Snap = { rows: OrderSheetRow[]; dirty: number[]; formulas: FormulaMap };
  const stateRef = useRef<Snap>({ rows, dirty: [], formulas });
  stateRef.current = { rows, dirty: Array.from(dirtyIds), formulas };
  const [redoStack, setRedoStack] = useState<Snap[]>([]);

  const pushUndo = useCallback(() => {
    const snap = stateRef.current;
    setUndoStack((prev) => [...prev.slice(-20), snap]);
    setRedoStack([]);
  }, []);

  /** Puts a snapshot back and marks what changed as edited, so auto-save writes the restored values too. */
  const restore = useCallback((snap: Snap) => {
    const cur = stateRef.current;
    const old = new Map(snap.rows.map((r) => [r.id, r]));
    const changed = new Set<number>(cur.dirty);
    for (const r of cur.rows) {
      const o = old.get(r.id);
      if ((o && o !== r) || JSON.stringify(cur.formulas[r.id] ?? {}) !== JSON.stringify(snap.formulas[r.id] ?? {})) changed.add(r.id);
    }
    setRows(cur.rows.map((r) => old.get(r.id) ?? r));
    setFormulas(snap.formulas);
    setDirtyIds(changed);
  }, []);

  // Fresh data from the server (other people's changes, or a delete): take it for every row that has no unsaved edit here.
  // While a cell is open it waits, so the edit cannot land on a different row.
  useEffect(() => {
    if (editing !== null || appliedRef.current === initialRows) return;
    appliedRef.current = initialRows;
    const incoming = withPayable(initialRows);
    const byId = new Map(incoming.map((r) => [r.id, r]));
    const gone = new Set([...serverIdsRef.current].filter((id) => !byId.has(id)));
    serverIdsRef.current = new Set(byId.keys());
    const { rows: local, dirty } = stateRef.current;
    const unsaved = new Set(dirty);
    const have = new Set(local.map((r) => r.id));
    const changed = new Map<number, OrderSheetRow>();
    const kept = local.filter((r) => !gone.has(r.id)).map((r) => {
      const next = byId.get(r.id);
      if (!next || unsaved.has(r.id) || JSON.stringify(next) === JSON.stringify(r)) return r;
      changed.set(r.id, next);
      return next;
    });
    const added = incoming.filter((r) => !have.has(r.id));
    if (added.length > 0 || gone.size > 0) setSel(null); // row positions moved
    if (gone.size > 0) setSelectedIds((prev) => prev.filter((id) => !gone.has(id)));
    if (added.length > 0 || gone.size > 0 || changed.size > 0) setRows([...added, ...kept]);
    // Undo must not bring back values someone else has since replaced.
    if (changed.size > 0) {
      const refresh = <T extends { rows: OrderSheetRow[] }>(stack: T[]) => stack.map((snap) => ({ ...snap, rows: snap.rows.map((r) => changed.get(r.id) ?? r) }));
      setUndoStack(refresh);
      setRedoStack(refresh);
    }
    setFormulas((prev) => {
      const next: FormulaMap = { ...initialFormulas };
      for (const id of unsaved) { if (prev[id]) next[id] = prev[id]; else delete next[id]; }
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
    setMeta(initialMeta);
    setRules(initialRules);
    setLayout((prev) => (JSON.stringify(prev) === JSON.stringify(initialLayout) ? prev : initialLayout));
  }, [initialRows, initialFormulas, initialMeta, initialRules, initialLayout, editing]);

  const undo = useCallback(() => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    const now = stateRef.current;
    setUndoStack((p) => p.slice(0, -1));
    setRedoStack((p) => [...p.slice(-20), now]);
    restore(last);
  }, [undoStack, restore]);

  const redo = useCallback(() => {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    const now = stateRef.current;
    setRedoStack((p) => p.slice(0, -1));
    setUndoStack((p) => [...p.slice(-20), now]);
    restore(next);
  }, [redoStack, restore]);

  const updateCell = useCallback((id: number, key: keyof OrderSheetRow, rawValue: string | number) => {
    pushUndo();
    setRows((prev) => prev.map((r) => (r.id === id ? applyRowFormula(r, key, rawValue) : r)));
    setDirtyIds((prev) => new Set(prev).add(id));
  }, [applyRowFormula, pushUndo]);

  function coerceColValue(col: ColDef, raw: string): string | number {
    if (col.type === "number") {
      const n = Number(String(raw).replace(/,/g, ""));
      return Number.isFinite(n) ? n : 0;
    }
    if (col.type === "select" && col.soft) return raw;
    if (col.type === "select" && col.options) {
      const match = col.options.find((o) => o.toLowerCase() === raw.trim().toLowerCase());
      return match ?? col.options[0] ?? "";
    }
    return raw;
  }

  const applyBatchUpdates = useCallback((updates: { id: number; key: keyof OrderSheetRow; value: string | number }[]) => {
    if (updates.length === 0) return;
    pushUndo();
    setFormulas((prev) => {
      let next = prev;
      for (const u of updates) {
        if (!next[u.id]?.[String(u.key)]) continue;
        const row = { ...next[u.id] };
        delete row[String(u.key)];
        next = { ...next, [u.id]: row };
      }
      return next;
    });
    const byId = new Map<number, { key: keyof OrderSheetRow; value: string | number }[]>();
    for (const u of updates) {
      const arr = byId.get(u.id) ?? [];
      arr.push({ key: u.key, value: u.value });
      byId.set(u.id, arr);
    }
    setRows((prev) =>
      prev.map((r) => {
        const list = byId.get(r.id);
        if (!list) return r;
        let cur = r;
        for (const u of [...list].sort((x, y) => Number(y.key === "discount") - Number(x.key === "discount"))) cur = applyRowFormula(cur, u.key, u.value);
        return cur;
      })
    );
    setDirtyIds((prev) => {
      const next = new Set(prev);
      for (const id of byId.keys()) next.add(id);
      return next;
    });
  }, [applyRowFormula, pushUndo]);

  // Find & Replace (Ctrl+F / Ctrl+H): searches every row that passes the filters, on all pages.
  const [find, setFind] = useState<{ open: boolean; replaceMode: boolean; q: string; rep: string; matchCase: boolean; whole: boolean; at: number }>({ open: false, replaceMode: false, q: "", rep: "", matchCase: false, whole: false, at: -1 });
  const findMatches = useMemo(() => {
    if (!find.open || find.q === "") return [] as { ri: number; ci: number }[];
    const q = find.matchCase ? find.q : find.q.toLowerCase();
    const out: { ri: number; ci: number }[] = [];
    filteredRows.forEach((r, ri) => COLUMNS.forEach((c, ci) => {
      const raw = String(r[c.key] ?? "");
      const v = find.matchCase ? raw : raw.toLowerCase();
      if (find.whole ? v === q : v.includes(q)) out.push({ ri, ci });
    }));
    return out;
  }, [find.open, find.q, find.matchCase, find.whole, filteredRows, COLUMNS]);

  const goToMatch = useCallback((n: number) => {
    if (findMatches.length === 0) return;
    const at = ((n % findMatches.length) + findMatches.length) % findMatches.length;
    const m = findMatches[at];
    const rowIdx = m.ri;
    setShown((n) => Math.max(n, m.ri + 30));
    setEditing(null);
    setSel({ r1: rowIdx, c1: m.ci, r2: rowIdx, c2: m.ci });
    setFind((p) => ({ ...p, at }));
    setTimeout(() => revealCell(rowIdx, m.ci), 60);
  }, [findMatches, revealCell]);

  const replaceMatches = useCallback((onlyAt: number | null) => {
    const list = onlyAt === null ? findMatches : findMatches.slice(onlyAt, onlyAt + 1);
    const updates: { id: number; key: keyof OrderSheetRow; value: string | number }[] = [];
    let skipped = 0;
    const esc = find.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(find.whole ? `^${esc}$` : esc, find.matchCase ? "g" : "gi");
    for (const m of list) {
      const row = filteredRows[m.ri], col = COLUMNS[m.ci];
      if (!row || !col || col.type === "select" || isComputed(col.key) || formulasRef.current[row.id]?.[String(col.key)]) { skipped++; continue; }
      const next = String(row[col.key] ?? "").replace(re, () => find.rep);
      updates.push({ id: row.id, key: col.key, value: coerceColValue(col, next) });
    }
    applyBatchUpdates(updates);
    setCopyToast(`Replaced ${updates.length} cell(s)${skipped ? `, skipped ${skipped} (list / formula / read-only)` : ""}`);
    setTimeout(() => setCopyToast(""), 3000);
  }, [findMatches, filteredRows, COLUMNS, find.q, find.rep, find.whole, find.matchCase, applyBatchUpdates]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (viewRef.current === "sheet" && (e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "f" || e.key.toLowerCase() === "h")) {
        e.preventDefault();
        setFind((p) => ({ ...p, open: true, replaceMode: e.key.toLowerCase() === "h" ? true : p.replaceMode }));
        setTimeout(() => document.getElementById("sheet-find-input")?.focus(), 30);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** Saves format / note patches for cells right away (separate from order data, no auto-save wait). */
  const saveMeta = useCallback((cells: { id: number; key: string; fmt?: CellFmt; note?: string }[]) => {
    if (cells.length === 0) return;
    void fetch("/api/sheet-meta", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cells }) })
      .then((r) => r.json())
      .then((j: { ok?: boolean; cells?: { id: number; key: string; meta: CellMeta | null }[] }) => {
        if (!j.ok) return;
        setMeta((prev) => {
          const next: MetaMap = { ...prev };
          for (const c of j.cells ?? []) {
            const row = { ...(next[c.id] ?? {}) };
            if (c.meta) row[c.key] = c.meta; else delete row[c.key];
            next[c.id] = row;
          }
          return next;
        });
      }).catch(() => {});
  }, []);

  const formatSelection = useCallback((patch: Partial<CellFmt> | "clear") => {
    if (!sel) return;
    const n = normSel(sel);
    const cells: { id: number; key: string; fmt: CellFmt }[] = [];
    for (let r = n.minR; r <= n.maxR; r++) for (let c = n.minC; c <= n.maxC; c++) {
      const row = visibleRows[r], col = COLUMNS[c];
      if (!row || !col) continue;
      const cur = meta[row.id]?.[String(col.key)]?.fmt ?? {};
      const next: CellFmt = patch === "clear" ? {} : { ...cur, ...patch };
      for (const k of Object.keys(next) as (keyof CellFmt)[]) if (next[k] === undefined || next[k] === null) delete next[k];
      cells.push({ id: row.id, key: String(col.key), fmt: next });
    }
    saveMeta(cells);
  }, [sel, visibleRows, COLUMNS, meta, saveMeta]);

  const editNote = useCallback((id: number, key: string) => {
    const cur = meta[id]?.[key]?.note ?? "";
    const text = window.prompt("Cell note (leave empty to remove):", cur);
    if (text === null || text === cur) return;
    saveMeta([{ id, key, note: text }]);
  }, [meta, saveMeta]);

  const condByRow = useMemo(() => {
    const acc = new Map<number, Record<string, CellFmt>>();
    for (const rule of rules) {
      const only = rule.orderIds ? new Set(rule.orderIds) : null;
      const range = only ? rows.filter((r) => only.has(r.id)) : rows;
      for (const key of rule.cols) {
        const counts = new Map<string, number>();
        if (rule.op === "duplicate") for (const r of range) {
          const v = String(r[key as keyof OrderSheetRow] ?? "").trim().toLowerCase();
          counts.set(v, (counts.get(v) ?? 0) + 1);
        }
        for (const r of range) {
          const raw = r[key as keyof OrderSheetRow];
          if (!condMatches(rule, raw, counts.get(String(raw ?? "").trim().toLowerCase()) ?? 0)) continue;
          const row = acc.get(r.id) ?? {};
          row[key] = { ...row[key], ...(rule.bg ? { bg: rule.bg } : {}), ...(rule.c ? { c: rule.c } : {}), ...(rule.b ? { b: 1 as const } : {}) };
          acc.set(r.id, row);
        }
      }
    }
    const out = new Map<number, Record<string, CellFmt>>();
    for (const [id, fmt] of acc) {
      const sig = JSON.stringify(fmt);
      let hit = condCache.current.get(id);
      if (!hit || hit.sig !== sig) { hit = { sig, fmt }; condCache.current.set(id, hit); }
      out.set(id, hit.fmt);
    }
    return out;
  }, [rules, rows]);

  const saveRules = useCallback((next: CondRule[]) => {
    setRules(next);
    void fetch("/api/sheet-rules", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rules: next }) }).catch(() => {});
  }, []);

  // Positions that formulas use: letters = visible columns, numbers = position in the base (unsorted, unfiltered) row order.
  colPosRef.current = new Map(allCols.map((c, i) => [String(c.key), i]));
  rowPosRef.current = new Map(rows.map((r, i) => [r.id, i]));
  const visibleKeysPos = useMemo(() => new Map(COLUMNS.map((c, i) => [String(c.key), i])), [COLUMNS]);
  const toA1 = useCallback((stable: string) => stableToA1(stable, visibleKeysPos, rowPosRef.current), [visibleKeysPos]);

  /** Commits text typed into a cell or the formula bar: "=..." becomes a live formula, anything else a plain value. */
  const commitText = useCallback((id: number, key: keyof OrderSheetRow, text: string) => {
    const col = allCols.find((c) => c.key === key);
    const hadFormula = Boolean(formulasRef.current[id]?.[String(key)]);
    if (text.trim().startsWith("=") && col && col.type !== "select" && !isComputed(key)) {
      pushUndo();
      const stable = a1ToStable(text.trim(), COLUMNS.map((c) => String(c.key)), rows.map((r) => r.id));
      setFormulas((prev) => ({ ...prev, [id]: { ...(prev[id] ?? {}), [String(key)]: stable } }));
      setDirtyIds((prev) => new Set(prev).add(id));
      return;
    }
    if (hadFormula) {
      setFormulas((prev) => {
        const row = { ...(prev[id] ?? {}) };
        delete row[String(key)];
        return { ...prev, [id]: row };
      });
    }
    updateCell(id, key, col ? coerceColValue(col, text) : text);
  }, [allCols, COLUMNS, rows, pushUndo, updateCell]);

  // Live recalculation: formula results are written into the row fields so auto-save keeps the order data (invoices, reports) correct.
  useEffect(() => {
    const ids = Object.keys(formulas).filter((k) => Object.keys(formulas[Number(k)] ?? {}).length > 0);
    if (ids.length === 0) { setFormulaErrors((p) => (Object.keys(p).length ? {} : p)); return; }
    const byId = new Map(rows.map((r) => [r.id, r]));
    const colByKey = new Map(allCols.map((c) => [String(c.key), c]));
    const res = evaluateFormulas(formulas, rows.map((r) => r.id), allCols.map((c) => String(c.key)), (id, k) => byId.get(id)?.[k as keyof OrderSheetRow]);
    const errs: Record<number, Record<string, string>> = {};
    const writes: { id: number; key: keyof OrderSheetRow; value: string | number }[] = [];
    for (const [ck, e] of res.errors) { const [id, k] = ck.split("|"); (errs[Number(id)] ??= {})[k] = e; }
    for (const [ck, v] of res.values) {
      const [idStr, k] = ck.split("|");
      const id = Number(idStr), row = byId.get(id), col = colByKey.get(k);
      if (!row || !col) continue;
      let next: string | number;
      if (col.type === "number") {
        const n = typeof v === "number" ? v : Number(String(v).replace(/,/g, ""));
        if (!Number.isFinite(n)) { (errs[id] ??= {})[k] = "#VALUE!"; continue; }
        next = Math.round(n * 1e6) / 1e6;
      } else next = typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : String(v);
      if (String(row[k as keyof OrderSheetRow] ?? "") !== String(next)) writes.push({ id, key: k as keyof OrderSheetRow, value: next });
    }
    setFormulaErrors((p) => (JSON.stringify(p) === JSON.stringify(errs) ? p : errs));
    if (writes.length > 0) {
      const wById = new Map<number, typeof writes>();
      for (const w of writes) wById.set(w.id, [...(wById.get(w.id) ?? []), w]);
      setRows((prev) => prev.map((r) => {
        const list = wById.get(r.id);
        if (!list) return r;
        let cur = r;
        for (const w of list) cur = applyRowFormula(cur, w.key, w.value);
        return cur;
      }));
      setDirtyIds((prev) => { const n = new Set(prev); for (const id of wById.keys()) n.add(id); return n; });
    }
  }, [rows, formulas, allCols, applyRowFormula]);

  useEffect(() => {
    function onMouseUp() {
      if (fillTargetR !== null && sel) {
        const { minR, maxR, minC, maxC } = normSel(sel);
        const srcHeight = maxR - minR + 1;
        const targets: PasteTarget[] = [];
        const fillRow = (r: number) => {
          const srcR = minR + (((r - minR) % srcHeight) + srcHeight) % srcHeight;
          for (let c = minC; c <= maxC && c < COLUMNS.length; c++) targets.push({ r, c, src: sourceCell(srcR, c) });
        };
        if (fillTargetR > maxR) {
          for (let r = maxR + 1; r <= fillTargetR && r < visibleRows.length; r++) fillRow(r);
          setSel({ r1: minR, c1: minC, r2: fillTargetR, c2: maxC });
        } else if (fillTargetR < minR) {
          for (let r = Math.max(0, fillTargetR); r < minR; r++) fillRow(r);
          setSel({ r1: fillTargetR, c1: minC, r2: maxR, c2: maxC });
        }
        pasteCellsRef.current(targets);
      }
      setIsSelecting(false);
      setFillTargetR(null);
    }
    window.addEventListener("mouseup", onMouseUp);
    return () => window.removeEventListener("mouseup", onMouseUp);
  }, [fillTargetR, sel, visibleRows, applyBatchUpdates, COLUMNS]);

  // Auto-scroll left/right/up/down while drag-selecting or fill-dragging near/outside table edges
  useEffect(() => {
    if (!isSelecting && fillTargetR === null) {
      lastPointerRef.current = null;
      return;
    }

    function onMouseMove(e: MouseEvent) {
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
    }
    window.addEventListener("mousemove", onMouseMove);

    let rafId = 0;
    const step = () => {
      const box = scrollContainerRef.current;
      const ptr = lastPointerRef.current;
      if (box && ptr) {
        const rect = box.getBoundingClientRect();
        const edgeRight = 44;
        const edgeLeft = box.scrollLeft > 0 ? 225 : 44;
        const edgeTop = 68; // account for sticky header + filter row
        const edgeBottom = 36;

        let dx = 0;
        let dy = 0;
        if (ptr.x < rect.left + edgeLeft) dx = -Math.min(24, Math.max(6, Math.round((rect.left + edgeLeft - ptr.x) / 4)));
        else if (ptr.x > rect.right - edgeRight) dx = Math.min(24, Math.max(6, Math.round((ptr.x - (rect.right - edgeRight)) / 4)));

        if (ptr.y < rect.top + edgeTop) dy = -Math.min(24, Math.max(6, Math.round((rect.top + edgeTop - ptr.y) / 4)));
        else if (ptr.y > rect.bottom - edgeBottom) dy = Math.min(24, Math.max(6, Math.round((ptr.y - (rect.bottom - edgeBottom)) / 4)));

        if (dx !== 0 || dy !== 0) {
          box.scrollLeft += dx;
          box.scrollTop += dy;

          const probeX = Math.min(rect.right - 8, Math.max(rect.left + 44, ptr.x));
          const probeY = Math.min(rect.bottom - 8, Math.max(rect.top + 68, ptr.y));
          const el = document.elementFromPoint(probeX, probeY)?.closest("[data-cell-r]") as HTMLElement | null;
          if (el) {
            const rIdx = Number(el.dataset.cellR);
            const cIdx = Number(el.dataset.cellC);
            if (!Number.isNaN(rIdx) && !Number.isNaN(cIdx)) {
              if (fillTargetR !== null) {
                setFillTargetR(rIdx);
              } else if (isSelecting) {
                setSel((prev) => (prev ? { ...prev, r2: rIdx, c2: cIdx } : prev));
              }
            }
          }
        }
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);

    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      cancelAnimationFrame(rafId);
    };
  }, [isSelecting, fillTargetR]);

  function sourceCell(r: number, c: number): SourceCell {
    const row = visibleRows[r], col = COLUMNS[c];
    return {
      value: String(row?.[col.key] ?? ""),
      formula: row ? formulasRef.current[row.id]?.[String(col.key)] : undefined,
      rowPos: row ? rowPosRef.current.get(row.id) ?? 0 : 0,
      colIdx: c,
    };
  }

  /** Writes copied cells: formulas are shifted to their new place like Excel, plain values are copied. */
  function pasteCells(targets: PasteTarget[]) {
    const keys = COLUMNS.map((c) => String(c.key));
    const ids = rows.map((r) => r.id);
    const updates: { id: number; key: keyof OrderSheetRow; value: string | number }[] = [];
    const newFormulas: { id: number; key: string; formula: string }[] = [];
    for (const t of targets) {
      const row = visibleRows[t.r], col = COLUMNS[t.c];
      if (!row || !col || isComputed(col.key)) continue;
      const canCompute = col.type !== "select";
      if (t.src.formula && canCompute) {
        const rowPos = rowPosRef.current.get(row.id) ?? 0;
        newFormulas.push({ id: row.id, key: String(col.key), formula: shiftStable(t.src.formula, rowPos - t.src.rowPos, t.c - t.src.colIdx, keys, ids) });
      } else if (!t.src.formula && canCompute && t.src.value.trim().startsWith("=")) {
        newFormulas.push({ id: row.id, key: String(col.key), formula: a1ToStable(t.src.value.trim(), keys, ids) });
      } else {
        updates.push({ id: row.id, key: col.key, value: coerceColValue(col, t.src.value) });
      }
    }
    if (updates.length > 0) applyBatchUpdates(updates);
    else if (newFormulas.length > 0) pushUndo();
    if (newFormulas.length === 0) return;
    setFormulas((prev) => {
      const next = { ...prev };
      for (const f of newFormulas) next[f.id] = { ...(next[f.id] ?? {}), [f.key]: f.formula };
      return next;
    });
    setDirtyIds((prev) => {
      const next = new Set(prev);
      for (const f of newFormulas) next.add(f.id);
      return next;
    });
  }
  pasteCellsRef.current = pasteCells;

  async function copySelectionToClipboard() {
    if (!sel) return;
    const { minR, maxR, minC, maxC } = normSel(sel);
    const cells: SourceCell[][] = [];
    for (let r = minR; r <= maxR && r < visibleRows.length; r++) {
      const line: SourceCell[] = [];
      for (let c = minC; c <= maxC && c < COLUMNS.length; c++) line.push(sourceCell(r, c));
      cells.push(line);
    }
    const text = cells.map((line) => line.map((x) => x.value).join("\t")).join("\n");
    clipRef.current = { text, cells };
    const withFormulas = cells.some((line) => line.some((x) => x.formula));
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard blocked: pasting inside the sheet still works
    }
    setCopyToast(`Copied ${maxR - minR + 1}×${maxC - minC + 1} cell(s)${withFormulas ? " with formulas" : ""}`);
    setTimeout(() => setCopyToast(""), 1800);
  }

  function applyPastedText(text: string) {
    if (!sel || !text) return;
    const { minR, maxR, minC, maxC } = normSel(sel);
    const clean = text.replace(/\r\n/g, "\n").replace(/\n$/, "");
    const own = clipRef.current && clipRef.current.text === clean ? clipRef.current.cells : null;
    const block: SourceCell[][] = own ?? clean.split("\n").map((line) => line.split("\t").map((value) => ({ value, rowPos: 0, colIdx: 0 })));
    const h = block.length, w = Math.max(...block.map((l) => l.length));
    // A selection bigger than the copied block is filled with repeats of it.
    const height = maxR > minR && (maxR - minR + 1) % h === 0 ? maxR - minR + 1 : h;
    const width = maxC > minC && (maxC - minC + 1) % w === 0 ? maxC - minC + 1 : w;
    const targets: PasteTarget[] = [];
    for (let r = 0; r < height && minR + r < visibleRows.length; r++) {
      for (let c = 0; c < width && minC + c < COLUMNS.length; c++) {
        const src = block[r % h][c % w];
        if (src) targets.push({ r: minR + r, c: minC + c, src });
      }
    }
    setSel({ r1: minR, c1: minC, r2: Math.min(visibleRows.length - 1, minR + height - 1), c2: Math.min(COLUMNS.length - 1, minC + width - 1) });
    pasteCells(targets);
  }

  function handleGridKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    // Alignment: Ctrl+E centre, Ctrl+R right, Ctrl+L left (browsers do not let a page take over Ctrl+W).
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (k === "e" || k === "r" || k === "l" || k === "w")) {
      e.preventDefault(); // also while typing, so Ctrl+R does not reload the page
      if (!editing) formatSelection({ al: k === "e" ? "center" : k === "r" ? "right" : "left" });
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (k === "b" || k === "i" || k === "u")) {
      e.preventDefault(); // Ctrl+U would otherwise open the page source
      if (editing || !sel) return;
      const n = normSel(sel);
      const cur = meta[visibleRows[n.minR]?.id ?? -1]?.[String(COLUMNS[n.minC]?.key)]?.fmt ?? {};
      formatSelection({ [k]: cur[k] ? undefined : 1 });
      return;
    }
    if (editing) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && (active.tagName === "INPUT" || active.tagName === "SELECT" || active.tagName === "TEXTAREA")) return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      if (filteredRows.length > 0) {
        setShown(filteredRows.length);
        setSel({ r1: 0, c1: 0, r2: filteredRows.length - 1, c2: COLUMNS.length - 1 });
        setCopyToast(`Selected all ${filteredRows.length} row(s) — Ctrl+C to copy`);
        setTimeout(() => setCopyToast(""), 2000);
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (k === "y" || (k === "z" && e.shiftKey))) {
      e.preventDefault();
      redo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && sel) {
      e.preventDefault();
      void copySelectionToClipboard();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && k === "d" && sel) {
      e.preventDefault();
      const { minR, maxR, minC, maxC } = normSel(sel);
      const targets: PasteTarget[] = [];
      for (let r = minR + 1; r <= maxR && r < visibleRows.length; r++) {
        for (let c = minC; c <= maxC && c < COLUMNS.length; c++) targets.push({ r, c, src: sourceCell(minR, c) });
      }
      if (targets.length > 0) {
        pasteCells(targets);
        setCopyToast(`Filled down ${maxR - minR} row(s)`);
        setTimeout(() => setCopyToast(""), 1800);
      }
      return;
    }
    if (!sel) return;

    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      const baseR = e.shiftKey ? sel.r2 : sel.r1;
      const baseC = e.shiftKey ? sel.c2 : sel.c1;
      const jump = e.ctrlKey || e.metaKey;
      let nr = baseR, nc = baseC;
      if (e.key === "ArrowRight") nc = jump ? COLUMNS.length - 1 : Math.min(COLUMNS.length - 1, baseC + 1);
      else if (e.key === "ArrowLeft") nc = jump ? 0 : Math.max(0, baseC - 1);
      else if (e.key === "ArrowDown") nr = jump ? Math.max(0, visibleRows.length - 1) : Math.min(visibleRows.length - 1, baseR + 1);
      else if (e.key === "ArrowUp") nr = jump ? 0 : Math.max(0, baseR - 1);

      if (e.shiftKey) setSel({ r1: sel.r1, c1: sel.c1, r2: nr, c2: nc });
      else setSel({ r1: nr, c1: nc, r2: nr, c2: nc });

      revealCell(nr, nc);
      return;
    }

    if (e.key === "Tab") {
      e.preventDefault();
      const nc = Math.max(0, Math.min(COLUMNS.length - 1, sel.c1 + (e.shiftKey ? -1 : 1)));
      setSel({ r1: sel.r1, c1: nc, r2: sel.r1, c2: nc });
      revealCell(sel.r1, nc);
      return;
    }

    if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      setEditSeed(null);
      setEditing({ r: sel.r1, c: sel.c1 });
      return;
    }
    // Just start typing on a focused cell: it opens for editing with that character (dropdown cells open their list).
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const col = COLUMNS[sel.c1];
      if (col && !isComputed(col.key)) {
        e.preventDefault();
        setEditSeed(e.key);
        setEditing({ r: sel.r1, c: sel.c1 });
      }
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      const { minR, maxR, minC, maxC } = normSel(sel);
      const updates: { id: number; key: keyof OrderSheetRow; value: string | number }[] = [];
      for (let r = minR; r <= maxR && r < visibleRows.length; r++) {
        for (let c = minC; c <= maxC && c < COLUMNS.length; c++) {
          const col = COLUMNS[c];
          if (isComputed(col.key)) continue;
          updates.push({ id: visibleRows[r].id, key: col.key, value: col.type === "number" ? 0 : "" });
        }
      }
      applyBatchUpdates(updates);
    }
  }

  const onCellMouseDown = useCallback((e: React.MouseEvent, idx: number, cIdx: number) => {
    if ((e.target as HTMLElement).dataset.fillHandle) return;
    if (editing && editing.r === idx && editing.c === cIdx) return;
    setEditing(null);
    gridRef.current?.focus({ preventScroll: true });
    if (e.shiftKey && sel) {
      setSel({ r1: sel.r1, c1: sel.c1, r2: idx, c2: cIdx });
    } else {
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      setSel({ r1: idx, c1: cIdx, r2: idx, c2: cIdx });
      setIsSelecting(true);
    }
  }, [editing, sel]);

  const onCellMouseEnter = useCallback((idx: number, cIdx: number) => {
    if (fillTargetR !== null) setFillTargetR(idx);
    else if (isSelecting) setSel((prev) => (prev ? { ...prev, r2: idx, c2: cIdx } : prev));
  }, [fillTargetR, isSelecting]);

  const onCellDoubleClick = useCallback((idx: number, cIdx: number) => {
    setSel({ r1: idx, c1: cIdx, r2: idx, c2: cIdx });
    setEditSeed(null);
    setEditing({ r: idx, c: cIdx });
  }, []);

  const onStartFill = useCallback((e: React.MouseEvent, idx: number) => {
    e.stopPropagation();
    e.preventDefault();
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    setFillTargetR(idx);
  }, []);

  const onStopEdit = useCallback((moveRowDelta = 0) => {
    setEditing(null);
    setEditSeed(null);
    if (moveRowDelta !== 0) {
      setSel((prev) => {
        if (!prev) return prev;
        const nr = Math.max(0, Math.min(visibleRows.length - 1, prev.r1 + moveRowDelta));
        setTimeout(() => revealCell(nr, prev.c1), 0);
        return { r1: nr, c1: prev.c1, r2: nr, c2: prev.c1 };
      });
    }
    gridRef.current?.focus({ preventScroll: true });
  }, [visibleRows.length, revealCell]);

  const selectedSet = new Set(selectedIds);
  const allVisibleChecked = filteredRows.length > 0 && filteredRows.every((r) => selectedSet.has(r.id));

  const toggleAll = useCallback(() => {
    if (allVisibleChecked) {
      const vis = new Set(filteredRows.map((r) => r.id));
      setSelectedIds((prev) => prev.filter((id) => !vis.has(id)));
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const r of filteredRows) next.add(r.id);
        return Array.from(next);
      });
    }
  }, [allVisibleChecked, filteredRows]);

  const toggleOne = useCallback((id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const switchView = (next: "sheet" | "app" | "rows") => {
    setView(next);
    setSel(null);
    setEditing(null);
    setColMenu(null);
    setCondOpen(false);
    setFind((p) => ({ ...p, open: false }));
    try { localStorage.setItem("sheetView", next); } catch { /* not remembered */ }
  };

  /** Back to the spreadsheet with that order's row selected. */
  const openInSheet = (id: number) => {
    const at = filteredRows.findIndex((r) => r.id === id);
    switchView("sheet");
    if (at < 0) return;
    setShown((n) => Math.max(n, at + 30));
    setSel({ r1: at, c1: 0, r2: at, c2: 0 });
    setTimeout(() => revealCell(at, 0), 150);
  };

  function exportCsv() {
    const headers = COLUMNS.map((c) => c.label);
    const esc = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      headers.map(esc).join(","),
      ...filteredRows.map((r) => COLUMNS.map((c) => esc(r[c.key])).join(",")),
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `order-sheet-${new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const changedRows = useMemo(() => rows.filter((r) => dirtyIds.has(r.id)), [rows, dirtyIds]);
  const parsedPasteRows = useMemo(() => parsePastedAppendRows(pasteText, pasteDefaultPage, COLUMNS), [pasteText, pasteDefaultPage, COLUMNS]);
  void saveAction;

  async function handleAppendPastedRows() {
    if (parsedPasteRows.length === 0 || appending) return;
    setAppending(true);
    setAppendError("");
    try {
      const res = await fetch("/api/sheet-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ append: parsedPasteRows }),
      });
      const json = (await res.json()) as { ok?: boolean; createdRows?: OrderSheetRow[]; error?: string };
      if (!res.ok || !json.ok || !Array.isArray(json.createdRows)) {
        setAppendError(json.error || "Failed to append rows.");
      } else {
        setRows((prev) => [...json.createdRows!.slice().reverse(), ...prev]);
        setPasteModalOpen(false);
        setPasteText("");
        setCopyToast(`Appended ${json.createdRows.length} row(s) ✓`);
        setTimeout(() => setCopyToast(""), 3500);
      }
    } catch {
      setAppendError("Network error while appending rows.");
    } finally {
      setAppending(false);
    }
  }

  /** Puts server-calculated Pathao charges into the grid without marking rows as edited. */
  const applyCharges = useCallback((list?: { id: number; codCharge: number; courierFee: number; courierCost: number; feeEst: number; pathaoDiscount: number }[]) => {
    if (!list || list.length === 0) return;
    const byId = new Map(list.map((c) => [c.id, c]));
    setRows((prev) => {
      let changed = false;
      const next = prev.map((r) => {
        const c = byId.get(r.id);
        if (!c || (Number(r.codCharge) === c.codCharge && Number(r.courierFee) === c.courierFee && Number(r.courierCost) === c.courierCost && r.feeEst === c.feeEst && Number(r.pathaoDiscount ?? 0) === c.pathaoDiscount)) return r;
        changed = true;
        return { ...r, codCharge: c.codCharge, courierFee: c.courierFee, courierCost: c.courierCost, feeEst: c.feeEst, pathaoDiscount: c.pathaoDiscount };
      });
      return changed ? next : prev;
    });
  }, []);

  useEffect(() => {
    void fillMissingCharges().then(applyCharges).catch(() => {});
  }, [applyCharges]);

  const saveNow = useCallback(async (rowsToSave: OrderSheetRow[]) => {
    if (rowsToSave.length === 0 || savingInFlightRef.current) return;
    savingInFlightRef.current = true;
    setSaveStatus("saving");
    try {
      const res = await fetch("/api/sheet-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ changes: rowsToSave.map((r) => ({ ...r, formulas: formulasRef.current[r.id] ?? {} })) }),
      });
      const json = (await res.json()) as { ok?: boolean; savedIds?: number[]; charges?: { id: number; codCharge: number; courierFee: number; courierCost: number; feeEst: number; pathaoDiscount: number }[] };
      if (!res.ok || !json.ok) {
        setSaveStatus("error");
      } else {
        const savedSet = new Set(json.savedIds ?? rowsToSave.map((r) => r.id));
        setDirtyIds((prev) => {
          const next = new Set(prev);
          for (const id of savedSet) next.delete(id);
          return next;
        });
        applyCharges(json.charges);
        setSaveStatus("saved");
      }
    } catch {
      setSaveStatus("error");
    } finally {
      savingInFlightRef.current = false;
    }
  }, [applyCharges]);

  useEffect(() => {
    if (dirtyIds.size === 0) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirtyIds]);

  // Debounced auto-save: saves dirty rows in place without page reload or scroll jump
  useEffect(() => {
    if (changedRows.length === 0 || editing !== null) return;
    const timer = setTimeout(() => {
      void saveNow(changedRows);
    }, 1000);
    return () => clearTimeout(timer);
  }, [changedRows, editing, saveNow]);
  const hasFilters = Object.values(filters).some((v) => v.trim() !== "");
  const fmt = (n: number) => new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(n);
  const popupOrders: HistoryOrder[] = [];
  if (dupPopupPhone10) {
    const known = new Map((dupOrdersByPhone10[dupPopupPhone10] ?? []).map((o) => [o.id, o]));
    for (const r of rows) {
      if (last10Digits(r.phone) !== dupPopupPhone10) continue;
      const k = known.get(r.id);
      popupOrders.push({
        id: r.id, queryNo: r.queryNo, invoiceNo: r.invoiceNo, date: r.date, customerName: r.customerName, phone: r.phone, address: r.address,
        pageName: r.pageName, status: r.status, paymentMode: r.paymentMode, total: Number(r.total) || 0, paid: Number(r.paid) || 0,
        discount: Number(r.discount) || 0, courier: r.courier, trackingNo: r.trackingNo, note: r.note,
        dupAccepted: k?.dupAccepted ?? r.dupAccepted ?? 0,
        items: k?.items ?? (r.productSku ? [{ sku: r.productSku, name: r.productNameList, size: r.size, qty: Number(r.productQty) || 1, price: 0 }] : []),
      });
    }
    for (const o of known.values()) if (o.status === "New") popupOrders.push(o);
  }
  const norm = sel ? normSel(sel) : null;

  return (
    <div
      ref={gridRef}
      data-sheet="1"
      tabIndex={0}
      onKeyDown={view === "sheet" ? handleGridKeyDown : undefined}
      onPaste={(e) => {
        if (editing || view !== "sheet") return;
        const active = document.activeElement as HTMLElement | null;
        if (active && (active.tagName === "INPUT" || active.tagName === "SELECT" || active.tagName === "TEXTAREA")) return;
        const text = e.clipboardData?.getData("text/plain") ?? "";
        if (!sel || !text) return;
        e.preventDefault();
        applyPastedText(text);
      }}
      style={{ outline: "none" }}
    >
      {/* The main actions are shown in the page's top bar, just before Generate Bill. */}
      {actionSlot && createPortal(
        <>
          {changedRows.length > 0 || saveStatus === "saving" ? (
            <button type="button" className="btn" disabled={saveStatus === "saving"} onClick={() => void saveNow(changedRows)}>
              {saveStatus === "saving" ? "Saving…" : `Save (${changedRows.length})`}
            </button>
          ) : (
            <span className="os-saved" title="Changes are saved automatically">✓ Saved</span>
          )}

          {saveStatus === "error" && (
            <span className="badge bad">Auto-save failed — click Save</span>
          )}

          {selectedIds.length > 0 && (
            <div className="os-selected">
              <button type="button" className="os-count" title="Clear the selection" onClick={() => setSelectedIds([])}>{selectedIds.length} selected ✕</button>
              <button type="button" className="btn secondary" onClick={() => window.location.assign(`/sales/bulk-print?ids=${selectedIds.join(",")}`)}>🖨 Print</button>
              <form action={bulkAction} style={{ display: "inline-flex", alignItems: "center", gap: 6, margin: 0 }}>
                <input type="hidden" name="returnTo" value="/sheet-edit?tab=orders" />
                {selectedIds.map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
                <select name="bulkAction" defaultValue="">
                  <option value="">Bulk action…</option>
                  <option value="print">Bulk Print Selected</option>
                  <option value="steadfast">Steadfast Bulk Order</option>
                  <option value="pathao">Pathao Bulk Order</option>
                  {ORDER_STATUSES.map((s) => <option key={s} value={s}>Set Status: {s}</option>)}
                </select>
                <button className="btn secondary">Apply</button>
              </form>
              <form
                action={bulkAction}
                onSubmit={(e) => {
                  if (!window.confirm(`Permanently delete ${selectedIds.length} order(s)? This cannot be undone. Parcels already sent to a courier are not cancelled.`)) e.preventDefault();
                }}
                style={{ margin: 0 }}
              >
                <input type="hidden" name="returnTo" value="/sheet-edit?tab=orders" />
                <input type="hidden" name="bulkAction" value="delete" />
                {selectedIds.map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
                <button className="btn danger">🗑 Delete</button>
              </form>
            </div>
          )}

          <button type="button" className="btn secondary" onClick={() => { setAppendError(""); setPasteModalOpen(true); }}>
            + Paste rows
          </button>
          <button type="button" className="btn secondary" onClick={exportCsv}>⬆ Export</button>
          {undoStack.length > 0 && (
            <button type="button" className="btn secondary" title="Ctrl+Z in Sheet view" onClick={undo}>↶ Undo</button>
          )}
          {hasFilters && (
            <button type="button" className="btn danger" onClick={() => { setFilters({}); setShown(CHUNK); }}>
              Clear Filters ({filteredRows.length}/{rows.length})
            </button>
          )}
          {copyToast && <span className="badge ok">{copyToast}</span>}
        </>,
        actionSlot,
      )}
      <div className="toolbar" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>

        <div className="om-switch" role="group" aria-label="Order sheet view">
          <button type="button" className={view === "sheet" ? "on" : ""} aria-pressed={view === "sheet"} onClick={() => switchView("sheet")}>▦ Sheet</button>
          <button type="button" className={view === "app" ? "on" : ""} aria-pressed={view === "app"} onClick={() => switchView("app")}>✨ Cards</button>
          <button type="button" className={view === "rows" ? "on" : ""} aria-pressed={view === "rows"} onClick={() => switchView("rows")}>☰ Rows</button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap", marginLeft: "auto", position: "relative" }}>
        {view === "sheet" && hiddenCols.map((c) => (
          <button
            key={String(c.key)}
            type="button"
            title="Add this column back"
            onClick={() => addColumn(String(c.key), allCols.slice(allCols.findIndex((x) => x.key === c.key) + 1).find((x) => !layout.hidden.includes(String(x.key)))?.key as string ?? "__end__")}
            style={{ border: "1px dashed #94a3b8", background: "#f8fafc", color: "#475569", borderRadius: 4, fontSize: 10.5, padding: "1px 6px", cursor: "pointer" }}
          >+ {c.label}</button>
        ))}
        <button
          type="button"
          className="btn secondary"
          title="Who changed this cell, when, and what it was before (select a cell first)"
          style={{ padding: "5px 12px", fontSize: 13, fontWeight: 700 }}
          onClick={() => {
            const row = sel ? visibleRows[sel.r1] : undefined;
            const col = sel ? COLUMNS[sel.c1] : undefined;
            if (row && col) {
              const letter = (n: number) => { let s = ""; for (let x = n + 1; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s; return s; };
              setHist({ scope: "cell", orderId: row.id, field: String(col.key), address: `${letter(sel!.c1)}${(rowPosRef.current.get(row.id) ?? 0) + 1}`, label: col.label });
            } else {
              setHist({ scope: "all", orderId: 0, field: "", address: "", label: "" });
            }
          }}
        >🕘 History</button>
        <button
          type="button"
          className={`btn ${attentionCount ? "danger" : "secondary"}`}
          onClick={() => setDupListOpen(true)}
          title="List customers (by phone) who have more than one order"
          style={{ padding: "5px 14px", fontSize: 13, fontWeight: 700 }}
        >🔍 Find Duplicates ({dupGroups.length})</button>
        <button
          type="button"
          disabled={codBusy}
          title="Fetch the latest status of open Pathao orders. Reloads the sheet."
          onClick={async () => {
            if (!window.confirm("Sync Pathao statuses? Unsaved edits in the sheet will be lost on reload — save first.")) return;
            setCodBusy(true);
            const r = await syncAllPathaoInline();
            setCodBusy(false);
            window.alert(r.message);
            if (r.ok) window.location.reload();
          }}
          aria-label="Sync Pathao statuses"
          style={{ border: "1px solid #94a3b8", background: "#fff", borderRadius: 4, fontSize: 15, lineHeight: 1, padding: "2px 8px", cursor: codBusy ? "wait" : "pointer", opacity: codBusy ? 0.5 : 1 }}
        >⟳</button>
        </div>
        </div>
      </div>

      {colMenu && (() => {
        const i = COLUMNS.findIndex((c) => String(c.key) === colMenu.key);
        const before = colMenu.side === "left" ? colMenu.key : String(COLUMNS[i + 1]?.key ?? "__end__");
        const close = () => setColMenu(null);
        const addNew = () => {
          const name = newColName.trim().slice(0, 60);
          if (!name) return;
          addColumn(`custom_${Date.now().toString(36)}`, before, name);
          close();
        };
        const item: React.CSSProperties = { display: "block", width: "100%", textAlign: "left", border: "none", background: "transparent", padding: "6px 8px", cursor: "pointer", borderRadius: 4, fontSize: 12 };
        return (
          <>
            <div style={{ position: "fixed", inset: 0, zIndex: 890 }} onClick={close} />
            <div
              style={{ position: "fixed", top: colMenu.y, left: colMenu.x, zIndex: 900, width: 240, maxHeight: "60vh", overflowY: "auto", background: "#fff", border: "1px solid #cbd5e1", borderRadius: 8, boxShadow: "0 8px 24px rgba(0,0,0,.18)", padding: 6, fontSize: 12 }}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") close(); }}
            >
              {colMenu.side === null ? (
                <>
                  <button type="button" style={item} onClick={() => setColMenu({ ...colMenu, side: "left" })}>⬅ Insert column left</button>
                  <button type="button" style={item} onClick={() => setColMenu({ ...colMenu, side: "right" })}>➡ Insert column right</button>
                </>
              ) : (
                <>
                  <b style={{ display: "block", padding: "2px 4px 6px" }}>Insert {colMenu.side} of {COLUMNS[i]?.label}</b>
                  <div style={{ display: "flex", gap: 4 }}>
                    <input autoFocus value={newColName} placeholder="New column name" onChange={(e) => setNewColName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addNew(); } }} style={{ flex: 1, minWidth: 0 }} />
                    <button type="button" className="btn" style={{ padding: "3px 10px", fontSize: 12 }} disabled={!newColName.trim()} onClick={addNew}>Add</button>
                  </div>
                  {hiddenCols.length > 0 && <div style={{ padding: "8px 4px 2px", color: "#64748b" }}>Or bring back a hidden column:</div>}
                  {hiddenCols.map((h) => (
                    <button key={String(h.key)} type="button" style={item} onClick={() => { addColumn(String(h.key), before); close(); }}>{h.label}</button>
                  ))}
                </>
              )}
            </div>
          </>
        );
      })()}

      {find.open && (
        <div style={{ position: "fixed", top: 70, right: 24, zIndex: 900, background: "#fff", border: "1px solid #cbd5e1", borderRadius: 8, boxShadow: "0 8px 24px rgba(0,0,0,.18)", padding: 10, width: 330, fontSize: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <b>{find.replaceMode ? "Find and replace" : "Find"}</b>
            <span>
              <button type="button" className="btn secondary" style={{ padding: "1px 7px", fontSize: 11, marginRight: 6 }} onClick={() => setFind((p) => ({ ...p, replaceMode: !p.replaceMode }))}>{find.replaceMode ? "Find only" : "Replace…"}</button>
              <button type="button" onClick={() => setFind((p) => ({ ...p, open: false }))} style={{ border: "none", background: "transparent", cursor: "pointer", fontSize: 14 }}>✕</button>
            </span>
          </div>
          <input
            id="sheet-find-input"
            value={find.q}
            placeholder="Find"
            onChange={(e) => setFind((p) => ({ ...p, q: e.target.value, at: -1 }))}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); goToMatch(e.shiftKey ? find.at - 1 : find.at + 1); } else if (e.key === "Escape") setFind((p) => ({ ...p, open: false })); }}
            style={{ width: "100%", marginBottom: 6 }}
          />
          {find.replaceMode && (
            <input value={find.rep} placeholder="Replace with" onChange={(e) => setFind((p) => ({ ...p, rep: e.target.value }))} style={{ width: "100%", marginBottom: 6 }} />
          )}
          <div style={{ display: "flex", gap: 12, marginBottom: 6 }}>
            <label><input type="checkbox" checked={find.matchCase} onChange={(e) => setFind((p) => ({ ...p, matchCase: e.target.checked, at: -1 }))} /> Match case</label>
            <label><input type="checkbox" checked={find.whole} onChange={(e) => setFind((p) => ({ ...p, whole: e.target.checked, at: -1 }))} /> Whole cell</label>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" className="btn secondary" style={{ padding: "2px 8px" }} disabled={findMatches.length === 0} onClick={() => goToMatch(find.at - 1)}>◀ Prev</button>
            <button type="button" className="btn secondary" style={{ padding: "2px 8px" }} disabled={findMatches.length === 0} onClick={() => goToMatch(find.at + 1)}>Next ▶</button>
            <span style={{ color: "#64748b" }}>{find.q === "" ? "" : findMatches.length === 0 ? "No matches" : `${find.at >= 0 ? find.at + 1 : 0} of ${findMatches.length}`}</span>
          </div>
          {find.replaceMode && (
            <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
              <button type="button" className="btn secondary" style={{ padding: "2px 8px" }} disabled={find.at < 0} onClick={() => { const a = find.at; replaceMatches(a); }}>Replace</button>
              <button type="button" className="btn" style={{ padding: "2px 8px" }} disabled={findMatches.length === 0} onClick={() => { if (window.confirm(`Replace all ${findMatches.length} match(es)?`)) replaceMatches(null); }}>Replace all</button>
            </div>
          )}
        </div>
      )}
      {view !== "sheet" ? (
        <OrderSheetModern
          layout={view === "rows" ? "rows" : "cards"}
          rows={filteredRows}
          selectedIds={selectedIds}
          dupCounts={phoneCounts}
          dupSerials={dupSerials}
          dupInfos={dupInfos}
          dupColors={phoneColors}
          dupColoursOn={dupColoursOn}
          dirtyIds={dirtyIds}
          onToggle={toggleOne}
          onUpdate={updateCell}
          onOpenDup={setDupPopupPhone10}
          onOpenInSheet={openInSheet}
          tools={
            <>
              <div className="om-switch" role="group" aria-label="Order sheet view">
                <button type="button" onClick={() => switchView("sheet")} title="Sheet view">▦</button>
                <button type="button" className={view === "app" ? "on" : ""} onClick={() => switchView("app")} title="Cards view">✨</button>
                <button type="button" className={view === "rows" ? "on" : ""} onClick={() => switchView("rows")} title="Rows view">☰</button>
              </div>
              {changedRows.length > 0 || saveStatus === "saving" ? (
                <button type="button" className="btn" disabled={saveStatus === "saving"} onClick={() => void saveNow(changedRows)}>{saveStatus === "saving" ? "Saving…" : `Save (${changedRows.length})`}</button>
              ) : (
                <span className="os-saved">✓ Saved</span>
              )}
              {undoStack.length > 0 && <button type="button" className="btn secondary" onClick={undo}>↶ Undo</button>}
              <button type="button" className={`btn ${attentionCount ? "danger" : "secondary"}`} onClick={() => setDupListOpen(true)} title="Customers with more than one order">🔍 {dupGroups.length}</button>
              {selectedIds.length > 0 && (
                <button type="button" className="btn secondary" onClick={() => window.location.assign(`/sales/bulk-print?ids=${selectedIds.join(",")}`)}>🖨 Print {selectedIds.length}</button>
              )}
            </>
          }
          meta={meta}
          onSaveFields={(id, changes) => applyBatchUpdates(changes.map((c) => ({ id, ...c })))}
          onCheck={(id, checked) => saveMeta([{ id, key: CHECKED_KEY, note: checked ? "Checked" : "" }])}
        />
      ) : (
      <>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <div style={{ flex: "1 1 300px", minWidth: 0 }}>
      {(() => {
        const selRow = norm ? visibleRows[norm.minR] : undefined;
        const selCol = norm ? COLUMNS[norm.minC] : undefined;
        const address = selRow && selCol && norm
          ? `${colLetter(norm.minC)}${(rowPosRef.current.get(selRow.id) ?? 0) + 1}${norm.maxR !== norm.minR || norm.maxC !== norm.minC ? `:${colLetter(norm.maxC)}${(rowPosRef.current.get(visibleRows[norm.maxR]?.id ?? selRow.id) ?? 0) + 1}` : ""}`
          : "";
        const stable = selRow && selCol ? formulas[selRow.id]?.[String(selCol.key)] : undefined;
        const value = stable ? toA1(stable) : selRow && selCol ? String(selRow[selCol.key] ?? "") : "";
        return (
          <FormulaBar
            address={address}
            value={value}
            disabled={!selRow || !selCol || selCol.type === "select" || isComputed(selCol.key)}
            hint="Start with = to enter a formula, e.g. =E2*D2, =SUM(F2:F20), =IF(A2>5,1,0)"
            onCommit={(text) => { if (selRow && selCol) commitText(selRow.id, selCol.key, text); }}
          />
        );
      })()}
      </div>
      {(() => {
        const first = (norm ? meta[visibleRows[norm.minR]?.id ?? -1]?.[String(COLUMNS[norm.minC]?.key)]?.fmt : undefined) ?? {};
        const btn = (active: boolean): React.CSSProperties => ({ padding: "1px 8px", fontSize: 12, border: "1px solid #cbd5e1", borderRadius: 4, background: active ? "#dbeafe" : "#fff", cursor: "pointer", minWidth: 26 });
        return (
          <div style={{ display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap", fontSize: 11.5, color: "#475569", opacity: norm ? 1 : 0.45, pointerEvents: norm ? undefined : "none" }}>
            <button type="button" style={{ ...btn(!!first.b), fontWeight: 700 }} title="Bold (Ctrl+B)" onClick={() => formatSelection({ b: first.b ? undefined : 1 })}>B</button>
            <button type="button" style={{ ...btn(!!first.i), fontStyle: "italic" }} title="Italic (Ctrl+I)" onClick={() => formatSelection({ i: first.i ? undefined : 1 })}>I</button>
            <button type="button" style={{ ...btn(!!first.u), textDecoration: "underline" }} title="Underline (Ctrl+U)" onClick={() => formatSelection({ u: first.u ? undefined : 1 })}>U</button>
            <label title="Text colour">A <input type="color" value={first.c ?? "#000000"} onChange={(e) => formatSelection({ c: e.target.value })} style={{ width: 24, height: 20, padding: 0, border: "none", verticalAlign: "middle" }} /></label>
            <label title="Fill colour">▧ <input type="color" value={first.bg ?? "#ffffff"} onChange={(e) => formatSelection({ bg: e.target.value })} style={{ width: 24, height: 20, padding: 0, border: "none", verticalAlign: "middle" }} /></label>
            <button type="button" style={btn(first.al === "left")} title="Align left (Ctrl+L)" onClick={() => formatSelection({ al: "left" })}>⬅</button>
            <button type="button" style={btn(first.al === "center")} title="Align centre (Ctrl+E)" onClick={() => formatSelection({ al: "center" })}>↔</button>
            <button type="button" style={btn(first.al === "right")} title="Align right (Ctrl+R)" onClick={() => formatSelection({ al: "right" })}>➡</button>
            <select value={first.nf ?? ""} onChange={(e) => formatSelection({ nf: (e.target.value || undefined) as CellFmt["nf"] })} style={{ height: 24, fontSize: 11.5 }} title="Number format">
              <option value="">Number: plain</option>
              <option value="comma">1,000</option>
              <option value="taka">৳ 1,000</option>
            </select>
            <button type="button" style={btn(false)} title="Remove formatting" onClick={() => formatSelection("clear")}>Clear format</button>
            <button type="button" style={btn(false)} title="Add or edit a note on the selected cell (or right-click a cell)" onClick={() => { if (!norm) return; const r = visibleRows[norm.minR], c = COLUMNS[norm.minC]; if (r && c) editNote(r.id, String(c.key)); }}>📝 Note</button>
          </div>
        );
      })()}
      <button type="button" onClick={toggleDupColours} title="Colour repeat phone numbers and show how many orders each has" style={{ padding: "2px 8px", fontSize: 11.5, border: "1px solid #cbd5e1", borderRadius: 4, background: dupColoursOn ? "#dbeafe" : "#fff", cursor: "pointer" }}>Duplicate colours: {dupColoursOn ? "On" : "Off"}</button>
      <button type="button" onClick={() => setCondOpen((v) => !v)} title="Highlight cells automatically by their value" style={{ padding: "2px 8px", fontSize: 11.5, border: "1px solid #cbd5e1", borderRadius: 4, background: rules.length ? "#dbeafe" : "#fff", cursor: "pointer" }}>Conditional format{rules.length ? ` (${rules.length})` : ""}</button>
      {condOpen && (
        <CondFormatPanel
          rules={rules}
          selection={norm ? {
            cols: COLUMNS.slice(norm.minC, norm.maxC + 1).map((c) => String(c.key)),
            orderIds: visibleRows.slice(norm.minR, norm.maxR + 1).map((r) => r.id),
          } : null}
          labelOf={(k) => allCols.find((c) => String(c.key) === k)?.label ?? k}
          onChange={saveRules}
          onClose={() => setCondOpen(false)}
        />
      )}
      </div>
      {badNames > 0 && (
        <div className="err" style={{ margin: "0 0 4px", padding: "4px 8px", fontSize: 12 }}>
          ⚠ {badNames} order(s) have a name in &quot;Initiate By&quot; that is not in the employee list (marked red). No commission is counted for them.
        </div>
      )}
      <div
        ref={scrollContainerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 800) setShown((n) => (n < filteredRows.length ? n + CHUNK : n));
        }}
        className="card"
        style={{ padding: 0, height: gridHeight, margin: 0, overflow: "auto", position: "relative", border: "1px solid #cbd5e1", borderRadius: 4, userSelect: isSelecting || fillTargetR !== null ? "none" : undefined }}
      >
        <table style={{ fontSize: 12, borderCollapse: "separate", borderSpacing: 0 }}>
          <thead>
            <tr>
              <th style={{ position: "sticky", top: 0, left: 0, zIndex: 5, background: "#f1f5f9", minWidth: 36, textAlign: "center", borderRight: "1px solid #cbd5e1", borderBottom: "1px solid #cbd5e1", padding: "6px 4px" }}>
                <input type="checkbox" checked={allVisibleChecked} onChange={toggleAll} />
              </th>
              {COLUMNS.map((c, ci) => (
                <th
                  key={String(c.key)}
                  title="Click to insert a column left or right"
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("button")) return;
                    const box = e.currentTarget.getBoundingClientRect();
                    setNewColName("");
                    setColMenu({ key: String(c.key), x: Math.max(8, Math.min(box.left, window.innerWidth - 248)), y: box.bottom + 2, side: null });
                  }}
                  style={{
                    cursor: "pointer",
                    position: "sticky",
                    top: 0,
                    left: c.stickyLeft,
                    zIndex: c.stickyLeft !== undefined ? 5 : 3,
                    background: "#f1f5f9",
                    minWidth: c.width,
                    borderRight: "1px solid #cbd5e1",
                    borderBottom: "1px solid #cbd5e1",
                    padding: "6px 8px",
                    whiteSpace: "nowrap",
                  }}
                >
                  <span style={{ fontSize: 9, color: "#94a3b8", marginRight: 5, fontWeight: 700 }}>{colLetter(ci)}</span>{c.label}
                  <button
                    type="button"
                    title={sort?.key === String(c.key) ? (sort.dir === 1 ? "Sorted A→Z (click for Z→A)" : "Sorted Z→A (click to clear)") : "Sort A→Z"}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={() => setSort((p) => (p?.key !== String(c.key) ? { key: String(c.key), dir: 1 } : p.dir === 1 ? { key: String(c.key), dir: -1 } : null))}
                    style={{ marginLeft: 5, border: "none", background: "transparent", color: sort?.key === String(c.key) ? "#2563eb" : "#94a3b8", cursor: "pointer", fontSize: 11, lineHeight: 1, padding: 0, fontWeight: 700 }}
                  >{sort?.key === String(c.key) ? (sort.dir === 1 ? "▲" : "▼") : "⇅"}</button>
                  {!NO_DROPDOWN.has(String(c.key)) && c.type !== "date" && (
                    <button
                      type="button"
                      title="Dropdown values for this column"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={() => {
                        const k = String(c.key);
                        const cur = (layout.dropdowns?.[k] ?? []).join(", ");
                        const text = window.prompt(`Dropdown values for "${c.label}" (comma separated; leave empty to go back to free typing):`, cur);
                        if (text === null) return;
                        const list = [...new Set(text.split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 100);
                        const dd = { ...(layout.dropdowns ?? {}) };
                        if (list.length) dd[k] = list; else delete dd[k];
                        saveLayout({ ...layout, order: fullOrder(), dropdowns: dd });
                      }}
                      style={{ marginLeft: 4, border: "none", background: "transparent", color: layout.dropdowns?.[String(c.key)]?.length ? "#2563eb" : "#cbd5e1", cursor: "pointer", fontSize: 11, lineHeight: 1, padding: 0 }}
                    >▾</button>
                  )}
                  <button
                    type="button"
                    title="Hide this column (it can be added back from the header menu)"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={() => hideColumn(String(c.key))}
                    style={{ marginLeft: 6, border: "none", background: "transparent", color: "#94a3b8", cursor: "pointer", fontSize: 12, lineHeight: 1, padding: 0 }}
                  >×</button>
                </th>
              ))}
            </tr>
            <tr>
              <th style={{ position: "sticky", top: 31, left: 0, zIndex: 5, background: "#f8fafc", borderRight: "1px solid #cbd5e1", borderBottom: "2px solid #94a3b8", padding: 0 }} />
              {COLUMNS.map((c) => (
                <th
                  key={`f-${String(c.key)}`}
                  style={{
                    position: "sticky",
                    top: 31,
                    left: c.stickyLeft,
                    zIndex: c.stickyLeft !== undefined ? 5 : 3,
                    background: "#f8fafc",
                    padding: 0,
                    borderRight: "1px solid #cbd5e1",
                    borderBottom: "2px solid #94a3b8",
                  }}
                >
                  {c.type === "select" ? (
                    <select
                      value={filters[String(c.key)] ?? ""}
                      onChange={(e) => { setFilters((p) => ({ ...p, [String(c.key)]: e.target.value })); setShown(CHUNK); }}
                      style={{ width: "100%", height: 26, padding: "0 4px", fontSize: 11, border: "none", borderRadius: 0, background: "transparent", outline: "none" }}
                    >
                      <option value="">All</option>
                      {c.options?.filter(Boolean).map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input
                      value={filters[String(c.key)] ?? ""}
                      onChange={(e) => { setFilters((p) => ({ ...p, [String(c.key)]: e.target.value })); setShown(CHUNK); }}
                      placeholder="Filter..."
                      style={{ width: "100%", height: 26, padding: "0 6px", fontSize: 11, border: "none", borderRadius: 0, background: "transparent", outline: "none" }}
                    />
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((r, idx) => {
              const p10 = last10Digits(r.phone);
              const dupCount = dupColoursOn ? phoneCounts.get(p10) ?? 0 : 0;
              const inRowSel = norm !== null && idx >= norm.minR && idx <= norm.maxR;
              const inFillRow = norm !== null && fillTargetR !== null && (
                (fillTargetR > norm.maxR && idx > norm.maxR && idx <= fillTargetR) ||
                (fillTargetR < norm.minR && idx < norm.minR && idx >= fillTargetR)
              );
              return (
                <OrderSheetRowView
                  key={r.id}
                  columns={COLUMNS}
                  people={staff.options}
                  knownNames={knownNames}
                  editSeed={editing && editing.r === idx ? editSeed : null}
                  r={r}
                  idx={idx}
                  dirty={dirtyIds.has(r.id)}
                  checked={selectedIds.includes(r.id)}
                  dupCount={dupCount}
                  p10={p10}
                  dupColor={phoneColors.get(p10)}
                  dupInfo={dupInfos.get(p10)}
                  dupSerial={dupSerials.get(r.id)}
                  selMinC={inRowSel && norm ? norm.minC : -1}
                  selMaxC={inRowSel && norm ? norm.maxC : -1}
                  isSelMaxR={norm !== null && idx === norm.maxR}
                  selMinRFlag={norm !== null && idx === norm.minR}
                  selMaxRFlag={norm !== null && idx === norm.maxR}
                  inFillRow={inFillRow}
                  fillMinC={norm ? norm.minC : -1}
                  fillMaxC={norm ? norm.maxC : -1}
                  editingCol={editing && editing.r === idx ? editing.c : null}
                  onToggleCheck={toggleOne}
                  onCellMouseDown={onCellMouseDown}
                  onCellMouseEnter={onCellMouseEnter}
                  onCellDoubleClick={onCellDoubleClick}
                  onStartFill={onStartFill}
                  onOpenDup={setDupPopupPhone10}
                  onUpdateCell={updateCell}
                  onCommitText={commitText}
                  rowFormulas={formulas[r.id]}
                  rowMeta={meta[r.id]}
                  rowCond={condByRow.get(r.id)}
                  onNote={editNote}
                  rowErrors={formulaErrors[r.id]}
                  toA1={toA1}
                  rowNo={(rowPosRef.current.get(r.id) ?? 0) + 1}
                  onStopEdit={onStopEdit}
                />
              );
            })}
          </tbody>
        </table>
      </div>
      {(() => {
        if (!norm) return <div style={{ fontSize: 11, color: "#94a3b8", padding: "3px 6px" }}>Select cells to see Sum / Average / Count</div>;
        let count = 0, nums = 0, sum = 0, min = Infinity, max = -Infinity;
        for (let r = norm.minR; r <= norm.maxR; r++) {
          const row = visibleRows[r];
          if (!row) continue;
          for (let c = norm.minC; c <= norm.maxC; c++) {
            const col = COLUMNS[c];
            if (!col) continue;
            const raw = String(row[col.key] ?? "").trim();
            if (raw === "") continue;
            count++;
            const n = Number(raw.replace(/,/g, ""));
            if (Number.isFinite(n) && /^-?[\d,]*\.?\d+$/.test(raw)) { nums++; sum += n; if (n < min) min = n; if (n > max) max = n; }
          }
        }
        const cells = (norm.maxR - norm.minR + 1) * (norm.maxC - norm.minC + 1);
        return (
          <div style={{ fontSize: 11, color: "#475569", padding: "3px 8px", display: "flex", gap: 14, flexWrap: "wrap", justifyContent: "flex-end", borderTop: "1px solid #e2e8f0", background: "#f8fafc" }}>
            <span>{norm.maxR - norm.minR + 1} rows × {norm.maxC - norm.minC + 1} cols ({cells} cells)</span>
            <span>Count: <b>{count}</b></span>
            {nums > 0 && <>
              <span>Sum: <b>{fmt(sum)}</b></span>
              <span>Average: <b>{fmt(sum / nums)}</b></span>
              <span>Min: <b>{fmt(min)}</b></span>
              <span>Max: <b>{fmt(max)}</b></span>
            </>}
          </div>
        );
      })()}
      </>
      )}

      {pasteModalOpen && (
        <div
          style={{
            position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 1000,
            overflowY: "auto", padding: 20, display: "flex", justifyContent: "center", alignItems: "flex-start",
          }}
          onClick={(e) => { if (e.target === e.currentTarget && !appending) setPasteModalOpen(false); }}
        >
          <div style={{ background: "#fff", borderRadius: 12, maxWidth: 920, width: "100%", padding: 18, boxShadow: "0 20px 50px rgba(0,0,0,.3)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--line)", paddingBottom: 10, marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0, color: "var(--teal-dark)" }}>Paste &amp; Append Rows to Order Sheet</h3>
                <small style={{ color: "var(--muted)" }}>
                  Copy rows directly from Google Sheets or Excel (with or without header row) and paste below. Phones, Districts &amp; SKUs auto-detect!
                </small>
              </div>
              <button type="button" className="btn secondary" onClick={() => setPasteModalOpen(false)} disabled={appending}>Close ✕</button>
            </div>

            {appendError && <div className="err" style={{ marginBottom: 10 }}>{appendError}</div>}

            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 600 }}>
                Default Page Name (if blank):
                <input
                  value={pasteDefaultPage}
                  onChange={(e) => setPasteDefaultPage(e.target.value)}
                  placeholder="e.g. Asteera or Hayabin"
                  style={{ width: 170 }}
                />
              </label>
              <span className="badge info">{parsedPasteRows.length} row(s) detected</span>
            </div>

            <textarea
              rows={7}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={"Paste copied Google Sheets / Excel rows here (Ctrl+V)...\nTip: Include the header row (Page Name, SKU, Size, Total, Name, Phone, Address, ...) so columns auto-map in any order!"}
              style={{ width: "100%", fontFamily: "monospace", fontSize: 12, padding: 10, borderRadius: 8, border: "1.5px dashed var(--primary-bright)", background: "var(--surface-subtle)" }}
              autoFocus
            />

            {parsedPasteRows.length > 0 && (
              <div style={{ marginTop: 10, overflowX: "auto", border: "1px solid var(--line)", borderRadius: 8 }}>
                <table style={{ fontSize: 11.5 }}>
                  <thead>
                    <tr>
                      <th>#</th><th>Page</th><th>Customer</th><th>Phone</th><th>SKU</th><th>Size</th><th>Total</th><th>District</th><th>Status</th><th>Courier</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsedPasteRows.slice(0, 6).map((pr, idx) => (
                      <tr key={idx}>
                        <td>{idx + 1}</td>
                        <td>{pr.pageName || "—"}</td>
                        <td><b>{pr.customerName || "Customer"}</b></td>
                        <td>{pr.phone || "—"}</td>
                        <td>{pr.productSku || "—"}</td>
                        <td>{pr.size || "—"}</td>
                        <td>৳ {fmt(Number(pr.total) || 0)}</td>
                        <td>{pr.district || "—"}</td>
                        <td>{pr.status || "(blank)"}</td>
                        <td>{pr.courier || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {parsedPasteRows.length > 6 && (
                  <div style={{ padding: "5px 10px", fontSize: 11.5, color: "var(--muted)", background: "#fafafa" }}>
                    … and {parsedPasteRows.length - 6} more row(s)
                  </div>
                )}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
              <button type="button" className="btn secondary" onClick={() => setPasteModalOpen(false)} disabled={appending}>Cancel</button>
              <button
                type="button"
                className="btn"
                disabled={parsedPasteRows.length === 0 || appending}
                onClick={() => void handleAppendPastedRows()}
              >
                {appending ? "Appending..." : `Append ${parsedPasteRows.length} Row(s) to Order Sheet`}
              </button>
            </div>
          </div>
        </div>
      )}

      {hist && (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.6)", zIndex: 195, display: "flex", justifyContent: "center", alignItems: "flex-start", padding: 24, overflowY: "auto" }}
          onClick={(e) => { if (e.target === e.currentTarget) setHist(null); }}
        >
          <div style={{ background: "#fff", borderRadius: 12, maxWidth: 900, width: "100%", padding: 18, boxShadow: "0 20px 50px rgba(0,0,0,.3)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
              <h3 style={{ margin: 0, color: "var(--teal)" }}>
                🕘 Edit history{hist.scope === "cell" ? ` — cell ${hist.address} (${hist.label})` : hist.scope === "row" ? ` — whole row (order #${hist.orderId})` : " — latest changes"}
              </h3>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {hist.orderId > 0 && (
                  <>
                    <button type="button" className={`btn ${hist.scope === "cell" ? "" : "secondary"}`} style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => setHist({ ...hist, scope: "cell" })}>This cell</button>
                    <button type="button" className={`btn ${hist.scope === "row" ? "" : "secondary"}`} style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => setHist({ ...hist, scope: "row" })}>This row</button>
                  </>
                )}
                <button type="button" className={`btn ${hist.scope === "all" ? "" : "secondary"}`} style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => setHist({ ...hist, scope: "all" })}>Everything</button>
                <Link href="/history" className="btn secondary" style={{ padding: "4px 10px", fontSize: 12 }}>Full history & search →</Link>
                <button type="button" className="btn secondary" style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => setHist(null)}>Close ✕</button>
              </div>
            </div>
            <input value={histQ} onChange={(e) => setHistQ(e.target.value)} placeholder="Search these changes: person, value, column…" style={{ width: "100%", marginBottom: 10 }} />
            {histBusy ? <p style={{ color: "var(--muted)" }}>Loading…</p> : (() => {
              const q = histQ.trim().toLowerCase();
              const list = q ? histRows.filter((r) => `${r.user} ${r.ref} ${r.label} ${r.oldValue} ${r.newValue} ${r.source}`.toLowerCase().includes(q)) : histRows;
              return list.length === 0 ? <p style={{ color: "var(--muted)" }}>No edits recorded here yet. Changes made from now on are tracked.</p> : (
                <div style={{ maxHeight: "60vh", overflowY: "auto" }}>
                  <table>
                    <thead><tr><th>When</th><th>Who</th>{hist.scope !== "cell" && <th>Order / cell</th>}<th>Before</th><th>After</th><th /></tr></thead>
                    <tbody>
                      {list.map((r) => (
                        <tr key={r.id}>
                          <td style={{ whiteSpace: "nowrap" }}>{new Date(r.at).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true })}</td>
                          <td><b>{r.user || "—"}</b><br /><small style={{ color: "var(--muted)" }}>{r.source}</small></td>
                          {hist.scope !== "cell" && <td><b>{r.ref}</b><br /><span className="badge info">{r.label}</span></td>}
                          <td style={{ color: "#b91c1c", maxWidth: 200, wordBreak: "break-word" }}>{r.field === "_row" ? "" : (r.oldValue || <i style={{ color: "var(--muted)" }}>blank</i>)}</td>
                          <td style={{ color: "#15803d", fontWeight: 600, maxWidth: 200, wordBreak: "break-word" }}>{r.newValue || <i style={{ color: "var(--muted)" }}>blank</i>}</td>
                          <td>{r.field !== "_row" && <HistoryRestoreButton id={r.id} label={`${r.label}: "${r.newValue}" → "${r.oldValue}". Unsaved edits in the sheet will be lost.`} onDone={() => window.location.reload()} />}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {dupListOpen && (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.6)", zIndex: 190, display: "flex", justifyContent: "center", alignItems: "flex-start", padding: 24, overflowY: "auto" }}
          onClick={(e) => { if (e.target === e.currentTarget) setDupListOpen(false); }}
        >
          <div style={{ background: "#fff", borderRadius: 12, maxWidth: 760, width: "100%", padding: 18, boxShadow: "0 20px 50px rgba(0,0,0,.3)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <h3 style={{ margin: 0, color: "var(--teal)" }}>Duplicate numbers ({dupGroups.length}, {attentionCount} need attention)</h3>
              <button type="button" className="btn secondary" onClick={() => setDupListOpen(false)}>Close ✕</button>
            </div>
            <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
              <input autoFocus value={dupSearch} onChange={(e) => setDupSearch(e.target.value)} placeholder="Type a phone number (3+ digits)…" style={{ flex: 1 }} />
              <button type="button" className={`btn ${dupFilter === "all" ? "" : "secondary"}`} onClick={() => setDupFilter("all")}>All statuses</button>
              <button type="button" className={`btn ${dupFilter === "attention" ? "" : "secondary"}`} onClick={() => setDupFilter("attention")}>Need attention</button>
            </div>
            {shownDupGroups.length === 0 ? (
              <p style={{ color: "var(--muted)" }}>{dupSearch ? "No order found for that number." : "No duplicate phone numbers in the sheet."}</p>
            ) : (
              <table>
                <thead><tr><th>Phone</th><th>Customer</th><th>Orders and status</th><th>Total</th><th /></tr></thead>
                <tbody>
                  {shownDupGroups.slice(0, 200).map((g) => {
                    const color = phoneColors.get(g.p10);
                    return (
                      <tr key={g.p10}>
                        <td style={{ background: color?.bg, color: color?.fg, whiteSpace: "nowrap" }}><b>{g.list[0].phone}</b> <span className="badge" style={{ background: color?.fg ?? "#64748b", color: "#fff" }}>{g.list.length}</span></td>
                        <td>{g.list[0].name}</td>
                        <td>{g.list.map((o) => <span key={o.id} className={`badge ${o.status === "Delivered" ? "ok" : o.status === "Returned" || o.status === "Cancelled" ? "bad" : "info"}`} style={{ margin: "0 4px 4px 0", display: "inline-block" }}>{o.ref} · {o.status || "New"}</span>)}</td>
                        <td style={{ whiteSpace: "nowrap" }}>৳ {fmt(g.list.reduce((sum, o) => sum + o.total, 0))}</td>
                        <td><button type="button" className="btn" style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => { setDupListOpen(false); setDupPopupPhone10(g.p10); }}>History</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {dupPopupPhone10 && (
        <CustomerHistoryModal
          phone10={dupPopupPhone10}
          orders={popupOrders}
          color={phoneColors.get(dupPopupPhone10) ?? DUP_COLORS[0]}
          acceptAction={acceptAction}
          deleteAction={deleteAction}
          onClose={() => setDupPopupPhone10(null)}
        />
      )}
    </div>
  );
}
