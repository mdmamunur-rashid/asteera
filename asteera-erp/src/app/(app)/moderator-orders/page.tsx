import Link from "next/link";
import { inArray, and, desc, eq, gte, like, lte, or, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import ModeratorOrdersClient from "@/components/ModeratorOrdersClient";
import { canViewAllOrders, extractAllowedPages, getAllowedPages, getSession, resolvePermissions } from "@/lib/auth";
import { getBrandings } from "@/lib/settings";
import { fmt } from "@/lib/util";
import { deleteOrder } from "../sales/actions";
import { sendModeratorOrdersToSheet, updateModeratorOrder } from "./actions";

export const dynamic = "force-dynamic";

export default async function ModeratorOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ moderator?: string; brand?: string; from?: string; to?: string; q?: string; ok?: string; error?: string }>;
}) {
  const [{ moderator, brand, from: rawFrom, to: rawTo, q, ok, error }, brands, s] = await Promise.all([
    searchParams,
    getBrandings(),
    getSession(),
  ]);

  const [dbUser] = s ? await db.select().from(schema.users).where(eq(schema.users.id, s.uid)).limit(1) : [];
  const liveSession = s && dbUser
    ? { uid: dbUser.id, name: dbUser.name, role: dbUser.role, permissions: resolvePermissions(dbUser.role, dbUser.permissions) }
    : s;

  const canSeeAll = canViewAllOrders(liveSession);
  const restrictOwner = !canSeeAll && liveSession ? liveSession.name : "";

  const from = rawFrom && /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : "";
  const to = rawTo && /^\d{4}-\d{2}-\d{2}$/.test(rawTo) ? rawTo : "";
  const term = q ? `%${q}%` : null;

  const allBrands = Array.from(new Set([...brands.map((b) => b.name), "Asteera", "Hayabin"])).filter((b) => {
    const k = b.trim().toLowerCase();
    return k !== "website" && k !== "aroni world";
  });
  const brandNames = getAllowedPages(liveSession, allBrands);
  const pageLimit = liveSession?.role?.toLowerCase() === "moderator" && !restrictOwner ? extractAllowedPages(liveSession.permissions) : [];

  // Scope for moderator counts (includes ALL orders submitted by moderators in date range so admin can count per moderator!)
  const countScope: SQL[] = [];
  if (from) countScope.push(gte(schema.orders.date, from));
  if (to) countScope.push(lte(schema.orders.date, to));
  if (brand) countScope.push(eq(schema.orders.pageName, brand));
  if (restrictOwner) countScope.push(eq(schema.orders.initiateBy, restrictOwner));

  if (pageLimit.length > 0) countScope.push(inArray(schema.orders.pageName, pageLimit));

  // Scope for pending orders waiting in "Orders from Moderator" (status = 'New')
  const listScope: SQL[] = [eq(schema.orders.status, "New")];
  if (from) listScope.push(gte(schema.orders.date, from));
  if (to) listScope.push(lte(schema.orders.date, to));
  if (brand) listScope.push(eq(schema.orders.pageName, brand));
  if (restrictOwner) listScope.push(eq(schema.orders.initiateBy, restrictOwner));
  else if (moderator) listScope.push(eq(schema.orders.initiateBy, moderator));
  if (pageLimit.length > 0) listScope.push(inArray(schema.orders.pageName, pageLimit));
  if (term) {
    listScope.push(or(like(schema.orders.customerName, term), like(schema.orders.phone, term), like(schema.orders.productSku, term))!);
  }

  const [pendingRows, allRangeRows] = await Promise.all([
    db.select().from(schema.orders).where(and(...listScope)).orderBy(desc(schema.orders.id)).limit(300),
    db.select({
      initiateBy: schema.orders.initiateBy,
      status: schema.orders.status,
      total: schema.orders.total,
    }).from(schema.orders).where(countScope.length ? and(...countScope) : undefined),
  ]);

  const modMap = new Map<string, { name: string; total: number; pending: number; amount: number }>();
  for (const r of allRangeRows) {
    const key = (r.initiateBy || "").trim();
    if (!key || key.toLowerCase() === "website") continue;
    const cur = modMap.get(key) ?? { name: key, total: 0, pending: 0, amount: 0 };
    cur.total += 1;
    if (r.status === "New") cur.pending += 1;
    cur.amount += Number(r.total) || 0;
    modMap.set(key, cur);
  }
  const modStats = Array.from(modMap.values()).sort((a, b) => b.pending - a.pending || b.total - a.total);

  const buildHref = (opts: { moderator?: string | null; brand?: string | null }) => {
    const p = new URLSearchParams();
    const nextMod = opts.moderator === undefined ? moderator : opts.moderator;
    const nextBrand = opts.brand === undefined ? brand : opts.brand;
    if (nextMod) p.set("moderator", nextMod);
    if (nextBrand) p.set("brand", nextBrand);
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    if (q) p.set("q", q);
    const qs = p.toString();
    return qs ? `/moderator-orders?${qs}` : "/moderator-orders";
  };

  const returnTo = buildHref({});
  const rangeLabel = from && to ? `${from} to ${to}` : from ? `From ${from}` : to ? `Up to ${to}` : "All Dates";

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        <h2 style={{ margin: 0 }}>
          Orders from Moderator
          {restrictOwner && <span className="badge info" style={{ fontSize: 11.5 }}>My Submitted Orders ({restrictOwner})</span>}
        </h2>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <Link href="/sales/new" className="btn">+ New Order (POS)</Link>
          {canSeeAll && <Link href="/sheet-edit?tab=orders" className="btn secondary">Open Order Sheet →</Link>}
        </div>
      </div>

      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      {/* Brand / Page Filter Tabs */}
      <div className="tabs">
        <Link href={buildHref({ brand: null })} className={`tab ${!brand ? "active" : ""}`}>All Pages</Link>
        {brandNames.map((b) => (
          <Link key={b} href={buildHref({ brand: b })} className={`tab ${brand === b ? "active" : ""}`}>
            {b}
          </Link>
        ))}
      </div>

      {/* Date Range & Search Filter */}
      <form className="toolbar">
        {moderator && <input type="hidden" name="moderator" value={moderator} />}
        {brand && <input type="hidden" name="brand" value={brand} />}
        <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>
          From <input type="date" name="from" defaultValue={from} />
        </label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>
          To <input type="date" name="to" defaultValue={to} />
        </label>
        <input name="q" placeholder="Search name, phone, SKU..." defaultValue={q} />
        <button className="btn secondary">Filter</button>
        {(from || to || q || moderator || brand) && (
          <Link href="/moderator-orders" className="btn danger">Reset</Link>
        )}
      </form>

      {/* Moderator Name Filter & Count Bar (Admin sees all moderators; Moderator sees only own) */}
      {modStats.length > 0 && (
        <div className="royal-bar" style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--teal-dark)" }}>
              Moderator Filter &amp; Order Count <span className="badge info" style={{ marginLeft: 4 }}>{rangeLabel}</span>
            </div>
            <small style={{ color: "var(--muted)" }}>Pending orders waiting for Sheet / Total submitted in range</small>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {canSeeAll && (
              <Link href={buildHref({ moderator: null })} className={`tab ${!moderator ? "active" : ""}`}>
                All Moderators ({pendingRows.length} pending)
              </Link>
            )}
            {modStats.map((m) => {
              const active = moderator === m.name;
              return (
                <Link
                  key={m.name}
                  href={canSeeAll ? buildHref({ moderator: active ? null : m.name }) : returnTo}
                  className={`tab ${active || !canSeeAll ? "active" : ""}`}
                  style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                >
                  <b>{m.name}:</b> {m.pending} pending · {m.total} total <span style={{ opacity: 0.75 }}>(৳{fmt(m.amount)})</span>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      <ModeratorOrdersClient
        rows={pendingRows.map((r) => ({
          id: r.id,
          date: r.date,
          pageName: r.pageName,
          initiateBy: r.initiateBy,
          customerName: r.customerName,
          phone: r.phone,
          address: r.address,
          district: r.district,
          productSku: r.productSku,
          productNameList: r.productNameList,
          productQty: r.productQty,
          size: r.size,
          total: r.total,
          paid: r.paid,
          deliveryCharge: r.deliveryCharge,
          paymentMode: r.paymentMode,
          note: r.note,
          courierName: r.courier,
          status: r.status,
        }))}
        canSendToSheet={canSeeAll}
        sendAction={sendModeratorOrdersToSheet}
        deleteAction={deleteOrder}
        returnTo={returnTo}
        updateAction={updateModeratorOrder}
        pages={brandNames}
      />
    </>
  );
}
