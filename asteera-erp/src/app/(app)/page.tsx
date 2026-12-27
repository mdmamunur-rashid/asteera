import Link from "next/link";
import { redirect } from "next/navigation";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import PrintButton from "@/components/PrintButton";
import PeriodFilter from "@/components/PeriodFilter";
import { Attention, BarList, Kpi, SalesTrend } from "@/components/DashboardWidgets";
import { PathaoBreakdown, ProfitBreakdown, StockBreakdown } from "@/components/DashboardBreakdown";
import { canAccess, canSeeCost, getDefaultLandingRoute, getSession, resolvePermissions } from "@/lib/auth";
import { getStockMap } from "@/lib/queries";
import { getDefaultBrand } from "@/lib/settings";
import { fmt } from "@/lib/util";
import { getCostMap } from "@/lib/order-costs";
import { dayOf, type DateBasis } from "@/lib/bill-day";
import { computeProfit } from "@/lib/profit";

export const dynamic = "force-dynamic";

function bdToday(): string {
  return new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ date?: string; from?: string; to?: string; by?: string }> }) {
  const s = await getSession();
  const [dbUser] = s ? await db.select().from(schema.users).where(eq(schema.users.id, s.uid)).limit(1) : [];
  const liveSession = s && dbUser
    ? { uid: dbUser.id, name: dbUser.name, role: dbUser.role, permissions: resolvePermissions(dbUser.role, dbUser.permissions) }
    : s;
  if (!canAccess(liveSession, "dashboard")) {
    const target = getDefaultLandingRoute(liveSession);
    redirect(target === "/" ? "/profile" : target);
  }

  const showCost = canSeeCost(liveSession);

  // One day (?date=) or a range (?from=&to=).
  const params = await searchParams;
  const valid = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
  const first = valid(params.from) || valid(params.date) || valid(params.to) || bdToday();
  const last = valid(params.to) || valid(params.date) || valid(params.from) || bdToday();
  const [from, reportDate] = first <= last ? [first, last] : [last, first];
  const period = from === reportDate ? reportDate : `${from} to ${reportDate}`;
  const month = reportDate.slice(0, 7);
  // Which date an order counts on: its bill date (default) or its order date.
  const basis: DateBasis = params.by === "order" ? "order" : "bill";
  const basisLabel = basis === "order" ? "order date" : "bill date";
  const day = dayOf(basis);

  const [brand, items, stock, salesRow, poRow, poPaid, expRow, ledgerRow, statusRows, brandRows] = await Promise.all([
    getDefaultBrand(),
    db.select().from(schema.items),
    getStockMap(),
    db.select({ t: sql<number>`COALESCE(SUM(${schema.orders.total}),0)`, c: sql<number>`COUNT(*)`, paid: sql<number>`COALESCE(SUM(${schema.orders.paid}),0)` })
      .from(schema.orders).where(sql`LEFT(${day}, 7) = ${month} AND ${schema.orders.status} NOT IN ('Cancelled','New')`),
    db.select({ cost: sql<number>`COALESCE(SUM(${schema.purchaseLines.qty}*${schema.purchaseLines.unitCost}),0)` }).from(schema.purchaseLines),
    db.select({ p: sql<number>`COALESCE(SUM(${schema.purchaseOrders.paid}),0)` }).from(schema.purchaseOrders),
    db.select({ t: sql<number>`COALESCE(SUM(${schema.expenses.amount}),0)` }).from(schema.expenses).where(sql`TO_CHAR(${schema.expenses.date}, 'YYYY-MM') = ${month}`),
    db.select({ due: sql<number>`COALESCE(SUM(${schema.ledgerEntries.totalDue}-${schema.ledgerEntries.amountPaid}),0)` }).from(schema.ledgerEntries),
    db.select({ s: schema.orders.status, c: sql<number>`COUNT(*)` }).from(schema.orders).groupBy(schema.orders.status),
    db.select({ p: schema.orders.pageName, c: sql<number>`COUNT(*)`, t: sql<number>`COALESCE(SUM(${schema.orders.total}),0)` })
      .from(schema.orders).where(sql`LEFT(${day}, 7) = ${month} AND ${schema.orders.status} NOT IN ('Cancelled')`)
      .groupBy(schema.orders.pageName),
  ]);

  const stockValue = items.reduce((s, i) => s + Math.max(0, stock.get(i.id)?.remaining ?? 0) * i.purchasePrice, 0); // only what is on the shelf
  const low = items.filter((i) => (stock.get(i.id)?.remaining ?? 0) <= i.reorderLevel);
  const poOwed = Number(poRow[0].cost) - Number(poPaid[0].p);

  const monthEnd = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const [dayProfit, monthProfit, costs] = await Promise.all([computeProfit(from, reportDate, basis), computeProfit(`${month}-01`, monthEnd, basis), getCostMap()]);

  const pathaoMonth = await db
    .select({ id: schema.orders.id, date: day, invoiceNo: schema.orders.invoiceNo, queryNo: schema.orders.queryNo, status: schema.orders.status, courierPaid: schema.orders.courierPaid, deliveryCharge: schema.orders.deliveryCharge })
    .from(schema.orders)
    .where(sql`LEFT(${day}, 7) = ${month} AND ${schema.orders.courier} = 'Pathao' AND ${schema.orders.status} NOT IN ('Cancelled','New')`);
  const pathaoPeriod = await db
    .select({ id: schema.orders.id, date: day, invoiceNo: schema.orders.invoiceNo, queryNo: schema.orders.queryNo, status: schema.orders.status, courierPaid: schema.orders.courierPaid, deliveryCharge: schema.orders.deliveryCharge })
    .from(schema.orders)
    .where(sql`${day} >= ${from} AND ${day} <= ${reportDate} AND ${schema.orders.courier} = 'Pathao' AND ${schema.orders.status} NOT IN ('Cancelled','New')`);
  const stockLines = items.map((i) => ({
    id: i.id, sku: i.sku, name: i.name, size: i.size, price: i.purchasePrice,
    purchased: stock.get(i.id)?.purchased ?? 0, sold: stock.get(i.id)?.sold ?? 0, remaining: stock.get(i.id)?.remaining ?? 0,
  }));

  // Order value of each of the 14 days ending on the report date.
  const trendDates = Array.from({ length: 14 }, (_, i) => new Date(Date.parse(`${reportDate}T00:00:00Z`) - (13 - i) * 86_400_000).toISOString().slice(0, 10));
  const trendRows = await db
    .select({ date: day, total: sql<number>`COALESCE(SUM(${schema.orders.total}),0)`, orders: sql<number>`COUNT(*)` })
    .from(schema.orders)
    .where(sql`${day} >= ${trendDates[0]} AND ${day} <= ${reportDate} AND ${schema.orders.status} NOT IN ('Cancelled','New')`)
    .groupBy(sql`1`);
  const trendMap = new Map(trendRows.map((r) => [String(r.date), r]));
  const trend = trendDates.map((date) => ({ date, total: Number(trendMap.get(date)?.total ?? 0), orders: Number(trendMap.get(date)?.orders ?? 0) }));

  // Facebook campaigns entered for the selected period and month (their own entry date).
  const campaignRows = showCost
    ? await db.select().from(schema.campaigns).where(and(gte(schema.campaigns.date, from < `${month}-01` ? from : `${month}-01`), lte(schema.campaigns.date, monthEnd)))
    : [];
  const adTotals = [
    { label: period, list: campaignRows.filter((c) => c.date >= from && c.date <= reportDate) },
    { label: month, list: campaignRows.filter((c) => c.date.startsWith(month)) },
  ].map(({ label, list }) => ({
    label,
    spend: list.reduce((s, c) => s + Number(c.spend), 0),
    orders: list.reduce((s, c) => s + Number(c.ordersCount), 0),
    revenue: list.reduce((s, c) => s + Number(c.revenue), 0),
  }));
  const topCampaigns = campaignRows.filter((c) => c.date.startsWith(month)).sort((a, b) => Number(b.spend) - Number(a.spend)).slice(0, 5);
  const roas = (revenue: number, spend: number) => (spend > 0 ? `${(revenue / spend).toFixed(2)}x` : "—");

  const statusCount = (name: string) => Number(statusRows.find((r) => r.s === name)?.c ?? 0);
  const shortStock = stockLines.filter((l) => l.remaining < 0).length;
  const taka = (n: number) => `${n < 0 ? "−" : ""}৳ ${fmt(Math.abs(n))}`;

  return (
    <>
      <div className="dash-head noprint">
        <h2>Dashboard</h2>
        <div className="om-switch" role="group" aria-label="Count orders by">
          {(["bill", "order"] as const).map((b) => (
            <Link key={b} href={`/?from=${from}&to=${reportDate}&by=${b}`} className={basis === b ? "on" : ""} aria-current={basis === b ? "true" : undefined}>
              By {b} date
            </Link>
          ))}
        </div>
        <PeriodFilter base="/" from={from} to={reportDate} extra={basis === "order" ? { by: "order" } : {}}><PrintButton /></PeriodFilter>
      </div>

      <div className="dash-kpis noprint">
        {showCost && <Kpi label={`Net ${dayProfit.net >= 0 ? "profit" : "loss"} · ${period}`} value={taka(dayProfit.net)} tone={dayProfit.net >= 0 ? "good" : "bad"} hint={`Sold ${taka(dayProfit.sales)} · ${dayProfit.rows.length} order(s)`} />}
        {showCost && <Kpi label={`Net ${monthProfit.net >= 0 ? "profit" : "loss"} · ${month}`} value={taka(monthProfit.net)} tone={monthProfit.net >= 0 ? "good" : "bad"} hint={monthProfit.missingSkus.length > 0 ? `${monthProfit.missingSkus.length} SKU(s) have no cost` : `Sold ${taka(monthProfit.sales)}`} />}
        <Kpi label={`Sales · ${month}`} value={taka(Number(salesRow[0].t))} hint={`${salesRow[0].c} orders`} />
        <Kpi label="Receivable this month" value={taka(Number(salesRow[0].t) - Number(salesRow[0].paid))} />
        <Kpi label="Expenses this month" value={taka(Number(expRow[0].t))} />
      </div>
      <div className="dash-kpis noprint">
        {showCost && <Kpi label="Stock value (at cost)" value={taka(stockValue)} hint={shortStock > 0 ? `${shortStock} item(s) below zero, not counted` : undefined} />}
        <Kpi label="Owed on purchase orders" value={taka(poOwed)} />
        <Kpi label="Owed to production suppliers" value={taka(Number(ledgerRow[0].due))} />
      </div>

      <Attention items={[
        { label: "Ready to Bill", count: statusCount("Ready to Bill"), href: "/sales?status=Ready+to+Bill" },
        { label: "Billed, not sent", count: statusCount("Billed"), href: "/courier/dispatch?courier=Pathao" },
        { label: "Pickup failed / Hold", count: statusCount("Hold"), href: "/sales?status=Hold" },
        { label: "Exchanges", count: statusCount("Exchange"), href: "/tasks" },
        { label: "Website pending", count: statusCount(""), href: "/sheet-edit?tab=orders" },
        { label: "Items to reorder", count: low.length, href: "/inventory" },
      ]} />

      <div className="dash-cols noprint">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Order value, last 14 days</h3>
          <SalesTrend days={trend} />
        </div>
        {showCost && <div className="card">
          <h3 style={{ marginTop: 0 }}>Profit calculation · {period} · by {basisLabel}</h3>
          <ProfitBreakdown p={dayProfit} />
        </div>}
        {showCost && <div className="card">
          <h3 style={{ marginTop: 0 }}>Profit calculation · {month} · by {basisLabel}</h3>
          <ProfitBreakdown p={monthProfit} />
        </div>}
      </div>

      {showCost && <div className="card noprint" style={{ overflowX: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <h3 style={{ marginTop: 0 }}>Facebook campaigns</h3>
          <Link href="/campaigns">Manage campaigns →</Link>
        </div>
        <table>
          <thead><tr><th>Period</th><th>Ad spend</th><th>Orders</th><th>Revenue</th><th>ROAS</th><th>Cost per order</th></tr></thead>
          <tbody>{adTotals.map((t) => (
            <tr key={t.label}><td><b>{t.label}</b></td><td>{taka(t.spend)}</td><td>{t.orders}</td><td>{taka(t.revenue)}</td><td><b>{roas(t.revenue, t.spend)}</b></td><td>{t.orders > 0 ? taka(Math.round(t.spend / t.orders)) : "—"}</td></tr>
          ))}</tbody>
        </table>
        {topCampaigns.length > 0 ? (
          <>
            <h4 style={{ margin: "12px 0 4px" }}>Biggest spend in {month}</h4>
            <table>
              <thead><tr><th>Campaign</th><th>Page</th><th>Ad spend</th><th>Orders</th><th>Revenue</th><th>ROAS</th></tr></thead>
              <tbody>{topCampaigns.map((c) => (
                <tr key={c.id}><td>{c.name}</td><td>{c.brand || "—"}</td><td>{taka(Number(c.spend))}</td><td>{c.ordersCount}</td><td>{taka(Number(c.revenue))}</td><td><b>{roas(Number(c.revenue), Number(c.spend))}</b></td></tr>
              ))}</tbody>
            </table>
          </>
        ) : <p style={{ color: "var(--muted)" }}>No campaigns entered for {month}.</p>}
      </div>}

      <div className="noprint">
        <PathaoBreakdown day={pathaoPeriod} month={pathaoMonth} dayLabel={period} monthLabel={month} costs={costs} />
      </div>

      <div className="dash-cols noprint">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Orders by status</h3>
          <BarList empty="No orders yet." rows={[...statusRows].sort((x, y) => Number(y.c) - Number(x.c)).map((r) => ({ label: r.s || "Website Pending", value: Number(r.c), text: String(r.c), href: r.s ? `/sales?status=${encodeURIComponent(r.s)}` : undefined }))} />
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Sales by page · {month}</h3>
          <BarList empty="No orders this month." rows={[...brandRows].sort((x, y) => Number(y.t) - Number(x.t)).map((r) => ({ label: r.p || "Unassigned", value: Number(r.t), text: `${taka(Number(r.t))} · ${r.c}` }))} />
        </div>
      </div>

      {/* Daily order-by-order Profit / Loss (printable) */}
      {showCost && <div className="card" style={{ overflowX: "auto" }}>
        <h3 style={{ margin: 0, color: "var(--teal)" }}>{brand.name} — Profit &amp; Loss Report</h3>
        <small style={{ color: "var(--muted)" }}>Period: <b>{period}</b> · counted by {basisLabel}, order by order, expenses taken off the total</small>
        <table className="invoice-table" style={{ marginTop: 10 }}>
          <thead>
            <tr><th>Order</th><th>Products</th><th>Status</th><th>Sold (৳)</th><th>Product cost (৳)</th><th>Courier (৳)</th><th>Extra return (৳)</th><th>Profit (৳)</th></tr>
          </thead>
          <tbody>
            {dayProfit.rows.map((r) => (
              <tr key={r.id}>
                <td><b>{r.ref}</b><br /><small>{r.date}</small></td>
                <td>{r.skus || "—"}{r.missing && <> <span className="badge warn">no cost</span></>}</td>
                <td>{r.status}</td>
                <td>{fmt(r.sales)}</td>
                <td>{fmt(r.product)}</td>
                <td>{fmt(r.courier)}</td>
                <td>{fmt(r.returnExtra)}</td>
                <td><span className={`badge ${r.profit >= 0 ? "ok" : "bad"}`}>{taka(r.profit)}</span></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3} align="right"><b>Totals</b></td>
              <td><b>{fmt(dayProfit.sales)}</b></td>
              <td><b>{fmt(dayProfit.product)}</b></td>
              <td><b>{fmt(dayProfit.courier)}</b></td>
              <td><b>{fmt(dayProfit.returnExtra)}</b></td>
              <td><b>{taka(dayProfit.net + dayProfit.expenses)}</b></td>
            </tr>
            <tr>
              <td colSpan={7} align="right">Less expenses ({taka(dayProfit.expenses)}) — Net</td>
              <td><span className={`badge ${dayProfit.net >= 0 ? "ok" : "bad"}`}>{taka(dayProfit.net)}</span></td>
            </tr>
          </tfoot>
        </table>
        {dayProfit.rows.length === 0 && <p style={{ color: "var(--muted)" }}>No orders in {period}. Pick another date above.</p>}
      </div>}

      {showCost && <StockBreakdown lines={stockLines} />}

      <div className="card noprint">
        <h3>Reorder needed ({low.length})</h3>
        <table><thead><tr><th>SKU</th><th>Name</th><th>Size</th><th>Remaining</th><th>Level</th></tr></thead>
          <tbody>{low.slice(0, 20).map((i) => (
            <tr key={i.id}><td>{i.sku}</td><td>{i.name}</td><td>{i.size}</td><td>{fmt(stock.get(i.id)?.remaining ?? 0)}</td><td>{i.reorderLevel}</td></tr>
          ))}</tbody></table>
      </div>
    </>
  );
}
