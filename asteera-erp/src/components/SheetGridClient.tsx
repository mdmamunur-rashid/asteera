"use client";
import { useEffect, useRef, useState } from "react";

export type SheetColumn = {
  key: string;
  label: string;
  type?: "text" | "number" | "date" | "select";
  options?: { value: string; label: string }[];
  width?: number;
};

type SelRange = { r1: number; c1: number; r2: number; c2: number };

export default function SheetGridClient({
  tab,
  columns,
  initialRows,
  saveAction,
}: {
  tab: string;
  columns: SheetColumn[];
  initialRows: Record<string, string | number>[];
  saveAction: (f: FormData) => Promise<void>;
}) {
  const [rows, setRows] = useState(initialRows);
  const [dirtyIds, setDirtyIds] = useState<Set<number>>(() => new Set());
  const [sel, setSel] = useState<SelRange | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  // Other people's changes arrive as new initialRows; rows edited here and not yet saved are kept.
  const dirtyRef = useRef(dirtyIds);
  dirtyRef.current = dirtyIds;
  useEffect(() => {
    setRows((prev) => {
      const mine = new Map(prev.filter((r) => dirtyRef.current.has(Number(r.id))).map((r) => [Number(r.id), r]));
      return initialRows.map((r) => mine.get(Number(r.id)) ?? r);
    });
  }, [initialRows]);

  function updateCell(idx: number, key: string, value: string | number) {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, [key]: value } : r)));
    const id = Number(rows[idx]?.id);
    if (id) setDirtyIds((prev) => new Set(prev).add(id));
  }

  function handleCellKeyDown(e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>, rIdx: number, cIdx: number) {
    if (e.shiftKey && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      const anchorR = sel ? sel.r1 : rIdx;
      const anchorC = sel ? sel.c1 : cIdx;
      const curR = sel ? sel.r2 : rIdx;
      const curC = sel ? sel.c2 : cIdx;
      let nr = curR, nc = curC;
      if (e.key === "ArrowRight") nc = Math.min(columns.length - 1, curC + 1);
      else if (e.key === "ArrowLeft") nc = Math.max(0, curC - 1);
      else if (e.key === "ArrowDown") nr = Math.min(rows.length - 1, curR + 1);
      else if (e.key === "ArrowUp") nr = Math.max(0, curR - 1);
      setSel({ r1: anchorR, c1: anchorC, r2: nr, c2: nc });
      return;
    }

    let nr = rIdx, nc = cIdx;
    if (e.key === "Enter" && !e.shiftKey) nr = rIdx + 1;
    else if (e.key === "ArrowDown" && e.currentTarget.tagName === "INPUT") nr = rIdx + 1;
    else if (e.key === "ArrowUp" && e.currentTarget.tagName === "INPUT") nr = rIdx - 1;
    else return;

    if (nr < 0 || nr >= rows.length || nc < 0 || nc >= columns.length) return;
    e.preventDefault();
    setSel({ r1: nr, c1: nc, r2: nr, c2: nc });
    const target = tableRef.current?.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-cell="${nr}-${nc}"]`);
    if (target) {
      target.focus();
      if ("select" in target && typeof target.select === "function") target.select();
    }
  }

  const changedRows = rows.filter((r) => dirtyIds.has(Number(r.id)));
  const minR = sel ? Math.min(sel.r1, sel.r2) : -1;
  const maxR = sel ? Math.max(sel.r1, sel.r2) : -1;
  const minC = sel ? Math.min(sel.c1, sel.c2) : -1;
  const maxC = sel ? Math.max(sel.c1, sel.c2) : -1;

  return (
    <form action={saveAction} onSubmit={() => setTimeout(() => setDirtyIds(new Set()), 0)}>
      <input type="hidden" name="tab" value={tab} />
      <input type="hidden" name="changes" value={JSON.stringify(changedRows)} />
      <div className="toolbar">
        <button className="btn" disabled={changedRows.length === 0}>
          Save All Changes ({changedRows.length} modified)
        </button>
        <span className="badge info">
          <b>Shift + Arrow keys (↑ ↓ ← →)</b> to select multiple cells · <b>Enter / ↑ ↓</b> moves rows
        </span>
      </div>
      <div className="card" style={{ padding: 0, border: "1px solid #cbd5e1", borderRadius: 4 }}>
        <table ref={tableRef} style={{ fontSize: 12.5, borderCollapse: "separate", borderSpacing: 0 }}>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} style={{ minWidth: c.width ?? 110, borderRight: "1px solid #cbd5e1", borderBottom: "2px solid #94a3b8", padding: "6px 8px" }}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, idx) => {
              const dirty = dirtyIds.has(Number(r.id));
              return (
                <tr key={String(r.id)} style={{ background: dirty ? "#fffbeb" : "#fff" }}>
                  {columns.map((c, cIdx) => {
                    const inSel = sel !== null && idx >= minR && idx <= maxR && cIdx >= minC && cIdx <= maxC;
                    const selBorders = inSel ? {
                      boxShadow: [
                        idx === minR ? "inset 0 2px 0 0 #2563eb" : "",
                        idx === maxR ? "inset 0 -2px 0 0 #2563eb" : "",
                        cIdx === minC ? "inset 2px 0 0 0 #2563eb" : "",
                        cIdx === maxC ? "inset -2px 0 0 0 #2563eb" : "",
                      ].filter(Boolean).join(", ") || undefined,
                    } : {};
                    return (
                      <td
                        key={c.key}
                        onMouseDown={(e) => {
                          if (e.shiftKey && sel) setSel({ ...sel, r2: idx, c2: cIdx });
                          else setSel({ r1: idx, c1: cIdx, r2: idx, c2: cIdx });
                        }}
                        style={{
                          padding: 0,
                          height: 30,
                          borderRight: "1px solid #d1d5db",
                          borderBottom: "1px solid #d1d5db",
                          background: inSel ? "#dbeafe" : undefined,
                          ...selBorders,
                        }}
                      >
                        {c.type === "select" ? (
                          <select
                            data-cell={`${idx}-${cIdx}`}
                            value={String(r[c.key] ?? "")}
                            onChange={(e) => updateCell(idx, c.key, e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, cIdx)}
                            style={{ width: "100%", height: "100%", padding: "0 6px", fontSize: 12.5, border: "none", borderRadius: 0, background: "transparent", outline: "none" }}
                          >
                            {c.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                        ) : (
                          <input
                            data-cell={`${idx}-${cIdx}`}
                            type={c.type ?? "text"}
                            step={c.type === "number" ? "any" : undefined}
                            value={String(r[c.key] ?? "")}
                            onChange={(e) => updateCell(idx, c.key, c.type === "number" ? Number(e.target.value) : e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, cIdx)}
                            style={{ width: "100%", height: "100%", padding: "0 6px", fontSize: 12.5, border: "none", borderRadius: 0, background: "transparent", outline: "none" }}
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
        {rows.length === 0 && <p style={{ padding: 16 }}>No rows found.</p>}
      </div>
    </form>
  );
}
