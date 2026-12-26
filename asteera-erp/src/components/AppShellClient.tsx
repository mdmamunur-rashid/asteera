"use client";
import LiveUpdates from "./LiveUpdates";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import PwaInstallClient from "./PwaInstallClient";
import NotificationBell from "./NotificationBell";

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

const ROUTE_TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/product-check": "Product Check",
  "/inventory": "Inventory",
  "/suppliers": "Suppliers",
  "/fabrics": "Fabric Purchase",
  "/fabric-stock": "Fabric Stock",
  "/purchases": "Product Purchases",
  "/wholesale": "Wholesale",
  "/sales": "Sales & Orders",
  "/sales/new": "New Order (POS)",
  "/sales/bulk-print": "Bulk Print",
  "/website-orders": "Website Orders",
  "/moderator-orders": "Orders from Moderator",
  "/courier/dispatch": "Courier Dispatch",
  "/sheet-edit": "Order Sheet",
  "/tasks": "Tasks & Follow Up",
  "/expenses": "Expenses",
  "/cash-flow": "Cash Flow",
  "/p-demand": "Production Demand",
  "/production": "Production Log",
  "/production/fabric-need": "SKU Fabric Need",
  "/production/daily-sewing": "Daily Production Summary",
  "/production/history": "Production History",
  "/courier/returns": "Courier Returns",
  "/courier/issues": "Issues & Resolution",
  "/issues": "Issues & Resolution",
  "/history": "Edit History",
  "/courier/payment-csv": "Courier Payment CSV",
  "/marketing/automation": "Marketing Automation",
  "/marketing/sms": "SMS Marketing",
  "/marketing/templates": "Message Templates",
  "/campaigns": "Campaign Tracker",
  "/ledger": "Supplier Ledger",
  "/wholesale-ledger": "Wholesale Ledger",
  "/users": "Users & Roles",
  "/settings": "Settings",
  "/reports/profit-loss": "Profit & Loss",
  "/reports/business-analysis": "Business Analysis",
  "/reports/breakeven": "Break-even Calculator",
  "/profile": "My Profile",
};

function getPageTitle(pathname: string): string {
  if (ROUTE_TITLES[pathname]) return ROUTE_TITLES[pathname];
  if (pathname.startsWith("/sales/")) return "Order Details";
  if (pathname.startsWith("/purchases/")) return "Purchase Order";
  if (pathname.startsWith("/inventory/")) return "Product Details";
  return "";
}

type SystemStats = {
  ram: { totalGb: number; usedGb: number; availGb: number; pct: number };
  disk: { totalGb: number; usedGb: number; freeGb: number; pct: number };
  online: { count: number; users: { name: string; role: string }[] };
};

export default function AppShellClient({
  brandName,
  isAdmin = false,
  isModerator = false,
  homeHref = "/",
  sidebar,
  children,
}: {
  brandName: string;
  isAdmin?: boolean;
  isModerator?: boolean;
  homeHref?: string;
  sidebar: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [sysStats, setSysStats] = useState<SystemStats | null>(null);
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(() => pathname.startsWith("/sheet-edit"));
  const [searchQ, setSearchQ] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchResults, setSearchResults] = useState<QuickSearchItem[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mobileSearchRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const pageTitle = getPageTitle(pathname);

  function goBack() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push(homeHref);
    }
  }

  useEffect(() => {
    setOpen(false);
    setMobileSearchOpen(false);
    if (pathname.startsWith("/sheet-edit")) {
      setCollapsed(true);
    }
  }, [pathname]);

  useEffect(() => {
    if (mobileSearchOpen) {
      setTimeout(() => mobileSearchRef.current?.focus(), 40);
    }
  }, [mobileSearchOpen]);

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
    if (!isAdmin) return;
    let active = true;
    const load = async () => {
      try {
        const res = await fetch("/api/system-stats", { cache: "no-store" });
        if (res.ok && active) {
          const data = (await res.json()) as { ok?: boolean; ram?: SystemStats["ram"]; disk?: SystemStats["disk"]; online?: SystemStats["online"] };
          if (data.ok && data.ram && data.disk) {
            setSysStats({ ram: data.ram, disk: data.disk, online: data.online ?? { count: 1, users: [] } });
          }
        }
      } catch {
        // ignore transient errors
      }
    };
    load();
    const timer = setInterval(load, 10000); // 10s keeps the online-user count live
    return () => { active = false; clearInterval(timer); };
  }, [isAdmin]);

  // Presence heartbeat for every signed-in user (only while the tab is visible).
  useEffect(() => {
    const ping = () => {
      if (document.visibilityState === "visible") fetch("/api/presence", { method: "POST", cache: "no-store" }).catch(() => {});
    };
    ping();
    const timer = setInterval(ping, 15000);
    document.addEventListener("visibilitychange", ping);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", ping); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const searchDropdown = searchOpen && searchQ.trim().length >= 2 && (
    <div className="search-dropdown">
      {searchResults.length === 0 ? (
        <div style={{ padding: "12px 14px", fontSize: 12.5, color: "var(--muted)" }}>No matching orders</div>
      ) : (
        searchResults.map((r) => (
          <Link
            key={r.id}
            href={`/sales/${r.id}`}
            onClick={() => { setSearchOpen(false); setMobileSearchOpen(false); }}
            className="search-result-row"
          >
            <div>
              <b>{r.invoiceNo}</b> · {r.customerName}<br />
              <small style={{ color: "var(--muted)" }}>{r.phone} {r.trackingNo ? `· ${r.trackingNo}` : ""}</small>
            </div>
            <div style={{ textAlign: "right" }}>
              <span className="badge info">{r.status || "Blank"}</span><br />
              <small style={{ fontWeight: 700 }}>৳{r.total}</small>
            </div>
          </Link>
        ))
      )}
    </div>
  );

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
          <div className="topbar-row">
            <div className="topbar-title-wrap">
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
                {collapsed ? "☰ Menu" : "⛶ Focus"}
              </button>
              {pathname !== "/" && (
                <button
                  type="button"
                  className="back-nav-btn"
                  aria-label="Go back"
                  onClick={goBack}
                  title="Back to previous page"
                >
                  ← <span className="back-nav-label">Back</span>
                </button>
              )}
              <div className="topbar-title">
                <span className="topbar-brand-desktop">{brandName} ERP</span>
                <span className="topbar-brand-mobile">{pageTitle || `${brandName} ERP`}</span>
              </div>
              {pageTitle && (
                <>
                  <span className="topbar-sep">/</span>
                  <span className="topbar-page">{pageTitle}</span>
                </>
              )}
            </div>

            <div className="topbar-actions">
              <NotificationBell />
              {isAdmin && sysStats && (
                <div
                  className="sys-stats-pill"
                  title={`Online now: ${sysStats.online.users.map((u) => u.name).join(", ") || "—"}\nServer RAM: ${sysStats.ram.usedGb} / ${sysStats.ram.totalGb} GB (${sysStats.ram.availGb} GB free) | Disk: ${sysStats.disk.usedGb} / ${sysStats.disk.totalGb} GB (${sysStats.disk.freeGb} GB free)`}
                >
                  <span className="sys-dot ok" />
                  <span><b>{sysStats.online.count}</b> online</span>
                  <span className="sys-sep">·</span>
                  <span className={`sys-dot ${sysStats.ram.pct >= 85 ? "bad" : sysStats.ram.pct >= 70 ? "warn" : "ok"}`} />
                  <span>RAM <b>{sysStats.ram.usedGb}/{sysStats.ram.totalGb}G</b></span>
                  <span className="sys-sep">·</span>
                  <span className={`sys-dot ${sysStats.disk.pct >= 85 ? "bad" : sysStats.disk.pct >= 70 ? "warn" : "ok"}`} />
                  <span>Disk <b>{sysStats.disk.freeGb}G</b> free</span>
                </div>
              )}
              <div className="desktop-search-wrap" style={{ position: "relative" }}>
                <input
                  ref={searchInputRef}
                  type="search"
                  className="topbar-search"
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
                  placeholder="Search phone, invoice... (Ctrl+K)"
                />
                {searchDropdown}
              </div>

              <button
                type="button"
                className={`mobile-search-toggle${mobileSearchOpen ? " active" : ""}`}
                aria-label="Search orders"
                onClick={() => setMobileSearchOpen((v) => !v)}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="7" />
                  <path d="M21 21l-4.35-4.35" />
                </svg>
              </button>

              <PwaInstallClient compact />
              <Link href="/sales/new" className="btn desktop-only-btn" style={{ padding: "5px 12px", fontSize: 12 }}>+ New Order</Link>
            </div>
          </div>

          {mobileSearchOpen && (
            <div className="mobile-search-bar">
              <input
                ref={mobileSearchRef}
                type="search"
                className="mobile-search-input"
                value={searchQ}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
                onChange={(e) => { setSearchQ(e.target.value); setSearchOpen(true); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && searchQ.trim()) {
                    e.preventDefault();
                    setSearchOpen(false);
                    setMobileSearchOpen(false);
                    router.push(`/sales?q=${encodeURIComponent(searchQ.trim())}`);
                  } else if (e.key === "Escape") {
                    setMobileSearchOpen(false);
                  }
                }}
                placeholder="Search phone, invoice, tracking..."
              />
              {searchDropdown}
            </div>
          )}
        </header>

        <LiveUpdates />
        <main className="main">{children}</main>

        {/* Mobile Bottom Navigation Bar */}
        <nav className="mobile-bottom-nav noprint" aria-label="Mobile quick navigation">
          <Link href={homeHref} className={`mbn-item${pathname === homeHref ? " active" : ""}`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" />
            </svg>
            <span>Home</span>
          </Link>
          <Link href={isModerator ? "/moderator-orders" : "/sales"} className={`mbn-item${pathname === (isModerator ? "/moderator-orders" : "/sales") ? " active" : ""}`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 2h12v20l-3-2-3 2-3-2-3 2V2z" /><path d="M9 7h6M9 11h6" />
            </svg>
            <span>{isModerator ? "My Orders" : "Orders"}</span>
          </Link>
          <Link href="/sales/new" className={`mbn-item mbn-cta${pathname === "/sales/new" ? " active" : ""}`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span>New</span>
          </Link>
          {!isModerator && <Link href="/sheet-edit?tab=orders" className={`mbn-item${pathname.startsWith("/sheet-edit") ? " active" : ""}`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M3 15h18M9 3v18" />
            </svg>
            <span>Sheet</span>
          </Link>}
          <button type="button" className={`mbn-item${open ? " active" : ""}`} onClick={() => setOpen(true)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" />
            </svg>
            <span>Modules</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
