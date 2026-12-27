"use client";
import { useState } from "react";

/** A key box with Generate and Copy. Generating only fills the box; the form's Save button stores it. */
export default function ApiKeyField({ name, initial }: { name: string; initial: string }) {
  const [value, setValue] = useState(initial);
  const [copied, setCopied] = useState(false);
  const generate = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    setValue(Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""));
    setCopied(false);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); } catch { setCopied(false); }
  };
  return (
    <span style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
      <input name={name} value={value} onChange={(e) => { setValue(e.target.value); setCopied(false); }} placeholder="No key yet" autoComplete="off" style={{ flex: "1 1 220px", minWidth: 0 }} />
      <button type="button" className="btn secondary" onClick={generate}>Generate</button>
      <button type="button" className="btn secondary" onClick={copy} disabled={!value}>{copied ? "Copied" : "Copy"}</button>
    </span>
  );
}
