import { redirect } from "next/navigation";
import { and, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import PrintButton from "@/components/PrintButton";
import { Attention, BarList, Kpi, SalesTrend } from "@/components/DashboardWidgets";
import { PathaoBreakdown, ProfitBreakdown, StockBreakdown } from "@/components/DashboardBreakdown";
import { canAccess, getDefaultLandingRoute, getSession, resolvePermissions } from "@/lib/auth";
import { getStockMap } from "@/lib/queries";
import { getDefaultBrand } from "@/lib/settings";
import { fmt } from "@/lib/util";
import { getCostMap } from "@/lib/order-costs";
import { courierSpend, notCsvCourierExpense } from "@/lib/courier-spend";

export const dynamic = "force-dynamic";

function bdToday(): string {
  return new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const s = await getSession();
  const [dbUser] = s ? await db.select().from(schema.users).where(eq(schema.users.id, s.uid)).limit(1) : [];
  const liveSession = s && dbUser
    ? { uid: dbUser.id, name: dbUser.name, role: dbUser.role, permissions: resolvePermissions(dbUser.role, dbUser.permissions) }
    : s;
  if (!canAccess(liveSession, "dashboard")) {
    const target = getDefaultLandingRoute(liveSession);
    redirect(target === "/" ? "/profile" : target);
  }

  const { date: dateParam } = await searchParams;
  const reportDate = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : bdToday();
  const month = reportDate.slice(0, 7);

  const [brand, items, stock, salesRow, poRow, poPaid, expRow, ledgerRow, statusRows, brandRows, todayLines, todayExpRow, todayReturns] = await Promise.all([
    getDefaultBrand(),
    db.select().from(schema.items),
    getStockMap(),
    db.select({ t: sql<number>`COALESCE(SUM(${schema.orders.total}),0)`, c: sql<number>`COUNT(*)`, paid: sql<number>`COALESCE(SUM(${schema.orders.paid}),0)` })
      .from(schema.orders).where(sql`TO_CHAR(${schema.orders.date}, 'YYYY-MM') = ${month} AND ${schema.orders.status} NOT IN ('Cancelled','New')`),
    db.select({ cost: sql<number>`COALESCE(SUM(${schema.purchaseLines.qty}*${schema.purchaseLines.unitCost}),0)` }).from(schema.purchaseLines),
    db.select({ p: sql<number>`COALESCE(SUM(${schema.purchaseOrders.paid}),0)` }).from(schema.purchaseOrders),
    db.select({ t: sql<number>`COALESCE(SUM(${schema.expenses.amount}),0)` }).from(schema.expenses).where(sql`TO_CHAR(${schema.expenses.date}, 'YYYY-MM') = ${month}`),
    db.select({ due: sql<number>`COALESCE(SUM(${schema.ledgerEntries.totalDue}-${schema.ledgerEntries.amountPaid}),0)` }).from(schema.ledgerEntries),
    db.select({ s: schema.orders.status, c: sql<number>`COUNT(*)` }).from(schema.orders).groupBy(schema.orders.status),
    db.select({ p: schema.orders.pageName, c: sql<number>`COUNT(*)`, t: sql<number>`COALESCE(SUM(${schema.orders.total}),0)` })
      .from(schema.orders).where(sql`TO_CHAR(${schema.orders.date}, 'YYYY-MM') = ${month} AND ${schema.orders.status} NOT IN ('Cancelled')`)
      .groupBy(schema.orders.pageName),
    db.select({
      itemId: schema.orderLines.itemId,
      qty: schema.orderLines.qty,
      price: schema.orderLines.price,
      status: schema.orders.status,
      returnCost: schema.orders.returnCost,
    })
      .from(schema.orderLines)
      .innerJoin(schema.orders, eq(schema.orders.id, schema.orderLines.orderId))
      .where(and(eq(schema.orders.date, reportDate), ne(schema.orders.status, "Cancelled"), ne(schema.orders.status, "New"))),
    db.select({ t: sql<number>`COALESCE(SUM(${schema.expenses.amount}),0)` }).from(schema.expenses).where(and(eq(schema.expenses.date, reportDate), notCsvCourierExpense)),
    db.select().from(schema.orderReturns).where(sql`TO_CHAR(${schema.orderReturns.createdAt}, 'YYYY-MM-DD') = ${reportDate}`),
  ]);

  const itemMap = new Map(items.map((i) => [i.id, i]));
  const stockValue = items.reduce((s, i) => s + Math.max(0, stock.get(i.id)?.remaining ?? 0) * i.purchasePrice, 0); // only what is on the shelf
  const low = items.filter((i) => (stock.get(i.id)?.remaining ?? 0) <= i.reorderLevel);
  const poOwed = Number(poRow[0].cost) - Number(poPaid[0].p);

  // Aggregate product-wise sales, COGS, and returns for reportDate
  type ProdRow = {
    itemId: number;
    sku: string;
    name: string;
    size: string;
    soldQty: number;
    retCount: number;
    retQty: number;
    salesAmt: number;
    costAmt: number;
  };
  const prodMap = new Map<number, ProdRow>();
  const ensureProd = (itemId: number): ProdRow => {
    let row = prodMap.get(itemId);
    if (!row) {
      const it = itemMap.get(itemId);
      row = {
        itemId,
        sku: it?.sku ?? `#${itemId}`,
        name: it?.name ?? "Unknown Item",
        size: it?.size ?? "",
        soldQty: 0,
        retCount: 0,
        retQty: 0,
        salesAmt: 0,
        costAmt: 0,
      };
      prodMap.set(itemId, row);
    }
    return row;
  };

  for (const l of todayLines) {
    const it = itemMap.get(l.itemId);
    const p = ensureProd(l.itemId);
    p.soldQty += Number(l.qty);
    p.salesAmt += Number(l.qty) * Number(l.price);
    p.costAmt += Number(l.qty) * Number(it?.purchasePrice ?? 0);
  }

  let totalReturnCost = 0;
  let totalReturnCount = todayReturns.length;
  let totalReturnQty = 0;

  for (const ret of todayReturns) {
    totalReturnCost += Number(ret.returnCost);
    try {
      const parsed = JSON.parse(ret.itemsJson) as { itemId?: number; qty?: number }[];
      if (Array.isArray(parsed)) {
        for (const ri of parsed) {
          if (!ri.itemId) continue;
          const p = ensureProd(ri.itemId);
          p.retCount += 1;
          p.retQty += Number(ri.qty ?? 0);
          totalReturnQty += Number(ri.qty ?? 0);
        }
      }
    } catch { /* ignore malformed json */ }
  }

  // Also count orders dated today with status === "Returned" if not already in order_returns
  const returnedOrdersToday = await db
    .select({ id: schema.orders.id, returnCost: schema.orders.returnCost })
    .from(schema.orders)
    .where(and(eq(schema.orders.date, reportDate), eq(schema.orders.status, "Returned")));
  if (totalReturnCount === 0 && returnedOrdersToday.length > 0) {
    totalReturnCount = returnedOrdersToday.length;
    totalReturnCost = returnedOrdersToday.reduce((s, r) => s + Number(r.returnCost), 0);
  }

  // Courier charges of the orders dated this day; a return cost only adds what they do not already cover.
  const costs = await getCostMap();
  const dayOrders = await db
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .where(and(eq(schema.orders.date, reportDate), ne(schema.orders.status, "Cancelled"), ne(schema.orders.status, "New")));
  const totalDayCourier = dayOrders.reduce((s, o) => s + courierSpend(costs.get(o.id)).courier, 0);
  const dayReturns = todayReturns.length > 0
    ? todayReturns.map((r) => ({ id: r.orderId, cost: Number(r.returnCost) }))
    : returnedOrdersToday.map((r) => ({ id: r.id, cost: Number(r.returnCost) }));
  totalReturnCost = dayReturns.reduce((s, r) => s + courierSpend(costs.get(r.id), r.cost).returnExtra, 0);

  const pathaoMonth = await db
    .select({ id: schema.orders.id, date: schema.orders.date, invoiceNo: schema.orders.invoiceNo, queryNo: schema.orders.queryNo, status: schema.orders.status, courierPaid: schema.orders.courierPaid, deliveryCharge: schema.orders.deliveryCharge })
    .from(schema.orders)
    .where(sql`TO_CHAR(${schema.orders.date}, 'YYYY-MM') = ${month} AND ${schema.orders.courier} = 'Pathao' AND ${schema.orders.status} NOT IN ('Cancelled','New')`);
  const stockLines = items.map((i) => ({
    id: i.id, sku: i.sku, name: i.name, size: i.size, price: i.purchasePrice,
    purchased: stock.get(i.id)?.purchased ?? 0, sold: stock.get(i.id)?.sold ?? 0, remaining: stock.get(i.id)?.remaining ?? 0,
  }));

  const productRows = Array.from(prodMap.values()).sort((a, b) => b.salesAmt - a.salesAmt);
  const totalDaySales = productRows.reduce((s, r) => s + r.salesAmt, 0);
  const totalDayCost = productRows.reduce((s, r) => s + r.costAmt, 0);
  const totalDayExpenses = Number(todayExpRow[0].t);
  const netProfitLoss = totalDaySales - totalDayCost - totalDayCourier - totalReturnCost - totalDayExpenses;

  // Order value of each of the 14 days ending on the report date.
  const trendDates = Array.from({ length: 14 }, (_, i) => new Date(Date.parse(`${reportDate}T00:00:00Z`) - (13 - i) * 86_400_000).toISOString().slice(0, 10));
  const trendRows = await db
    .select({ date: schema.orders.date, total: sql<number>`COALESCE(SUM(${schema.orders.total}),0)`, orders: sql<number>`COUNT(*)` })
    .from(schema.orders)
    .where(sql`${schema.orders.date} >= ${trendDates[0]} AND ${schema.orders.date} <= ${reportDate} AND ${schema.orders.status} NOT IN ('Cancelled','New')`)
    .groupBy(schema.orders.date);
  const trendMap = new Map(trendRows.map((r) => [String(r.date), r]));
  const trend = trendDates.map((date) => ({ date, total: Number(trendMap.get(date)?.total ?? 0), orders: Number(trendMap.get(date)?.orders ?? 0) }));

  const statusCount = (name: string) => Number(statusRows.find((r) => r.s === name)?.c ?? 0);
  const shortStock = stockLines.filter((l) => l.remaining < 0).length;
  const taka = (n: number) => `${n < 0 ? "−" : ""}৳ ${fmt(Math.abs(n))}`;

  return (
    <>
      <div className="dash-head noprint">
        <h2>Dashboard</h2>
        <form className="toolbar" style={{ marginBottom: 0 }}>
          <input type="date" name="date" defaultValue={reportDate} />
          <button className="btn secondary">Load Date</button>
          <PrintButton />
        </form>
      </div>

      <div className="dash-kpis noprint">
        <Kpi label={`Net ${netProfitLoss >= 0 ? "profit" : "loss"} · ${reportDate}`} value={taka(netProfitLoss)} tone={netProfitLoss >= 0 ? "good" : "bad"} hint={`Sales ${taka(totalDaySales)}`} />
        <Kpi label={`Sales · ${month}`} value={taka(Number(salesRow[0].t))} hint={`${salesRow[0].c} orders`} />
        <Kpi label="Receivable this month" value={taka(Number(salesRow[0].t) - Number(salesRow[0].paid))} />
        <Kpi label="Expenses this month" value={taka(Number(expRow[0].t))} />
      </div>
      <div className="dash-kpis noprint">
        <Kpi label="Stock value (at cost)" value={taka(stockValue)} hint={shortStock > 0 ? `${shortStock} item(s) below zero, not counted` : undefined} />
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
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Profit calculation · {reportDate}</h3>
          <ProfitBreakdown sales={totalDaySales} cogs={totalDayCost} courier={totalDayCourier} returns={totalReturnCost} expenses={totalDayExpenses} />
        </div>
      </div>

      <div className="noprint">
        <PathaoBreakdown day={pathaoMonth.filter((o) => o.date === reportDate)} month={pathaoMonth} dayLabel={reportDate} monthLabel={month} costs={costs} />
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

      {/* Daily Product-Wise Profit / Loss Report (Printable) */}
      <div className="card">
        <div style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0, color: "var(--teal)" }}>{brand.name} — Daily Profit &amp; Loss Report</h3>
          <small style={{ color: "var(--muted)" }}>Date: <b>{reportDate}</b> · product-wise, with {totalReturnCount} return(s)</small>
        </div>

        <table className="invoice-table">
          <thead>
            <tr>
              <th>SKU</th>
              <th>Product</th>
              <th>Sold Qty</th>
              <th>Returns (Count / Qty)</th>
              <th>Sales (৳)</th>
              <th>Cost (৳)</th>
              <th>Profit / Loss (৳)</th>
            </tr>
          </thead>
          <tbody>
            {productRows.map((r) => {
              const pl = r.salesAmt - r.costAmt;
              return (
                <tr key={r.itemId}>
                  <td>{r.sku}</td>
                  <td><b>{r.name}</b>{r.size ? ` (${r.size})` : ""}</td>
                  <td>{fmt(r.soldQty)}</td>
                  <td>{r.retCount > 0 ? <span className="badge bad">{r.retCount} ({fmt(r.retQty)} qty)</span> : "0"}</td>
                  <td>৳ {fmt(r.salesAmt)}</td>
                  <td>৳ {fmt(r.costAmt)}</td>
                  <td>
                    <span className={`badge ${pl >= 0 ? "ok" : "bad"}`}>
                      {pl >= 0 ? "+" : "-"}৳ {fmt(Math.abs(pl))}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3} align="right"><b>Totals</b></td>
              <td><b>{totalReturnCount} ({fmt(totalReturnQty)} qty)</b></td>
              <td><b>৳ {fmt(totalDaySales)}</b></td>
              <td><b>৳ {fmt(totalDayCost)}</b></td>
              <td>
                <b>Gross: {totalDaySales - totalDayCost >= 0 ? "+" : "-"}৳ {fmt(Math.abs(totalDaySales - totalDayCost))}</b>
              </td>
            </tr>
            <tr>
              <td colSpan={6} align="right">Less: Courier Cost (৳ {fmt(totalDayCourier)}) + Return Cost (৳ {fmt(totalReturnCost)}) + Daily Expenses (৳ {fmt(totalDayExpenses)})</td>
              <td>
                <span className={`badge ${netProfitLoss >= 0 ? "ok" : "bad"}`}>
                  Net {netProfitLoss >= 0 ? "Profit" : "Loss"}: {netProfitLoss >= 0 ? "+" : "-"}৳ {fmt(Math.abs(netProfitLoss))}
                </span>
              </td>
            </tr>
          </tfoot>
        </table>
        {productRows.length === 0 && <p style={{ color: "var(--muted)" }}>No product sales or returns recorded on {reportDate}.</p>}
      </div>

      <StockBreakdown lines={stockLines} />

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
