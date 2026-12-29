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
import { getDefaultBrand, getSettingsMap } from "@/lib/settings";
import { USD_RATE_KEY } from "@/lib/ad-money";
import { getCampaignRates } from "@/lib/campaign-rates";
import { fmt } from "@/lib/util";
import { getCostMap } from "@/lib/order-costs";
import { dayOf, type DateBasis } from "@/lib/bill-day";
import { computeProfit } from "@/lib/profit";
import CampaignByPage from "@/components/CampaignByPage";
import { toneOf } from "@/lib/status-tones";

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
  const usdRate = Number((await getSettingsMap())[USD_RATE_KEY]) || 0;
  const usdRates = await getCampaignRates();
  const ads = campaignRows.map((c) => ({ ...c, rate: usdRates.get(c.id) ?? usdRate }));
  const adMonth = ads.filter((c) => c.date.startsWith(month));
  const adPeriod = ads.filter((c) => c.date >= from && c.date <= reportDate);

  const statusCount = (name: string) => Number(statusRows.find((r) => r.s === name)?.c ?? 0);
  const shortStock = stockLines.filter((l) => l.remaining < 0).length;
  const taka = (n: number) => `${n < 0 ? "−" : ""}৳ ${fmt(Math.abs(n))}`;
  const accent = (a: string) => ({ "--a": a }) as React.CSSProperties;
  const PAGE_COLORS = ["#4f46e5", "#db2777", "#059669", "#d97706", "#0891b2", "#7c3aed", "#dc2626", "#65a30d"];
  // By name, so a page keeps its colour whatever its sales are.
  const pageNames = brandRows.map((r) => r.p || "Unassigned").sort();

  return (
    <>
      <div className="dash-head dash-banner noprint">
        <h2>Dashboard <small>{period} · by {basisLabel}</small></h2>
        <div className="om-switch" role="group" aria-label="Count orders by">
          {(["bill", "order"] as const).map((b) => (
            <Link key={b} href={`/?from=${from}&to=${reportDate}&by=${b}`} className={basis === b ? "on" : ""} aria-current={basis === b ? "true" : undefined}>
              By {b} date
            </Link>
          ))}
        </div>
        <PeriodFilter base="/" from={from} to={reportDate} extra={basis === "order" ? { by: "order" } : {}}><PrintButton /></PeriodFilter>
      </div>

      {showCost && <div className="dash-kpis noprint">
        <Kpi icon={dayProfit.net >= 0 ? "📈" : "📉"} label={`Net ${dayProfit.net >= 0 ? "profit" : "loss"} · ${period}`} value={taka(dayProfit.net)} tone={dayProfit.net >= 0 ? "good" : "bad"} hint={`Sold ${taka(dayProfit.sales)} · ${dayProfit.rows.length} order(s)`} />
        <Kpi icon={monthProfit.net >= 0 ? "🏆" : "⚠️"} label={`Net ${monthProfit.net >= 0 ? "profit" : "loss"} · ${month}`} value={taka(monthProfit.net)} tone={monthProfit.net >= 0 ? "good" : "bad"} hint={monthProfit.missingSkus.length > 0 ? `${monthProfit.missingSkus.length} SKU(s) have no cost` : `Sold ${taka(monthProfit.sales)}`} />
      </div>}
      <div className="dash-kpis noprint">
        <Kpi accent="#4f46e5" icon="🛍️" label={`Sales · ${month}`} value={taka(Number(salesRow[0].t))} hint={`${salesRow[0].c} orders`} />
        <Kpi accent="#0891b2" icon="💰" label="Receivable this month" value={taka(Number(salesRow[0].t) - Number(salesRow[0].paid))} />
        <Kpi accent="#d97706" icon="🧾" label="Expenses this month" value={taka(Number(expRow[0].t))} />
        {showCost && <Kpi accent="#7c3aed" icon="📦" label="Stock value (at cost)" value={taka(stockValue)} hint={shortStock > 0 ? `${shortStock} item(s) below zero, not counted` : undefined} />}
        <Kpi accent="#db2777" icon="🚚" label="Owed on purchase orders" value={taka(poOwed)} />
        <Kpi accent="#dc2626" icon="🪡" label="Owed to production suppliers" value={taka(Number(ledgerRow[0].due))} />
      </div>

      <Attention items={[
        { label: "Ready to Bill", count: statusCount("Ready to Bill"), href: "/sales?status=Ready+to+Bill" },
        { label: "Billed, not sent", count: statusCount("Billed"), href: "/courier/dispatch?courier=Pathao" },
        { label: "Pickup failed", count: statusCount("Pickup Failed"), href: "/sales?status=Pickup+Failed" },
        { label: "On hold", count: statusCount("Hold"), href: "/sales?status=Hold" },
        { label: "Exchanges", count: statusCount("Exchange"), href: "/tasks" },
        { label: "Website pending", count: statusCount(""), href: "/sheet-edit?tab=orders" },
        { label: "Items to reorder", count: low.length, href: "/inventory" },
      ]} />

      <div className="dash-cols noprint">
        <div className="card dash-sec" style={accent("#4f46e5")}>
          <h3>📊 Order value, last 14 days</h3>
          <SalesTrend days={trend} />
        </div>
        <div className="card dash-sec" style={accent("#0891b2")}>
          <h3>🚦 Orders by status</h3>
          <BarList empty="No orders yet." rows={[...statusRows].sort((x, y) => Number(y.c) - Number(x.c)).map((r) => ({ label: r.s || "Website Pending", value: Number(r.c), text: String(r.c), color: toneOf(r.s)[0], href: r.s ? `/sales?status=${encodeURIComponent(r.s)}` : undefined }))} />
        </div>
      </div>

      {showCost && <div className="dash-cols noprint">
        <div className="card dash-sec" style={accent("#059669")}>
          <h3>🧮 Profit calculation · {period}</h3>
          <ProfitBreakdown p={dayProfit} />
        </div>
        <div className="card dash-sec" style={accent("#0d9488")}>
          <h3>🗓️ Profit calculation · {month}</h3>
          <ProfitBreakdown p={monthProfit} />
        </div>
      </div>}

      <div className="dash-cols noprint">
        {showCost && <div className="card dash-sec" style={accent("#db2777")}>
          <h3>📣 Facebook campaigns by page · {month} <Link href="/campaigns">Manage →</Link></h3>
          {adMonth.length > 0 || adPeriod.length > 0
            ? <CampaignByPage rows={adMonth} period={{ label: from === reportDate ? from.slice(5) : "period", rows: adPeriod }} />
            : <p style={{ color: "var(--muted)" }}>No campaigns entered for {month}.</p>}
        </div>}
        <div className="card dash-sec" style={accent("#7c3aed")}>
          <h3>🏷️ Sales by page · {month}</h3>
          <BarList empty="No orders this month." rows={[...brandRows].sort((x, y) => Number(y.t) - Number(x.t)).map((r) => ({ label: r.p || "Unassigned", value: Number(r.t), text: `${taka(Number(r.t))} · ${r.c}`, color: PAGE_COLORS[pageNames.indexOf(r.p || "Unassigned") % PAGE_COLORS.length] }))} />
        </div>
      </div>

      {showCost && <div className="noprint dash-wrap" style={accent("#d97706")}>
        <PathaoBreakdown day={pathaoPeriod} month={pathaoMonth} dayLabel={period} monthLabel={month} costs={costs} />
      </div>}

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

      {showCost && <div className="dash-wrap" style={accent("#7c3aed")}><StockBreakdown lines={stockLines} /></div>}

      <div className="card noprint dash-sec" style={accent("#dc2626")}>
        <h3>🔁 Reorder needed ({low.length})</h3>
        <table><thead><tr><th>SKU</th><th>Name</th><th>Size</th><th>Remaining</th><th>Level</th></tr></thead>
          <tbody>{low.slice(0, 20).map((i) => (
            <tr key={i.id}><td>{i.sku}</td><td>{i.name}</td><td>{i.size}</td><td>{fmt(stock.get(i.id)?.remaining ?? 0)}</td><td>{i.reorderLevel}</td></tr>
          ))}</tbody></table>
      </div>
    </>
  );
}
