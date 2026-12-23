import type { ReactNode } from "react";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import AppShellClient from "@/components/AppShellClient";
import SidebarNav, { type NavItem } from "@/components/SidebarNav";
import { canAccess, getAllowedPages, getSession, resolvePermissions } from "@/lib/auth";
import { getBrandings, getDefaultBrand, isStandaloneMode } from "@/lib/settings";
import { logout } from "../login/actions";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const [s, brand, brands, standalone] = await Promise.all([
    getSession(),
    getDefaultBrand(),
    getBrandings(),
    isStandaloneMode(),
  ]);
  const [dbUser] = s ? await db.select().from(schema.users).where(eq(schema.users.id, s.uid)).limit(1) : [];
  const liveSession = s && dbUser
    ? { uid: dbUser.id, name: dbUser.name, role: dbUser.role, permissions: resolvePermissions(dbUser.role, dbUser.permissions) }
    : s;

  const allBrandNames = brands.length > 0
    ? brands.map((b) => b.name).filter((n) => n.toLowerCase() !== "website")
    : ["Asteera", "Hayabin"];
  const visibleBrandNames = getAllowedPages(liveSession, allBrandNames);
  const isMod = liveSession?.role?.toLowerCase() === "moderator";
  const moderatorBrands = [
    ...(!isMod ? [{ href: "/website-orders", label: "Website" }] : []),
    ...visibleBrandNames.map((b) => ({ href: `/sales?brand=${encodeURIComponent(b)}`, label: b })),
  ];

  const NAV: NavItem[] = [
    { href: "/", label: "Dashboard", mod: "dashboard" },
    { href: "/product-check", label: "Product check", mod: "product-check" },
    { href: "/inventory", label: "Inventory", mod: "inventory" },
    { href: "/suppliers", label: "Suppliers", mod: "suppliers" },
    {
      label: "Purchase", mod: "purchases",
      children: [
        { href: "/fabrics", label: "Fabric purchase" },
        { href: "/purchases", label: "Product purchase" },
      ],
    },
    { href: "/wholesale", label: "Wholesale", mod: "wholesale" },
    { href: "/sales", label: "Sales / Orders", mod: "sales" },
    {
      label: "Moderators & Web Orders", mod: "moderator-orders",
      children: moderatorBrands,
    },
    { href: "/sheet-edit?tab=orders", label: "Order Sheet", mod: "sheet-edit" },
    { href: "/tasks", label: "Task & follow up", mod: "tasks" },
    { href: "/expenses", label: "Expenses", mod: "expenses" },
    { href: "/cash-flow", label: "Cash Flow", mod: "cash-flow" },
    { href: "/p-demand", label: "P. Demand", mod: "p-demand" },
    {
      label: "Material Production", mod: "production",
      children: [
        { href: "/production", label: "Production log" },
        { href: "/production/fabric-need", label: "SKU Fabric need" },
        { href: "/production/daily-sewing", label: "Daily Sewing Production" },
      ],
    },
    {
      label: "Courier", mod: "courier",
      children: [
        { href: "/sales?courier=Pathao", label: "Pathao Order" },
        { href: "/sales?status=Hold", label: "Pickup Failed" },
        { href: "/courier/returns", label: "Return order" },
        { href: "/courier/issues", label: "Courier Issues" },
        { href: "/courier/payment-csv", label: "Courier payment CSV" },
      ],
    },
    {
      label: "Marketing", mod: "marketing",
      children: [
        { href: "/marketing/automation", label: "Automation" },
        { href: "/marketing/sms", label: "SMS Marketing" },
        { href: "/marketing/templates", label: "Templates" },
      ],
    },
    { href: "/campaigns", label: "Facebook Campaign Tracker", mod: "campaigns" },
    { href: "/ledger", label: "Supplier ledger", mod: "ledger" },
    { href: "/wholesale-ledger", label: "Wholesale ledger", mod: "wholesale-ledger" },
    { href: "/users", label: "Users & Role Control", mod: "users" },
    {
      label: "Stock", mod: "stock",
      children: [
        { href: "/fabric-stock", label: "Fabric Stock" },
        { href: "/inventory", label: "Product Stock" },
      ],
    },
    { href: "/settings", label: "Settings, Logos & Sheet Sync", mod: "settings" },
    {
      label: "Report", mod: "report",
      children: [
        { href: "/reports/profit-loss", label: "Loss & Profit" },
        { href: "/reports/business-analysis", label: "Business analysis" },
        { href: "/reports/breakeven", label: "Break-even Calculator" },
      ],
    },
    { href: "/profile", label: "My Profile", mod: "profile" },
  ];

  const permAlias: Record<string, string> = {
    "product-check": "inventory",
    wholesale: "sales",
    "moderator-orders": "sales",
    "sheet-edit": "sales",
    tasks: "sales",
    "cash-flow": "expenses",
    "p-demand": "production",
    courier: "sales",
    marketing: "expenses",
    campaigns: "expenses",
    "wholesale-ledger": "ledger",
    stock: "inventory",
    "fabric-stock": "inventory",
    report: "dashboard",
  };

  const allowed = NAV.filter((item) => canAccess(liveSession, permAlias[item.mod] ?? item.mod));
  const initial = (liveSession?.name?.[0] ?? "A").toUpperCase();

  const sidebar = (
    <>
      <div className="side-brand">
        {brand.logoUrl && (
          <div style={{ width: "100%", height: 74, padding: 6, display: "flex", alignItems: "center", justifyContent: "center", background: "#fff", borderRadius: 10 }}>
            <img src={brand.logoUrl} alt={brand.name} style={{ maxWidth: "100%", maxHeight: "100%", width: "auto", height: "auto", objectFit: "contain" }} />
          </div>
        )}
        <h1>{brand.name}</h1>
        <span className={`badge ${standalone ? "ok" : "warn"}`}>
          {standalone ? "Standalone Mode" : "Sheet Sync Ready"}
        </span>
      </div>

      <div className="side-profile">
        <div className="side-avatar">{initial}</div>
        <div style={{ minWidth: 0 }}>
          <b style={{ display: "block", fontSize: 13.5, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{liveSession?.name}</b>
          <small style={{ fontSize: 10.5, color: "#94a3b8", textTransform: "uppercase", letterSpacing: "1px" }}>{liveSession?.role}</small>
        </div>
      </div>

      <SidebarNav items={allowed} />

      <div className="side-foot">
        <form action={logout}>
          <button className="logout-btn">Log out</button>
        </form>
      </div>
    </>
  );

  return (
    <AppShellClient brandName={brand.name} isAdmin={liveSession?.role?.toLowerCase() === "admin"} sidebar={sidebar}>
      {children}
    </AppShellClient>
  );
}
