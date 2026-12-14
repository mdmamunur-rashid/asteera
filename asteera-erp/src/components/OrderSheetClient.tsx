"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { DupOrder } from "@/components/DuplicatesModalClient";
import { detectDistrict } from "@/lib/bd-districts";
import { ORDER_STATUSES } from "@/lib/util";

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
  courierPaid: number;
  dupAccepted: number;
};

type ColDef = {
  key: keyof OrderSheetRow;
  label: string;
  type?: "text" | "number" | "date" | "select";
  options?: string[];
  width: number;
  stickyLeft?: number;
};

const COLUMNS: ColDef[] = [
  { key: "queryNo", label: "Query No", width: 82, stickyLeft: 36 },
  { key: "websiteOrderNo", label: "Website Order No", width: 120, stickyLeft: 118 },
  { key: "initiateBy", label: "Initiate By", width: 100 },
  { key: "pageName", label: "Page Name", width: 100 },
  { key: "date", label: "Order Date", type: "date", width: 125 },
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
  { key: "status", label: "Order Status", type: "select", options: ORDER_STATUSES, width: 120 },
  { key: "courier", label: "Delivery Method", type: "select", options: ["", "Pathao", "Steadfast", "RedX", "Other"], width: 115 },
  { key: "invoiceNo", label: "Order Invoice No.", width: 130 },
  { key: "trackingNo", label: "Courier Tracking No", width: 135 },
  { key: "billDate", label: "Bill Date", type: "date", width: 125 },
  { key: "courierPaid", label: "Courier Paid", type: "number", width: 95 },
];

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

export default function OrderSheetClient({
  initialRows,
  skuCatalog,
  dupOrdersByPhone10,
  saveAction,
  bulkAction,
  acceptAction,
  deleteAction,
}: {
  initialRows: OrderSheetRow[];
  skuCatalog: SkuCatalogEntry[];
  dupOrdersByPhone10: Record<string, DupOrder[]>;
  saveAction: (f: FormData) => Promise<void>;
  bulkAction: (f: FormData) => Promise<void>;
  acceptAction: (f: FormData) => Promise<void>;
  deleteAction: (f: FormData) => Promise<void>;
}) {
  const [rows, setRows] = useState<OrderSheetRow[]>(initialRows);
  const [undoStack, setUndoStack] = useState<{ rows: OrderSheetRow[]; dirty: number[] }[]>([]);
  const [dirtyIds, setDirtyIds] = useState<Set<number>>(() => new Set());
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [dupPopupPhone10, setDupPopupPhone10] = useState<string | null>(null);
  const [sel, setSel] = useState<SelRange | null>(null);
  const [isSelecting, setIsSelecting] = useState(false);
  const [fillTargetR, setFillTargetR] = useState<number | null>(null);
  const [copyToast, setCopyToast] = useState("");
  const tableRef = useRef<HTMLTableElement>(null);

  const skuMap = useMemo(() => {
    const m = new Map<string, SkuCatalogEntry>();
    for (const item of skuCatalog) m.set(item.sku.trim().toLowerCase(), item);
    return m;
  }, [skuCatalog]);

  const phoneCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const p10 = last10Digits(r.phone);
      if (p10.length < 10 || r.status === "Cancelled") continue;
      counts.set(p10, (counts.get(p10) ?? 0) + 1);
    }
    return counts;
  }, [rows]);

  const filteredRows = useMemo(() => {
    const activeFilters = Object.entries(filters).filter(([, v]) => v.trim() !== "");
    if (activeFilters.length === 0) return rows;
    return rows.filter((r) =>
      activeFilters.every(([k, v]) => {
        const cellVal = String(r[k as keyof OrderSheetRow] ?? "").toLowerCase();
        return cellVal.includes(v.trim().toLowerCase());
      })
    );
  }, [rows, filters]);

  function applyRowFormula(r: OrderSheetRow, key: keyof OrderSheetRow, rawValue: string | number): OrderSheetRow {
    const val = key === "phone" ? normalizePhonePaste(String(rawValue)) : rawValue;
    const next: OrderSheetRow = { ...r, [key]: val };

    // Address / District -> auto-detect all 64 BD Districts & set Delivery Charge (70 Dhaka, 130 outside)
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

    // SKU / QTY -> auto-fill Product Name List, Size, Subtotal, Discount, COD
    if (key === "productSku" || key === "productQty") {
      const skus = String(next.productSku).split(/[,/]+/).map((s) => s.trim()).filter(Boolean);
      const qtys = String(next.productQty || "1").split(/[,/]+/).map((q) => Math.max(0, Number(q.trim()) || 1));
      const names: string[] = [];
      const sizes: string[] = [];
      let subtotal = 0;
      skus.forEach((s, idx) => {
        const item = skuMap.get(s.toLowerCase());
        const q = qtys[idx] ?? qtys[0] ?? 1;
        if (item) {
          names.push(item.name);
          if (item.size) sizes.push(item.size);
          subtotal += item.salePrice * q;
        } else {
          names.push(`Unknown SKU: ${s}`);
        }
      });
      if (skus.length > 0) {
        next.productNameList = names.join(" / ");
        if (!next.size && sizes.length > 0) next.size = sizes.join(" / ");
        if (subtotal > 0) {
          const deliv = Number(next.deliveryCharge) || 0;
          if (key === "productSku" || key === "productQty" || Number(next.total) === 0) {
            next.total = subtotal + deliv;
          }
          next.discount = Math.max(0, subtotal + deliv - (Number(next.total) || 0));
        }
      } else {
        next.productNameList = "";
      }
    }

    if (key === "total" || key === "deliveryCharge" || key === "paid" || key === "discount" || key === "address" || key === "district" || key === "productSku" || key === "productQty") {
      if (key === "discount") {
        const skus = String(next.productSku).split(/[,/]+/).map((s) => s.trim()).filter(Boolean);
        const qtys = String(next.productQty || "1").split(/[,/]+/).map((q) => Math.max(0, Number(q.trim()) || 1));
        let subtotal = 0;
        skus.forEach((s, idx) => {
          const item = skuMap.get(s.toLowerCase());
          if (item) subtotal += item.salePrice * (qtys[idx] ?? qtys[0] ?? 1);
        });
        if (subtotal > 0) {
          next.total = Math.max(0, subtotal + (Number(next.deliveryCharge) || 0) - (Number(next.discount) || 0));
        }
      }
      next.cod = Math.max(0, (Number(next.total) || 0) - (Number(next.paid) || 0));
    }

    if (key === "status" && val === "Billed" && !next.billDate) {
      next.billDate = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
    }

    return next;
  }

  function pushUndo() {
    setUndoStack((prev) => [...prev.slice(-20), { rows, dirty: Array.from(dirtyIds) }]);
  }

  function undo() {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRows(last.rows);
      setDirtyIds(new Set(last.dirty));
      return prev.slice(0, -1);
    });
  }

  function updateCell(id: number, key: keyof OrderSheetRow, rawValue: string | number) {
    setRows((prev) => prev.map((r) => (r.id === id ? applyRowFormula(r, key, rawValue) : r)));
    setDirtyIds((prev) => new Set(prev).add(id));
  }

  function coerceColValue(col: ColDef, raw: string): string | number {
    if (col.type === "number") {
      const n = Number(String(raw).replace(/,/g, ""));
      return Number.isFinite(n) ? n : 0;
    }
    if (col.type === "select" && col.options) {
      const match = col.options.find((o) => o.toLowerCase() === raw.trim().toLowerCase());
      return match ?? col.options[0] ?? "";
    }
    return raw;
  }

  function applyBatchUpdates(updates: { id: number; key: keyof OrderSheetRow; value: string | number }[]) {
    if (updates.length === 0) return;
    pushUndo();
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
        for (const u of list) cur = applyRowFormula(cur, u.key, u.value);
        return cur;
      })
    );
    setDirtyIds((prev) => {
      const next = new Set(prev);
      for (const id of byId.keys()) next.add(id);
      return next;
    });
  }

  // Handle global mouseup for drag-select and Excel fill-handle drag
  useEffect(() => {
    function onMouseUp() {
      if (fillTargetR !== null && sel) {
        const { minR, maxR, minC, maxC } = normSel(sel);
        const updates: { id: number; key: keyof OrderSheetRow; value: string | number }[] = [];
        const srcHeight = maxR - minR + 1;
        if (fillTargetR > maxR) {
          for (let r = maxR + 1; r <= fillTargetR && r < filteredRows.length; r++) {
            const srcR = minR + ((r - minR) % srcHeight);
            const targetRow = filteredRows[r];
            const srcRow = filteredRows[srcR];
            for (let c = minC; c <= maxC && c < COLUMNS.length; c++) {
              const col = COLUMNS[c];
              if (col.key === "cod") continue;
              updates.push({ id: targetRow.id, key: col.key, value: srcRow[col.key] });
            }
          }
          setSel({ r1: minR, c1: minC, r2: fillTargetR, c2: maxC });
        } else if (fillTargetR < minR) {
          for (let r = fillTargetR; r < minR && r >= 0; r++) {
            const srcR = minR + (((r - minR) % srcHeight + srcHeight) % srcHeight);
            const targetRow = filteredRows[r];
            const srcRow = filteredRows[srcR];
            for (let c = minC; c <= maxC && c < COLUMNS.length; c++) {
              const col = COLUMNS[c];
              if (col.key === "cod") continue;
              updates.push({ id: targetRow.id, key: col.key, value: srcRow[col.key] });
            }
          }
          setSel({ r1: fillTargetR, c1: minC, r2: maxR, c2: maxC });
        }
        applyBatchUpdates(updates);
      }
      setIsSelecting(false);
      setFillTargetR(null);
    }
    window.addEventListener("mouseup", onMouseUp);
    return () => window.removeEventListener("mouseup", onMouseUp);
  });

  async function copySelectionToClipboard() {
    if (!sel) return;
    const { minR, maxR, minC, maxC } = normSel(sel);
    const lines: string[] = [];
    for (let r = minR; r <= maxR && r < filteredRows.length; r++) {
      const cells: string[] = [];
      for (let c = minC; c <= maxC && c < COLUMNS.length; c++) {
        cells.push(String(filteredRows[r][COLUMNS[c].key] ?? ""));
      }
      lines.push(cells.join("\t"));
    }
    const text = lines.join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopyToast(`Copied ${maxR - minR + 1}×${maxC - minC + 1} cell(s)`);
      setTimeout(() => setCopyToast(""), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  }

  function applyPastedText(text: string) {
    if (!sel || !text) return;
    const { minR, maxR, minC, maxC } = normSel(sel);
    const parsedRows = text
      .replace(/\r\n/g, "\n")
      .replace(/\n$/, "")
      .split("\n")
      .map((line) => line.split("\t"));

    const updates: { id: number; key: keyof OrderSheetRow; value: string | number }[] = [];
    const isSingleVal = parsedRows.length === 1 && parsedRows[0].length === 1;

    if (isSingleVal && (maxR > minR || maxC > minC)) {
      const rawVal = parsedRows[0][0];
      for (let r = minR; r <= maxR && r < filteredRows.length; r++) {
        for (let c = minC; c <= maxC && c < COLUMNS.length; c++) {
          const col = COLUMNS[c];
          if (col.key === "cod") continue;
          updates.push({ id: filteredRows[r].id, key: col.key, value: coerceColValue(col, rawVal) });
        }
      }
    } else {
      for (let rOff = 0; rOff < parsedRows.length && minR + rOff < filteredRows.length; rOff++) {
        const targetRow = filteredRows[minR + rOff];
        for (let cOff = 0; cOff < parsedRows[rOff].length && minC + cOff < COLUMNS.length; cOff++) {
          const col = COLUMNS[minC + cOff];
          if (col.key === "cod") continue;
          updates.push({ id: targetRow.id, key: col.key, value: coerceColValue(col, parsedRows[rOff][cOff]) });
        }
      }
      const endR = Math.min(filteredRows.length - 1, minR + parsedRows.length - 1);
      const maxCols = Math.max(...parsedRows.map((p) => p.length));
      const endC = Math.min(COLUMNS.length - 1, minC + maxCols - 1);
      setSel({ r1: minR, c1: minC, r2: endR, c2: endC });
    }
    applyBatchUpdates(updates);
  }

  function handleGridKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && sel) {
      const active = document.activeElement as HTMLInputElement | null;
      const hasInputTextSel = active && active.tagName === "INPUT" && active.selectionStart !== active.selectionEnd;
      const { minR, maxR, minC, maxC } = normSel(sel);
      if (!hasInputTextSel || maxR > minR || maxC > minC) {
        e.preventDefault();
        void copySelectionToClipboard();
        return;
      }
    }
    if (sel && e.shiftKey && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      let nr = sel.r2, nc = sel.c2;
      if (e.key === "ArrowRight") nc = Math.min(COLUMNS.length - 1, sel.c2 + 1);
      else if (e.key === "ArrowLeft") nc = Math.max(0, sel.c2 - 1);
      else if (e.key === "ArrowDown") nr = Math.min(filteredRows.length - 1, sel.c2 >= 0 ? sel.r2 + 1 : 0);
      else if (e.key === "ArrowUp") nr = Math.max(0, sel.r2 - 1);
      setSel({ r1: sel.r1, c1: sel.c1, r2: nr, c2: nc });
      return;
    }
  }

  function handleCellKeyDown(e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>, rIdx: number, cIdx: number) {
    if (e.shiftKey && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      const anchorR = sel ? sel.r1 : rIdx;
      const anchorC = sel ? sel.c1 : cIdx;
      const curR = sel ? sel.r2 : rIdx;
      const curC = sel ? sel.c2 : cIdx;
      let nr = curR, nc = curC;
      if (e.key === "ArrowRight") nc = Math.min(COLUMNS.length - 1, curC + 1);
      else if (e.key === "ArrowLeft") nc = Math.max(0, curC - 1);
      else if (e.key === "ArrowDown") nr = Math.min(filteredRows.length - 1, curR + 1);
      else if (e.key === "ArrowUp") nr = Math.max(0, curR - 1);
      setSel({ r1: anchorR, c1: anchorC, r2: nr, c2: nc });
      return;
    }

    let nr = rIdx, nc = cIdx;
    if (e.key === "Enter" && !e.shiftKey) nr = rIdx + 1;
    else if (e.key === "Tab") nc = e.shiftKey ? cIdx - 1 : cIdx + 1;
    else if (e.key === "ArrowDown" && e.currentTarget.tagName === "INPUT") nr = rIdx + 1;
    else if (e.key === "ArrowUp" && e.currentTarget.tagName === "INPUT") nr = rIdx - 1;
    else return;

    if (nr < 0 || nr >= filteredRows.length || nc < 0 || nc >= COLUMNS.length) return;
    e.preventDefault();
    setSel({ r1: nr, c1: nc, r2: nr, c2: nc });
    const target = tableRef.current?.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-cell="${nr}-${nc}"]`);
    if (target) {
      target.focus();
      if ("select" in target && typeof target.select === "function") target.select();
    }
  }

  const allFilteredChecked = filteredRows.length > 0 && filteredRows.every((r) => selectedIds.includes(r.id));

  function toggleAll() {
    if (allFilteredChecked) {
      const vis = new Set(filteredRows.map((r) => r.id));
      setSelectedIds((prev) => prev.filter((id) => !vis.has(id)));
    } else {
      const next = new Set(selectedIds);
      for (const r of filteredRows) next.add(r.id);
      setSelectedIds(Array.from(next));
    }
  }

  function toggleOne(id: number) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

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

  const changedRows = rows.filter((r) => dirtyIds.has(r.id));
  const hasFilters = Object.values(filters).some((v) => v.trim() !== "");
  const fmt = (n: number) => new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(n);
  const popupOrders = dupPopupPhone10 ? (dupOrdersByPhone10[dupPopupPhone10] ?? []) : [];
  const norm = sel ? normSel(sel) : null;

  return (
    <div
      tabIndex={0}
      onKeyDown={handleGridKeyDown}
      onPaste={(e) => {
        const text = e.clipboardData?.getData("text/plain") ?? "";
        if (!sel || !text) return;
        const multiCell = text.includes("\t") || text.includes("\n");
        const active = document.activeElement;
        const inSelect = active && active.tagName === "SELECT";
        const { minR, maxR, minC, maxC } = normSel(sel);
        const multiSelected = maxR > minR || maxC > minC;
        if (multiCell || inSelect || multiSelected) {
          e.preventDefault();
          applyPastedText(text);
        }
      }}
      style={{ outline: "none" }}
    >
      <div className="toolbar" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <form action={saveAction} style={{ display: "inline-flex", alignItems: "center", gap: 8, margin: 0 }}>
            <input type="hidden" name="tab" value="orders" />
            <input type="hidden" name="changes" value={JSON.stringify(changedRows)} />
            <button className="btn" disabled={changedRows.length === 0}>
              Save All Changes ({changedRows.length} modified)
            </button>
          </form>

          <form action={bulkAction} style={{ display: "inline-flex", alignItems: "center", gap: 6, margin: 0 }}>
            <input type="hidden" name="returnTo" value="/sheet-edit?tab=orders" />
            {selectedIds.map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
            <select name="bulkAction" defaultValue="">
              <option value="">Bulk Actions ({selectedIds.length} selected)...</option>
              <option value="print">Bulk Print Selected</option>
              <option value="steadfast">Steadfast Bulk Order</option>
              <option value="pathao">Pathao Bulk Order</option>
              {ORDER_STATUSES.map((s) => <option key={s} value={s}>Set Status: {s}</option>)}
            </select>
            <button className="btn secondary" disabled={selectedIds.length === 0}>Apply</button>
          </form>

          <button type="button" className="btn secondary" onClick={exportCsv}>Export All</button>
          {undoStack.length > 0 && (
            <button type="button" className="btn secondary" onClick={undo}>Undo (Ctrl+Z)</button>
          )}
          {hasFilters && (
            <button type="button" className="btn danger" onClick={() => setFilters({})}>
              Clear Filters ({filteredRows.length}/{rows.length})
            </button>
          )}
          {copyToast && <span className="badge ok">{copyToast}</span>}
        </div>

        <span className="badge info">
          <b>Shift + Arrows</b> or drag to select multiple cells · <b>Ctrl+C / Ctrl+V</b> · Drag <b>■</b> handle to fill down
        </span>
      </div>

      <div
        className="card"
        style={{ padding: 0, maxHeight: "74vh", overflow: "auto", position: "relative", border: "1px solid #cbd5e1", borderRadius: 4, userSelect: isSelecting || fillTargetR !== null ? "none" : undefined }}
      >
        <table ref={tableRef} style={{ fontSize: 12, borderCollapse: "separate", borderSpacing: 0 }}>
          <thead>
            <tr>
              <th style={{ position: "sticky", top: 0, left: 0, zIndex: 5, background: "#f1f5f9", minWidth: 36, textAlign: "center", borderRight: "1px solid #cbd5e1", borderBottom: "1px solid #cbd5e1", padding: "6px 4px" }}>
                <input type="checkbox" checked={allFilteredChecked} onChange={toggleAll} />
              </th>
              {COLUMNS.map((c) => (
                <th
                  key={String(c.key)}
                  style={{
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
                  {c.label}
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
                      onChange={(e) => setFilters((p) => ({ ...p, [String(c.key)]: e.target.value }))}
                      style={{ width: "100%", height: 26, padding: "0 4px", fontSize: 11, border: "none", borderRadius: 0, background: "transparent", outline: "none" }}
                    >
                      <option value="">All</option>
                      {c.options?.filter(Boolean).map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input
                      value={filters[String(c.key)] ?? ""}
                      onChange={(e) => setFilters((p) => ({ ...p, [String(c.key)]: e.target.value }))}
                      placeholder="Filter..."
                      style={{ width: "100%", height: 26, padding: "0 6px", fontSize: 11, border: "none", borderRadius: 0, background: "transparent", outline: "none" }}
                    />
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((r, idx) => {
              const dirty = dirtyIds.has(r.id);
              const p10 = last10Digits(r.phone);
              const dupCount = p10.length === 10 ? Math.max(phoneCounts.get(p10) ?? 0, (dupOrdersByPhone10[p10]?.length ?? 0)) : 0;
              const isDup = dupCount > 1 && r.status !== "Cancelled";
              const rowBg = dirty ? "#fffbeb" : "#fff";
              return (
                <tr key={r.id} style={{ background: rowBg }}>
                  <td style={{ position: "sticky", left: 0, zIndex: 2, background: rowBg, textAlign: "center", padding: 0, height: 30, borderRight: "1px solid #d1d5db", borderBottom: "1px solid #d1d5db" }}>
                    <input type="checkbox" checked={selectedIds.includes(r.id)} onChange={() => toggleOne(r.id)} />
                  </td>
                  {COLUMNS.map((c, cIdx) => {
                    const stickyStyle = c.stickyLeft !== undefined
                      ? { position: "sticky" as const, left: c.stickyLeft, zIndex: 2, background: rowBg }
                      : {};
                    const isPhoneCol = c.key === "phone";
                    const inSel = norm ? (idx >= norm.minR && idx <= norm.maxR && cIdx >= norm.minC && cIdx <= norm.maxC) : false;
                    const inFillPreview = norm && fillTargetR !== null
                      ? (cIdx >= norm.minC && cIdx <= norm.maxC && ((fillTargetR > norm.maxR && idx > norm.maxR && idx <= fillTargetR) || (fillTargetR < norm.minR && idx < norm.minR && idx >= fillTargetR)))
                      : false;
                    const showHandle = norm && idx === norm.maxR && cIdx === norm.maxC;

                    const selBorders = inSel && norm ? {
                      boxShadow: [
                        idx === norm.minR ? "inset 0 2px 0 0 #2563eb" : "",
                        idx === norm.maxR ? "inset 0 -2px 0 0 #2563eb" : "",
                        cIdx === norm.minC ? "inset 2px 0 0 0 #2563eb" : "",
                        cIdx === norm.maxC ? "inset -2px 0 0 0 #2563eb" : "",
                      ].filter(Boolean).join(", ") || undefined,
                    } : {};

                    return (
                      <td
                        key={String(c.key)}
                        onMouseDown={(e) => {
                          if ((e.target as HTMLElement).dataset.fillHandle) return;
                          if (e.shiftKey && sel) {
                            setSel({ r1: sel.r1, c1: sel.c1, r2: idx, c2: cIdx });
                          } else {
                            setSel({ r1: idx, c1: cIdx, r2: idx, c2: cIdx });
                            setIsSelecting(true);
                          }
                        }}
                        onMouseEnter={() => {
                          if (fillTargetR !== null) setFillTargetR(idx);
                          else if (isSelecting && sel) setSel({ ...sel, r2: idx, c2: cIdx });
                        }}
                        style={{
                          padding: 0,
                          height: 30,
                          position: "relative",
                          borderRight: "1px solid #d1d5db",
                          borderBottom: "1px solid #d1d5db",
                          ...stickyStyle,
                          ...(isPhoneCol && isDup ? { background: "#fee2e2" } : {}),
                          ...(inSel ? { background: "#dbeafe" } : {}),
                          ...(inFillPreview ? { background: "#eff6ff", outline: "1px dashed #2563eb" } : {}),
                          ...selBorders,
                        }}
                      >
                        {c.type === "select" ? (
                          <select
                            data-cell={`${idx}-${cIdx}`}
                            value={String(r[c.key] ?? "")}
                            onChange={(e) => updateCell(r.id, c.key, e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, cIdx)}
                            style={{ width: "100%", height: "100%", padding: "0 5px", fontSize: 12, border: "none", borderRadius: 0, background: "transparent", outline: "none" }}
                          >
                            {c.options?.map((o) => <option key={o} value={o}>{o || "—"}</option>)}
                          </select>
                        ) : isPhoneCol ? (
                          <div style={{ display: "flex", alignItems: "center", height: "100%", paddingRight: isDup ? 4 : 0 }}>
                            <input
                              data-cell={`${idx}-${cIdx}`}
                              value={String(r.phone ?? "")}
                              onChange={(e) => updateCell(r.id, "phone", e.target.value)}
                              onKeyDown={(e) => handleCellKeyDown(e, idx, cIdx)}
                              style={{
                                width: "100%",
                                height: "100%",
                                padding: "0 6px",
                                fontSize: 12,
                                border: "none",
                                borderRadius: 0,
                                background: "transparent",
                                outline: "none",
                                color: isDup ? "#b91c1c" : undefined,
                                fontWeight: isDup ? 700 : undefined,
                              }}
                            />
                            {isDup && (
                              <button
                                type="button"
                                className="badge bad"
                                style={{ border: "none", cursor: "pointer", flexShrink: 0, fontSize: 10.5 }}
                                title="Click to compare duplicate orders with delivery status"
                                onClick={() => setDupPopupPhone10(p10)}
                              >
                                {dupCount}
                              </button>
                            )}
                          </div>
                        ) : (
                          <input
                            data-cell={`${idx}-${cIdx}`}
                            type={c.type ?? "text"}
                            step={c.type === "number" ? "any" : undefined}
                            readOnly={c.key === "cod"}
                            value={String(r[c.key] ?? "")}
                            onChange={(e) => updateCell(r.id, c.key, c.type === "number" ? Number(e.target.value) : e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, cIdx)}
                            style={{
                              width: "100%",
                              height: "100%",
                              padding: "0 6px",
                              fontSize: 12,
                              border: "none",
                              borderRadius: 0,
                              background: c.key === "cod" && !inSel ? "#f8fafc" : "transparent",
                              outline: "none",
                              fontWeight: c.key === "cod" ? 700 : undefined,
                            }}
                          />
                        )}

                        {showHandle && (
                          <div
                            data-fill-handle="1"
                            title="Drag down/up to fill cells"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              setFillTargetR(idx);
                            }}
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
            })}
          </tbody>
        </table>
      </div>

      {dupPopupPhone10 && (
        <div
          style={{
            position: "fixed", inset: 0, background: "rgba(15, 23, 42, 0.65)", zIndex: 220,
            overflowY: "auto", padding: 24, display: "flex", justifyContent: "center", alignItems: "flex-start",
          }}
          onClick={(e) => { if (e.target === e.currentTarget) setDupPopupPhone10(null); }}
        >
          <div style={{ background: "#fff", borderRadius: 12, maxWidth: 1050, width: "100%", padding: 20, boxShadow: "0 20px 50px rgba(0,0,0,.3)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--line)", paddingBottom: 12, marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0, color: "var(--teal)" }}>Duplicate Orders Comparison — Phone ({dupPopupPhone10})</h3>
                <small style={{ color: "var(--muted)" }}>
                  {popupOrders.length} matching order(s) with delivery status. Review side-by-side to Edit, Delete, or Accept Duplication.
                </small>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {popupOrders.length > 1 && (
                  <form action={acceptAction} style={{ margin: 0 }}>
                    <input type="hidden" name="returnTo" value="/sheet-edit?tab=orders" />
                    {popupOrders.map((o) => <input key={o.id} type="hidden" name="ids" value={o.id} />)}
                    <button className="btn secondary">Accept Duplication</button>
                  </form>
                )}
                <button type="button" className="btn secondary" onClick={() => setDupPopupPhone10(null)}>Close ✕</button>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 12 }}>
              {popupOrders.map((o) => (
                <div key={o.id} style={{ border: "1px solid var(--line)", borderRadius: 8, padding: 12, background: "#fafafa", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10 }}>
                  <div style={{ fontSize: 13 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                      <Link href={`/sales/${o.id}`}><b>#{o.invoiceNo}</b></Link>
                      <span>
                        <span className={`badge ${o.status === "Delivered" ? "ok" : o.status === "Returned" || o.status === "Cancelled" ? "bad" : "info"}`}>
                          {o.status}
                        </span>{" "}
                        {o.dupAccepted === 1 && <span className="badge ok">Accepted</span>}
                      </span>
                    </div>
                    <div><b>Date:</b> {o.date} {o.pageName ? `· ${o.pageName}` : ""}</div>
                    <div><b>Customer:</b> {o.customerName}</div>
                    <div><b>Phone:</b> {o.phone}</div>
                    <div><b>Address:</b> {o.address || "—"}</div>
                    <div><b>Courier:</b> {o.courier ? `${o.courier} (${o.trackingNo || "—"})` : "—"}</div>
                    <div><b>Total:</b> ৳ {fmt(o.total)} · <b>Paid:</b> ৳ {fmt(o.paid)} · <b>COD:</b> ৳ {fmt(Math.max(0, o.total - o.paid))}</div>
                    {o.items.length > 0 && (
                      <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                        {o.items.map((it, i) => <li key={i}>{it.sku} — {it.name} {it.size} × {fmt(it.qty)} (৳ {fmt(it.price)})</li>)}
                      </ul>
                    )}
                    {o.note && <div style={{ marginTop: 4 }}><b>Note:</b> {o.note}</div>}
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <Link href={`/sales/${o.id}`} className="btn secondary" style={{ padding: "5px 12px", fontSize: 12 }}>Edit</Link>
                    <form action={deleteAction} style={{ margin: 0 }}>
                      <input type="hidden" name="id" value={o.id} />
                      <input type="hidden" name="returnTo" value="/sheet-edit?tab=orders" />
                      <button className="btn danger" style={{ padding: "5px 12px", fontSize: 12 }}>Delete</button>
                    </form>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
