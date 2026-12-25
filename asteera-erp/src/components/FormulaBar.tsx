"use client";

import { useEffect, useState } from "react";

/** Name box + fx + input above the order sheet grid (like Excel / Google Sheets). */
export default function FormulaBar({
  address,
  value,
  disabled,
  hint,
  onCommit,
}: {
  address: string;
  value: string;
  disabled?: boolean;
  hint?: string;
  onCommit: (text: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value, address]);

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 0, border: "1px solid #cbd5e1", borderRadius: 4, background: "#fff", margin: "6px 0", height: 28 }}>
      <div
        title="Selected cell"
        style={{ width: 90, textAlign: "center", fontSize: 12, fontWeight: 600, borderRight: "1px solid #cbd5e1", color: "#334155", lineHeight: "28px", flexShrink: 0 }}
      >{address || "—"}</div>
      <div style={{ padding: "0 8px", fontStyle: "italic", fontWeight: 700, color: "#64748b", borderRight: "1px solid #e2e8f0", lineHeight: "28px", fontSize: 13 }} title={hint}>fx</div>
      <input
        value={draft}
        disabled={disabled || !address}
        placeholder={address ? "Type a value, or a formula like =E2*D2 or =SUM(F2:F20)" : "Select a cell"}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); if (draft !== value) onCommit(draft); (e.target as HTMLInputElement).blur(); }
          else if (e.key === "Escape") { e.preventDefault(); setDraft(value); (e.target as HTMLInputElement).blur(); }
        }}
        onBlur={() => { if (draft !== value) setDraft(value); }}
        style={{ flex: 1, height: 26, border: "none", outline: "none", padding: "0 8px", fontSize: 12.5, background: "transparent", fontFamily: draft.startsWith("=") ? "ui-monospace, Menlo, Consolas, monospace" : undefined }}
      />
    </div>
  );
}
