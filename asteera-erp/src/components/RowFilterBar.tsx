"use client";
import React, { useMemo, useState } from "react";
import { FILTER_FIELDS, OPS, kindOf, needsValue, type FilterOp, type RowFilter } from "@/lib/row-filters";

/** "Add filter": a field, a condition and a value; the values offered are the ones present in the orders. */
export default function RowFilterBar({ rows, filters, onChange }: { rows: object[]; filters: RowFilter[]; onChange: (f: RowFilter[]) => void }) {
  const [key, setKey] = useState("");
  const [op, setOp] = useState<FilterOp>("is");
  const [value, setValue] = useState("");
  const kind = kindOf(key);
  const listed = op === "is" || op === "not";

  const values = useMemo(() => {
    if (!key || !listed) return [];
    const seen = new Map<string, string>();
    for (const r of rows) {
      const v = String((r as Record<string, unknown>)[key] ?? "").trim();
      if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [rows, key, listed]);

  const pickField = (k: string) => { setKey(k); setOp(k ? OPS[kindOf(k)][0][0] : "is"); setValue(""); };
  const add = (v: string) => {
    if (!key || (needsValue(op) && v.trim() === "")) return;
    const next = { key, op, value: needsValue(op) ? v.trim() : "" };
    if (!filters.some((f) => f.key === next.key && f.op === next.op && f.value === next.value)) onChange([...filters, next]);
    setValue("");
  };
  const label = (f: RowFilter) =>
    `${FILTER_FIELDS.find((x) => x.key === f.key)?.label ?? f.key} ${OPS[kindOf(f.key)].find(([o]) => o === f.op)?.[1] ?? f.op}${needsValue(f.op) ? ` ${f.value}` : ""}`;

  return (
    <form className="om-filterbar" onSubmit={(e) => { e.preventDefault(); add(value); }}>
      <select value={key} onChange={(e) => pickField(e.target.value)} aria-label="Filter by">
        <option value="">⛃ Add filter…</option>
        {FILTER_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
      </select>
      {key && (
        <>
          <select value={op} onChange={(e) => { setOp(e.target.value as FilterOp); setValue(""); }} aria-label="Condition">
            {OPS[kind].map(([o, name]) => <option key={o} value={o}>{name}</option>)}
          </select>
          {needsValue(op) && (listed ? (
            <select value="" onChange={(e) => add(e.target.value)} aria-label="Value">
              <option value="">Choose…</option>
              {values.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          ) : (
            <input type={kind === "date" ? "date" : "text"} inputMode={kind === "number" ? "decimal" : undefined} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Value" aria-label="Value" />
          ))}
          {!(listed && needsValue(op)) && <button type="submit" className="btn secondary">Add</button>}
        </>
      )}
      {filters.map((f, i) => (
        <button key={`${f.key}|${f.op}|${f.value}`} type="button" className="om-pill" title="Remove this filter" onClick={() => onChange(filters.filter((_, j) => j !== i))}>{label(f)} ✕</button>
      ))}
      {filters.length > 1 && <button type="button" className="om-pill clear" onClick={() => onChange([])}>Clear all</button>}
    </form>
  );
}
