"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

const TABS = [["all", "All"], ["business", "Business"], ["courier", "Couriers"], ["web", "Website & SMS"], ["system", "System"]] as const;
const TAB_KEY = "settingsTab", OPEN_KEY = "settingsOpen";

const readOpen = (): string[] => {
  try { return JSON.parse(localStorage.getItem(OPEN_KEY) || "[]"); } catch { return []; }
};

/**
 * Tabs, search and "needs attention" shortcuts over the settings sections. It remembers the tab and the opened
 * cards in this browser, so the page comes back the same way after saving.
 */
export default function SettingsNav({ todo, children }: { todo: { id: string; label: string }[]; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [none, setNone] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const reveal = (id: string) => {
      const d = el.querySelector<HTMLDetailsElement>(`#${CSS.escape(id)}`);
      if (d) d.open = true;
    };
    setTab(localStorage.getItem(TAB_KEY) || "all");
    readOpen().forEach(reveal);
    const hash = window.location.hash.slice(1);
    if (hash) { setTab("all"); reveal(hash); }
    const onToggle = (e: Event) => {
      const d = e.target as HTMLDetailsElement;
      if (!d.id) return;
      const rest = readOpen().filter((x) => x !== d.id);
      localStorage.setItem(OPEN_KEY, JSON.stringify(d.open ? [...rest, d.id] : rest));
    };
    el.addEventListener("toggle", onToggle, true); // toggle does not bubble
    return () => el.removeEventListener("toggle", onToggle, true);
  }, []);

  // A search looks through every group, including field names inside closed sections.
  useEffect(() => {
    const q = query.trim().toLowerCase();
    let shown = 0;
    box.current?.querySelectorAll<HTMLElement>("[data-group]").forEach((s) => {
      const match = q ? (s.textContent ?? "").toLowerCase().includes(q) : tab === "all" || s.dataset.group === tab;
      s.hidden = !match;
      if (match) shown++;
    });
    setNone(shown === 0);
  }, [tab, query, children]);

  const pick = (t: string) => {
    setTab(t);
    setQuery("");
    localStorage.setItem(TAB_KEY, t);
  };

  const jump = (id: string) => {
    pick("all");
    const d = box.current?.querySelector<HTMLDetailsElement>(`#${CSS.escape(id)}`);
    if (!d) return;
    d.hidden = false;
    d.open = true;
    requestAnimationFrame(() => d.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  return (
    <>
      {todo.length > 0 && (
        <div className="set-todo">
          <b>Needs attention</b>
          {todo.map((t) => <button type="button" key={t.label} onClick={() => jump(t.id)}>{t.label} →</button>)}
        </div>
      )}
      <div className="set-bar">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search settings, e.g. store ID, SMS, logo" aria-label="Search settings" />
        <div className="set-tabs">
          {TABS.map(([key, label]) => (
            <button type="button" key={key} className={!query && tab === key ? "active" : ""} onClick={() => pick(key)}>{label}</button>
          ))}
        </div>
      </div>
      <div ref={box} className="set-list">{children}</div>
      {none && <p style={{ color: "var(--muted)" }}>Nothing matches.</p>}
    </>
  );
}
