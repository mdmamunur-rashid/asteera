"use client";
import { useState } from "react";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const show = (v: string) => {
  const [y, m, d] = v.split("-");
  return d ? `${d} ${MONTHS[Number(m) - 1]}, ${y}` : "Pick date";
};

/** Date picker that always reads "dd Mmm, yyyy"; the native input lies invisibly on top to open the calendar. */
export default function DateField({ name, defaultValue, max, form }: { name: string; defaultValue: string; max?: string; form?: string }) {
  const [value, setValue] = useState(defaultValue);
  return (
    <span style={{ position: "relative", display: "inline-block", minWidth: 122, padding: "4px 8px", fontSize: 12, border: "1px solid var(--border, #d6d3c8)", borderRadius: 8, background: "#fff", whiteSpace: "nowrap" }}>
      {show(value)} 📅
      <input
        type="date" name={name} form={form} value={value} max={max} required aria-label="Receive date"
        onChange={(e) => setValue(e.target.value)}
        onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* older browsers open it themselves */ } }}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, margin: 0, padding: 0, cursor: "pointer" }}
      />
    </span>
  );
}
