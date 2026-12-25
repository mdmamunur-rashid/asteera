"use client";

import { useState } from "react";
import { COND_OPS, type CondOp, type CondRule } from "@/lib/cond-format";

/** Add / remove conditional formatting rules for the selected range. */
export default function CondFormatPanel({
  rules,
  selection,
  labelOf,
  onChange,
  onClose,
}: {
  rules: CondRule[];
  selection: { cols: string[]; orderIds: number[] } | null;
  labelOf: (key: string) => string;
  onChange: (rules: CondRule[]) => void;
  onClose: () => void;
}) {
  const [op, setOp] = useState<CondOp>("gt");
  const [v1, setV1] = useState("");
  const [v2, setV2] = useState("");
  const [bg, setBg] = useState("#fde68a");
  const [color, setColor] = useState("#000000");
  const [bold, setBold] = useState(false);
  const [wholeColumn, setWholeColumn] = useState(true);
  const inputs = COND_OPS.find((o) => o.op === op)?.inputs ?? 1;
  const ready = selection !== null && (inputs < 1 || v1.trim() !== "") && (inputs < 2 || v2.trim() !== "");
  const opLabel = (o: CondOp) => COND_OPS.find((x) => x.op === o)?.label ?? o;

  return (
    <div
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") onClose(); }}
      onPaste={(e) => e.stopPropagation()}
      style={{ position: "fixed", top: 70, right: 24, zIndex: 900, width: 320, maxHeight: "75vh", overflowY: "auto", background: "#fff", border: "1px solid #cbd5e1", borderRadius: 8, boxShadow: "0 8px 24px rgba(0,0,0,.18)", padding: 12, fontSize: 12, display: "flex", flexDirection: "column", gap: 8 }}
    >
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <b>Conditional formatting</b>
        <button type="button" onClick={onClose} style={{ border: "none", background: "transparent", cursor: "pointer", fontSize: 14 }}>✕</button>
      </div>
      {selection ? (
        <>
          <div>Range: <b>{selection.cols.map(labelOf).join(", ")}</b></div>
          <label><input type="radio" checked={wholeColumn} onChange={() => setWholeColumn(true)} /> Whole column (new orders too)</label>
          <label><input type="radio" checked={!wholeColumn} onChange={() => setWholeColumn(false)} /> Only the {selection.orderIds.length} selected row(s)</label>
          <select value={op} onChange={(e) => setOp(e.target.value as CondOp)}>
            {COND_OPS.map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}
          </select>
          {inputs >= 1 && <input value={v1} onChange={(e) => setV1(e.target.value)} placeholder="Value" />}
          {inputs >= 2 && <input value={v2} onChange={(e) => setV2(e.target.value)} placeholder="And" />}
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <label>Fill <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} style={{ width: 28, height: 22, verticalAlign: "middle" }} /></label>
            <label>Text <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 28, height: 22, verticalAlign: "middle" }} /></label>
            <label><input type="checkbox" checked={bold} onChange={(e) => setBold(e.target.checked)} /> Bold</label>
          </div>
          <button
            type="button"
            className="btn"
            disabled={!ready}
            onClick={() => onChange([...rules, {
              id: Date.now().toString(36),
              cols: selection.cols,
              orderIds: wholeColumn ? null : selection.orderIds,
              op, v1, v2, bg, c: color === "#000000" ? "" : color,
              ...(bold ? { b: 1 as const } : {}),
            }])}
          >Add rule</button>
        </>
      ) : (
        <div style={{ color: "#64748b" }}>Select cells in the sheet to add a rule for them.</div>
      )}
      {rules.length > 0 && <b style={{ borderTop: "1px solid #e2e8f0", paddingTop: 8 }}>Rules (later ones win)</b>}
      {rules.map((r) => (
        <div key={r.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span style={{ background: r.bg || "#fff", color: r.c || "#000", fontWeight: r.b ? 700 : 400, border: "1px solid #cbd5e1", borderRadius: 4, padding: "1px 6px" }}>Aa</span>
          <span style={{ flex: 1 }}>
            {r.cols.map(labelOf).join(", ")}{r.orderIds ? ` (${r.orderIds.length} rows)` : ""}: {opLabel(r.op)} {r.v1}{r.op === "between" ? ` – ${r.v2}` : ""}
          </span>
          <button type="button" title="Remove rule" onClick={() => onChange(rules.filter((x) => x.id !== r.id))} style={{ border: "none", background: "transparent", cursor: "pointer", color: "#b91c1c" }}>✕</button>
        </div>
      ))}
    </div>
  );
}
