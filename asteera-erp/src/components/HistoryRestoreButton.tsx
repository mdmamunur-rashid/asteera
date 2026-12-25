"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

/** Puts a cell back to the value it had before this logged edit. */
export default function HistoryRestoreButton({ id, label, onDone }: { id: number; label?: string; onDone?: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn secondary"
      disabled={busy}
      style={{ padding: "3px 9px", fontSize: 12 }}
      title="Put the cell back to the value it had before this edit"
      onClick={async () => {
        if (!window.confirm(label ? `Restore: ${label}?` : "Restore the previous value?")) return;
        setBusy(true);
        try {
          const res = await fetch("/api/history/restore", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
          const j = (await res.json()) as { ok?: boolean; error?: string };
          if (!j.ok) window.alert(j.error || "Restore failed");
          else { onDone?.(); router.refresh(); }
        } finally { setBusy(false); }
      }}
    >↩ Restore</button>
  );
}
