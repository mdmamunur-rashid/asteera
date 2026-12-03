"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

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
  }, [pathname]);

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
        className={`side ${open ? "open" : ""}`}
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
          <div className="topbar-actions">
            <Link href="/sales/new" className="btn" style={{ padding: "6px 12px", fontSize: 12.5 }}>+ New Order</Link>
            <Link href="/sales/bulk-print" className="btn secondary" style={{ padding: "6px 12px", fontSize: 12.5 }}>Bulk Print</Link>
          </div>
        </header>
        <main className="main">{children}</main>
      </div>
    </div>
  );
}
