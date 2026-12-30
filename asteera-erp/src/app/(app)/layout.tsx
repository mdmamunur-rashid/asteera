import type { ReactNode } from "react";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import AppShellClient from "@/components/AppShellClient";
import SidebarNav, { type NavItem } from "@/components/SidebarNav";
import { canAccess, canSeeCost, getDefaultLandingRoute, getSession, resolvePermissions } from "@/lib/auth";
import { closedToModerator } from "@/lib/moderator-access";
import { getEmployees } from "@/lib/payroll-data";
import { getDefaultBrand, isStandaloneMode } from "@/lib/settings";
import { logout } from "../login/actions";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const [s, brand, standalone] = await Promise.all([
    getSession(),
    getDefaultBrand(),
    isStandaloneMode(),
  ]);
  const [dbUser] = s ? await db.select().from(schema.users).where(eq(schema.users.id, s.uid)).limit(1) : [];
  const liveSession = s && dbUser
    ? { uid: dbUser.id, name: dbUser.name, role: dbUser.role, permissions: resolvePermissions(dbUser.role, dbUser.permissions) }
    : s;

  const isEmployee = liveSession ? (await getEmployees().catch(() => [])).some((e) => e.userId === liveSession.uid) : false;

  // Menu order and grouping as laid out by the owner. A child's `mod` is the permission it needs (default: its group's).
  const NAV: NavItem[] = [
    { href: "/", label: "Dashboard", mod: "dashboard" },
    { href: "/product-check", label: "Product check", mod: "product-check" },
    {
      label: "Product", mod: "inventory",
      children: [
        { href: "/inventory", label: "Inventory" },
        { href: "/inventory/fabric", label: "Fabric calculation" },
        { href: "/suppliers", label: "Suppliers", mod: "suppliers" },
      ],
    },
    {
      label: "Purchase", mod: "purchases",
      children: [
        { href: "/fabrics", label: "Fabric Purchase" },
        { href: "/purchases", label: "Product Purchase" },
      ],
    },
    {
      label: "Sales", mod: "sales",
      children: [
        { href: "/sales", label: "Sales & Orders" },
        { href: "/wholesale", label: "Wholesale", mod: "wholesale" },
      ],
    },
    { href: "/moderator-orders", label: "Orders from Moderator", mod: "moderator-orders" },
    { href: "/sheet-edit?tab=orders", label: "Order Sheet", mod: "sheet-edit" },
    {
      label: "Courier", mod: "courier",
      children: [
        { href: "/courier/dispatch?courier=Pathao", label: "Pathao Orders (Billed)" },
        { href: "/courier/dispatch?courier=Steadfast", label: "Steadfast Orders (Billed)" },
        { href: "/courier/dispatch?courier=Carrybee", label: "Carrybee (Billed)" },
        { href: "/sales?status=Pickup+Failed", label: "Pickup Failed" },
        { href: "/sales?status=Hold", label: "On Hold" },
        { href: "/courier/returns", label: "Return order" },
        { href: "/courier/payment-csv", label: "Courier payment CSV" },
      ],
    },
    {
      label: "Task & issues", mod: "tasks",
      children: [
        { href: "/tasks", label: "Task & follow up" },
        { href: "/issues", label: "Issues & Resolution", mod: "issues" },
      ],
    },
    { href: "/expenses", label: "Expenses", mod: "expenses" },
    { href: "/cash-flow", label: "Cash Flow", mod: "cash-flow" },
    { href: "/payroll", label: "HRM (salary & payslips)", mod: "payroll" },
    ...(isEmployee ? [{ href: "/my-payslips", label: "My Payslips", mod: "profile" }] : []),
    {
      label: "Material Production", mod: "production",
      children: [
        { href: "/p-demand", label: "P. Demand", mod: "p-demand" },
        { href: "/production", label: "Production log", mod: "production-log" },
        { href: "/production/fabric-need", label: "SKU Fabric need" },
        { href: "/production/garments", label: "Garments profit", mod: "production-summary" },
        { href: "/production/daily-sewing", label: "Daily Production Summary", mod: "production-summary" },
        { href: "/history", label: "Edit History", mod: "history" },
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
    {
      label: "Ledger", mod: "ledger",
      children: [
        { href: "/ledger", label: "Supplier ledger" },
        { href: "/wholesale-ledger", label: "Wholesale ledger", mod: "wholesale-ledger" },
      ],
    },
    {
      label: "Stock", mod: "stock",
      children: [
        { href: "/fabric-stock", label: "Fabric Stock" },
        { href: "/inventory/fabric", label: "Fabric calculation" },
        { href: "/inventory", label: "Product Stock" },
      ],
    },
    { href: "/users", label: "Users & Role Control", mod: "users" },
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
    issues: "sales",
    history: "sales",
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

  const may = (mod: string) => canAccess(liveSession, permAlias[mod] ?? mod);
  const isModerator = liveSession?.role?.toLowerCase() === "moderator";
  const open = (href: string) => !isModerator || !closedToModerator(href);
  // A group shows when at least one of its pages is allowed, with only those pages.
  const allowed = NAV.flatMap((item): NavItem[] => {
    if (!item.children) return may(item.mod) && open(item.href ?? "") ? [item] : [];
    const children = item.children.filter((c) => may(c.mod ?? item.mod) && open(c.href ?? "")
      && (canSeeCost(liveSession) || !["/reports/profit-loss", "/reports/breakeven"].includes(c.href ?? "")));
    return children.length > 0 ? [{ ...item, children }] : [];
  });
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

  const homeHref = getDefaultLandingRoute(liveSession);
  return (
    <AppShellClient brandName={brand.name} isAdmin={liveSession?.role?.toLowerCase() === "admin"} isModerator={isModerator} homeHref={homeHref} sidebar={sidebar}>
      {children}
    </AppShellClient>
  );
}
