"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Ping = { id: number; issueId: number; kind: string; by: string; at: string; issueType: string; invoiceNo: string; note: string };

const label = (p: Ping) =>
  `${p.by || "Someone"} ${p.kind === "knock" ? "needs you on an issue" : "assigned you an issue"}: ${p.issueType}${p.invoiceNo ? ` · ${p.invoiceNo}` : ""}`;

/** Topbar bell: unread issue "knocks" for the signed-in user, refreshed every 15 s, with an optional browser pop-up. */
export default function NotificationBell() {
  const router = useRouter();
  const [items, setItems] = useState<Ping[]>([]);
  const [open, setOpen] = useState(false);
  const lastMax = useRef<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/notifications", { cache: "no-store" });
        if (!res.ok || !alive) return;
        const d = (await res.json()) as { items?: Ping[] };
        const list = d.items ?? [];
        setItems(list);
        const max = list.reduce((m, p) => Math.max(m, p.id), 0);
        if (lastMax.current !== null && max > lastMax.current && typeof Notification !== "undefined" && Notification.permission === "granted") {
          const fresh = list.filter((p) => p.id > (lastMax.current ?? 0));
          for (const p of fresh.slice(0, 3)) new Notification("Asteera ERP — Issue", { body: label(p) + (p.note ? `\n${p.note}` : ""), tag: `issue-${p.id}` });
        }
        lastMax.current = Math.max(max, lastMax.current ?? 0);
      } catch { /* ignore transient errors */ }
    };
    load();
    const t = setInterval(load, 15000);
    document.addEventListener("visibilitychange", load);
    return () => { alive = false; clearInterval(t); document.removeEventListener("visibilitychange", load); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const mark = async (ids?: number[]) => {
    await fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) }).catch(() => {});
    setItems((cur) => (ids ? cur.filter((p) => !ids.includes(p.id)) : []));
  };

  const toggle = () => {
    setOpen((v) => !v);
    if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
  };

  return (
    <div ref={box} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={toggle}
        aria-label="Notifications"
        title={items.length ? `${items.length} issue notification(s)` : "No new notifications"}
        style={{ position: "relative", width: 36, height: 36, borderRadius: 9, border: "1px solid var(--line-strong)", background: "var(--surface-subtle)", cursor: "pointer", fontSize: 16 }}
      >
        🔔
        {items.length > 0 && (
          <span style={{ position: "absolute", top: -5, right: -5, minWidth: 18, height: 18, borderRadius: 9, background: "#dc2626", color: "#fff", fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 4px" }}>
            {items.length > 9 ? "9+" : items.length}
          </span>
        )}
      </button>
      {open && (
        <div style={{ position: "absolute", right: 0, top: 42, width: 320, maxWidth: "88vw", background: "#fff", border: "1px solid #cbd5e1", borderRadius: 10, boxShadow: "0 10px 28px rgba(0,0,0,.18)", zIndex: 80, overflow: "hidden" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px", borderBottom: "1px solid #e2e8f0", fontSize: 13 }}>
            <b>Issue notifications</b>
            {items.length > 0 && <button type="button" onClick={() => mark()} style={{ border: 0, background: "none", color: "var(--teal)", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>Mark all read</button>}
          </div>
          {items.length === 0 ? (
            <div style={{ padding: 16, fontSize: 13, color: "var(--muted)" }}>Nothing new. You&apos;ll be notified here when an issue is assigned to you.</div>
          ) : (
            <div style={{ maxHeight: 340, overflowY: "auto" }}>
              {items.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={async () => { setOpen(false); await mark([p.id]); router.push("/issues?status=Open"); }}
                  style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 12px", border: 0, borderBottom: "1px solid #f1f5f9", background: "#fff", cursor: "pointer", fontSize: 12.5 }}
                >
                  <b>{label(p)}</b>
                  {p.note && <div style={{ color: "#475569", marginTop: 2 }}>{p.note}</div>}
                  <div style={{ color: "#94a3b8", fontSize: 11, marginTop: 2 }}>{new Date(p.at).toLocaleString()}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
