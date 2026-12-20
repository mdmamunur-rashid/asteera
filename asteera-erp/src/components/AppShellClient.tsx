"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

type QuickSearchItem = {
  id: number;
  invoiceNo: string;
  websiteOrderNo: string;
  customerName: string;
  phone: string;
  status: string;
  total: number;
  trackingNo: string;
  pageName: string;
};

export default function AppShellClient({
  brandName,
  sidebar,
  children,
}: {
  brandName: string;
  sidebar: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(() => pathname.startsWith("/sheet-edit"));
  const [searchQ, setSearchQ] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchResults, setSearchResults] = useState<QuickSearchItem[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  function goBack() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/");
    }
  }

  useEffect(() => {
    setOpen(false);
    if (pathname.startsWith("/sheet-edit")) {
      setCollapsed(true);
    }
  }, [pathname]);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);

  useEffect(() => {
    const q = searchQ.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        if (res.ok) {
          const data = (await res.json()) as { results?: QuickSearchItem[] };
          setSearchResults(data.results ?? []);
        }
      } catch {
        // ignore network hiccup
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQ]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="shell">
      <div className={`side-backdrop ${open ? "open" : ""}`} onClick={() => setOpen(false)} />
      <nav
        className={`side ${open ? "open" : ""} ${collapsed ? "collapsed" : ""}`}
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest("a")) setOpen(false);
        }}
      >
        <button
          type="button"
          className="mobile-close-btn"
          aria-label="Close menu"
          onClick={() => setOpen(false)}
        >
          ✕
        </button>
        {sidebar}
      </nav>
      <div className="main-wrap">
        <header className="topbar">
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="Open menu"
              onClick={() => setOpen(true)}
            >
              ☰
            </button>
            <button
              type="button"
              className="desktop-side-btn"
              onClick={() => setCollapsed((c) => !c)}
              title={collapsed ? "Show Sidebar" : "Full Screen (Hide Sidebar)"}
            >
              {collapsed ? "☰ Menu" : "⛶ Full Screen"}
            </button>
            {pathname !== "/" && (
              <button
                type="button"
                className="back-nav-btn"
                aria-label="Go back"
                onClick={goBack}
                title="Back to previous page"
              >
                ← Back
              </button>
            )}
            <div className="topbar-title">{brandName} ERP</div>
          </div>
          <div className="topbar-actions" style={{ gap: 8, flexWrap: "wrap" }}>
            <div style={{ position: "relative" }}>
              <input
                ref={searchInputRef}
                type="search"
                value={searchQ}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
                onChange={(e) => { setSearchQ(e.target.value); setSearchOpen(true); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && searchQ.trim()) {
                    e.preventDefault();
                    setSearchOpen(false);
                    router.push(`/sales?q=${encodeURIComponent(searchQ.trim())}`);
                  } else if (e.key === "Escape") {
                    setSearchOpen(false);
                    searchInputRef.current?.blur();
                  }
                }}
                placeholder="Search phone, invoice, tracking... (Ctrl+K)"
                style={{ width: 240, padding: "5px 10px", fontSize: 12.5 }}
              />
              {searchOpen && searchQ.trim().length >= 2 && (
                <div
                  style={{
                    position: "absolute",
                    top: "100%",
                    right: 0,
                    width: 340,
                    maxWidth: "90vw",
                    maxHeight: 340,
                    overflowY: "auto",
                    background: "#fff",
                    border: "1px solid var(--line)",
                    borderRadius: 8,
                    boxShadow: "0 10px 28px rgba(15,23,42,0.16)",
                    zIndex: 100,
                    marginTop: 4,
                  }}
                >
                  {searchResults.length === 0 ? (
                    <div style={{ padding: "10px 12px", fontSize: 12.5, color: "var(--muted)" }}>No matching orders</div>
                  ) : (
                    searchResults.map((r) => (
                      <Link
                        key={r.id}
                        href={`/sales/${r.id}`}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "8px 12px",
                          borderBottom: "1px solid #f1f5f9",
                          textDecoration: "none",
                          color: "inherit",
                          fontSize: 12.5,
                        }}
                      >
                        <div>
                          <b>{r.invoiceNo}</b> · {r.customerName}<br />
                          <small style={{ color: "var(--muted)" }}>{r.phone} {r.trackingNo ? `· ${r.trackingNo}` : ""}</small>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <span className="badge info">{r.status || "Blank"}</span><br />
                          <small>৳{r.total}</small>
                        </div>
                      </Link>
                    ))
                  )}
                </div>
              )}
            </div>
            <Link href="/sales/new" className="btn" style={{ padding: "6px 12px", fontSize: 12.5 }}>+ New Order</Link>
            <Link href="/sales/bulk-print" className="btn secondary" style={{ padding: "6px 12px", fontSize: 12.5 }}>Bulk Print</Link>
          </div>
        </header>
        <main className="main">{children}</main>
      </div>
    </div>
  );
}
