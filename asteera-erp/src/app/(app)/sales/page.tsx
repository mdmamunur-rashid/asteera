import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import DuplicatesModalClient from "@/components/DuplicatesModalClient";
import SalesTableClient from "@/components/SalesTableClient";
import { canViewAllOrders, getAllowedPages, getSession, resolvePermissions } from "@/lib/auth";
import { loadOrdersView } from "@/lib/sales-list";
import { getBrandings } from "@/lib/settings";
import { ALL_STATUSES, fmt, ORDER_STATUSES } from "@/lib/util";
import { acceptDuplicate, bulkOrderAction, deleteOrder, markPrinted, sendToPathao, setOrderStatus } from "./actions";
import { sendToOrderSheet } from "../website-orders/actions";
import { backfillCodChargesAction, syncAllPathaoStatuses } from "./pathao-actions";

export const dynamic = "force-dynamic";

export default async function Sales({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; from?: string; to?: string; printStatus?: string; brand?: string; courier?: string; moderator?: string; ok?: string; error?: string }>;
}) {
  const [{ q, status, from: rawFrom, to: rawTo, printStatus, brand, courier, moderator, ok, error }, brands, s] = await Promise.all([
    searchParams,
    getBrandings(),
    getSession(),
  ]);

  const [dbUser] = s ? await db.select().from(schema.users).where(eq(schema.users.id, s.uid)).limit(1) : [];
  const liveSession = s && dbUser
    ? { uid: dbUser.id, name: dbUser.name, role: dbUser.role, permissions: resolvePermissions(dbUser.role, dbUser.permissions) }
    : s;
  const isMod = liveSession?.role?.toLowerCase() === "moderator";
  const viewAll = canViewAllOrders(liveSession);
  const restrictToOwner = !viewAll && liveSession ? liveSession.name : "";

  const allBrandNames = Array.from(new Set([...brands.map((b) => b.name), "Asteera", "Hayabin"])).filter(
    (b) => b.toLowerCase() !== "website",
  );
  const brandNames = getAllowedPages(liveSession, allBrandNames);

  if (brand && isMod && !brandNames.some((b) => b.toLowerCase() === brand.toLowerCase())) {
    redirect(`/sales?brand=${encodeURIComponent(brandNames[0] ?? "Asteera")}`);
  }

  const { from, to, checkDate, countMap, totalCount, dupGroups, unacceptedDupGroups, clientRows, moderatorStats } = await loadOrdersView({
    q, status, from: rawFrom, to: rawTo, printStatus, brand, courier, moderator: restrictToOwner || moderator, restrictToOwner, billedOnly: true,
  });
  const todayStr = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
  const isTodayFilter = from === todayStr && to === todayStr;

  const blankCount = countMap.get("") ?? 0;
  const pendingBrandIds = clientRows.filter((r) => r.status === "" || r.status === "New").map((r) => r.id);

  const buildTabHref = (sVal?: string, modVal?: string | null, brandVal?: string | null) => {
    const p = new URLSearchParams();
    if (sVal) p.set("status", sVal);
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    if (printStatus) p.set("printStatus", printStatus);
    const nextBrand = brandVal === undefined ? brand : brandVal;
    if (nextBrand) p.set("brand", nextBrand);
    if (courier) p.set("courier", courier);
    const nextMod = modVal === undefined ? moderator : modVal;
    if (nextMod) p.set("moderator", nextMod);
    if (q) p.set("q", q);
    const qs = p.toString();
    return qs ? `/sales?${qs}` : "/sales";
  };

  const returnToHref = (() => {
    const p = new URLSearchParams();
    if (brand) p.set("brand", brand);
    if (courier) p.set("courier", courier);
    if (status) p.set("status", status);
    if (moderator) p.set("moderator", moderator);
    const qs = p.toString();
    return qs ? `/sales?${qs}` : "/sales";
  })();

  const rangeLabel = from && to ? `${from} to ${to}` : from ? `From ${from}` : to ? `Up to ${to}` : "All Dates";

  return (
    <>
      <h2>
        Sales / Orders{brand ? ` — ${brand}` : ""}{courier ? ` — ${courier}` : ""}{status === "Hold" ? " — Pickup Failed (Hold)" : ""}
        {restrictToOwner && <span className="badge info" style={{ fontSize: 11.5 }}>My Submitted Orders ({restrictToOwner})</span>}
      </h2>

      {/* Page / Brand filter tabs — always visible, keeps the other active filters */}
      <div className="royal-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {!isMod && brand && <Link href="/website-orders" className="tab">All Web Queue</Link>}
          <Link href={buildTabHref(status, undefined, null)} className={`tab ${!brand ? "active" : ""}`}>All Pages</Link>
          {brandNames.map((b) => (
            <Link
              key={b}
              href={buildTabHref(status, undefined, b)}
              className={`tab ${brand?.toLowerCase() === b.toLowerCase() ? "active" : ""}`}
            >
              {b}
            </Link>
          ))}
        </div>
        {brand && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            {!isMod && (
              <>
                <form action={sendToOrderSheet} style={{ margin: 0 }}>
                  <input type="hidden" name="mode" value="selected" />
                  <input type="hidden" name="targetPageName" value={brand} />
                  <input type="hidden" name="returnTo" value={returnToHref} />
                  {pendingBrandIds.map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
                  <button className="btn" disabled={pendingBrandIds.length === 0}>
                    Send Pending ({pendingBrandIds.length}) → Sheet
                  </button>
                </form>
                <Link href="/sheet-edit?tab=orders" className="btn secondary">
                  Order Sheet →
                </Link>
              </>
            )}
          </div>
        )}
      </div>

      {status === "Hold" && (
        <div className="card" style={{ background: "#fef3c7", color: "#92400e", borderLeft: "4px solid #f59e0b" }}>
          <b>Pickup Failed Orders:</b> Re-assign to Pathao / Steadfast directly using <b>Re-send Pathao</b> on each row or <b>Bulk Actions</b> below once the parcel is ready.
        </div>
      )}
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}
      {unacceptedDupGroups.length > 0 && (
        <div className="err" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div>
            <b>Warning: {unacceptedDupGroups.length} duplicate phone number(s) on {checkDate}:</b>{" "}
            {unacceptedDupGroups.slice(0, 5).map((g) => `${g.phone10} (${g.orders.map((o) => o.invoiceNo).join(", ")})`).join(" | ")}
            {unacceptedDupGroups.length > 5 ? ` (+${unacceptedDupGroups.length - 5} more)` : ""}
          </div>
          <small>Click <b>Same-day duplicate</b> or <b>Find Duplicates</b> below to compare.</small>
        </div>
      )}

      <div className="tabs">
        <Link href={buildTabHref()} className={`tab ${!status ? "active" : ""}`}>All ({totalCount})</Link>
        {(brand || blankCount > 0 || status === "BLANK") && (
          <Link href={buildTabHref("BLANK")} className={`tab ${status === "BLANK" ? "active" : ""}`}>
            Blank / Website ({blankCount})
          </Link>
        )}
        {ALL_STATUSES.filter((st) => ORDER_STATUSES.includes(st) || (countMap.get(st) ?? 0) > 0 || status === st).map((st) => (
          <Link key={st} href={buildTabHref(st)} className={`tab ${status === st ? "active" : ""}`}>
            {st} ({countMap.get(st) ?? 0})
          </Link>
        ))}
      </div>

      <div className="toolbar">
        <Link className="btn" href={brand ? `/sales/new?pageName=${encodeURIComponent(brand)}` : "/sales/new"}>+ New Order</Link>
        <Link className={`btn ${isTodayFilter ? "" : "secondary"}`} href={`/sales?from=${todayStr}&to=${todayStr}${brand ? `&brand=${encodeURIComponent(brand)}` : ""}`}>
          Today&apos;s Bills
        </Link>
        <form action={syncAllPathaoStatuses} style={{ margin: 0 }}>
          <input type="hidden" name="returnTo" value="/sales" />
          <button className="btn secondary" title="Ask Pathao for the current status of every open Pathao order (up to 60)">Sync Pathao statuses</button>
        </form>
        <form action={backfillCodChargesAction} style={{ margin: 0 }}>
          <input type="hidden" name="returnTo" value="/sales" />
          <button className="btn secondary" title="Fill the COD Charge column for existing Pathao orders">Fill COD charges</button>
        </form>
        <DuplicatesModalClient checkDate={checkDate} groups={dupGroups} acceptAction={acceptDuplicate} deleteAction={deleteOrder} />
        <form className="toolbar" style={{ marginBottom: 0 }}>
          {status && <input type="hidden" name="status" value={status} />}
          {brand && <input type="hidden" name="brand" value={brand} />}
          {courier && <input type="hidden" name="courier" value={courier} />}
          {moderator && <input type="hidden" name="moderator" value={moderator} />}
          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>
            Bill From <input type="date" name="from" defaultValue={from} />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>
            Bill To <input type="date" name="to" defaultValue={to} />
          </label>
          <select name="printStatus" defaultValue={printStatus ?? ""}>
            <option value="">Print Status: All</option>
            <option value="unprinted">Print (Not Printed)</option>
            <option value="printed">Printed</option>
          </select>
          <input name="q" placeholder="Search invoice, name, phone..." defaultValue={q} />
          <button className="btn secondary">Filter</button>
          {(from || to || printStatus || q || status || moderator) && (
            <Link href={brand ? `/sales?brand=${encodeURIComponent(brand)}` : "/sales"} className="btn danger">Reset</Link>
          )}
        </form>
      </div>

      {/* Moderator / Source Order Count by Date or Date Range */}
      {moderatorStats.length > 0 && (
        <div className="royal-bar" style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--teal-dark)" }}>
              Moderator Order Count <span className="badge info" style={{ marginLeft: 4 }}>{rangeLabel}</span>
              {moderator && (
                <Link href={buildTabHref(status, null)} className="link" style={{ marginLeft: 8, fontSize: 11.5 }}>
                  Clear moderator filter ({moderator}) ×
                </Link>
              )}
            </div>
            <small style={{ color: "var(--muted)" }}>Use From / To dates above to count by date or date range · Click a name to filter</small>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {moderatorStats.map((m) => {
              const active = moderator === m.name;
              return (
                <Link
                  key={m.name}
                  href={buildTabHref(status, active ? null : m.name)}
                  className={`tab ${active ? "active" : ""}`}
                  style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                  title={`Pending Review: ${m.pendingReview} | Sent to Sheet: ${m.sentToSheet} | Total Value: ৳${fmt(m.amount)}`}
                >
                  <b>{m.name}:</b> {m.total}
                  {m.pendingReview > 0 && (
                    <span className="badge warn" style={{ padding: "0 5px", fontSize: 10 }}>
                      {m.pendingReview} new
                    </span>
                  )}
                  <span style={{ opacity: 0.75, fontSize: 10.5 }}>(৳{fmt(m.amount)})</span>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      <SalesTableClient
        rows={clientRows}
        bulkAction={bulkOrderAction}
        inlineStatusAction={setOrderStatus}
        markPrintedAction={markPrinted}
        resendPathaoAction={sendToPathao}
        deleteAction={deleteOrder}
        targetPageName={brand ?? ""}
        returnTo={returnToHref}
        readOnlyStatus={true}
      />
    </>
  );
}
