import { and, eq, gte, lte, ne, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import PrintButton from "@/components/PrintButton";
import { getDefaultBrand } from "@/lib/settings";
import { fmt } from "@/lib/util";
import { getCostMap } from "@/lib/order-costs";
import { courierSpend, notCsvCourierExpense } from "@/lib/courier-spend";

export const dynamic = "force-dynamic";

export default async function ProfitLossReportPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const { from: rawFrom, to: rawTo } = await searchParams;
  const now = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
  const from = rawFrom && /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : `${now.slice(0, 7)}-01`;
  const to = rawTo && /^\d{4}-\d{2}-\d{2}$/.test(rawTo) ? rawTo : now;

  const [brand, items, lines, orderTotals, expRow, retRow] = await Promise.all([
    getDefaultBrand(),
    db.select().from(schema.items),
    db.select({ itemId: schema.orderLines.itemId, qty: schema.orderLines.qty, price: schema.orderLines.price })
      .from(schema.orderLines)
      .innerJoin(schema.orders, eq(schema.orders.id, schema.orderLines.orderId))
      .where(and(gte(schema.orders.date, from), lte(schema.orders.date, to), notInArray(schema.orders.status, ["", "Cancelled", "New"]))),
    db.select({
      billed: sql<number>`COALESCE(SUM(${schema.orders.total}),0)`,
      cashCollected: sql<number>`COALESCE(SUM(CASE WHEN ${schema.orders.status} = 'Delivered' THEN ${schema.orders.total} ELSE ${schema.orders.paid} END),0)`,
    })
      .from(schema.orders)
      .where(and(gte(schema.orders.date, from), lte(schema.orders.date, to), notInArray(schema.orders.status, ["", "Cancelled", "New"]))),
    db.select({ t: sql<number>`COALESCE(SUM(${schema.expenses.amount}),0)` }).from(schema.expenses).where(and(gte(schema.expenses.date, from), lte(schema.expenses.date, to), notCsvCourierExpense)),
    db.select({ c: sql<number>`COUNT(*)`, cost: sql<number>`COALESCE(SUM(${schema.orders.returnCost}),0)` }).from(schema.orders).where(and(gte(schema.orders.date, from), lte(schema.orders.date, to), eq(schema.orders.status, "Returned"))),
  ]);
  void ne;
  const [costs, periodOrders] = await Promise.all([
    getCostMap(),
    db.select({ id: schema.orders.id, status: schema.orders.status, returnCost: schema.orders.returnCost })
      .from(schema.orders)
      .where(and(gte(schema.orders.date, from), lte(schema.orders.date, to), notInArray(schema.orders.status, ["", "Cancelled", "New"]))),
  ]);
  let courierCost = 0, returnExtra = 0;
  for (const o of periodOrders) {
    const spend = courierSpend(costs.get(o.id), o.status === "Returned" ? Number(o.returnCost) : 0);
    courierCost += spend.courier;
    returnExtra += spend.returnExtra;
  }

  const itemCost = new Map(items.map((i) => [i.id, i.purchasePrice]));
  const lineSales = lines.reduce((s, l) => s + Number(l.qty) * Number(l.price), 0);
  const billedSales = Math.max(lineSales, Number(orderTotals[0]?.billed ?? 0));
  const cashCollected = Number(orderTotals[0]?.cashCollected ?? 0);
  const receivableDue = Math.max(0, billedSales - cashCollected);
  const cogs = lines.reduce((s, l) => s + Number(l.qty) * Number(itemCost.get(l.itemId) ?? 0), 0);
  const expenses = Number(expRow[0].t);
  const retCount = Number(retRow[0].c);
  const accrualNet = billedSales - cogs - courierCost - expenses - returnExtra;
  const cashNet = cashCollected - cogs - courierCost - expenses - returnExtra;

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>{brand.name} — Loss &amp; Profit Report</h2>
        <div className="toolbar noprint" style={{ marginBottom: 0 }}>
          <form className="toolbar" style={{ marginBottom: 0 }}>
            <input type="date" name="from" defaultValue={from} />
            <input type="date" name="to" defaultValue={to} />
            <button className="btn secondary">Run Report</button>
          </form>
          <PrintButton />
        </div>
      </div>

      <p style={{ color: "var(--muted)" }}>Period: <b>{from}</b> to <b>{to}</b></p>

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
        <div className="stat c-blue"><b>৳ {fmt(billedSales)}</b><span>Total Billed Sales</span></div>
        <div className="stat c-green"><b>৳ {fmt(cashCollected)}</b><span>Cash Collected (Paid + Delivered)</span></div>
        <div className="stat c-indigo"><b>৳ {fmt(receivableDue)}</b><span>Receivable / Uncollected Due</span></div>
        <div className="stat c-teal"><b>৳ {fmt(cogs)}</b><span>Cost of Goods (COGS)</span></div>
        <div className="stat c-violet"><b>৳ {fmt(courierCost)}</b><span>Courier Cost (Pathao etc.)</span></div>
        <div className="stat c-rose"><b>৳ {fmt(expenses)}</b><span>Expenses</span></div>
        <div className="stat c-amber"><b>{retCount} (৳ {fmt(returnExtra)})</b><span>Returns Count &amp; Extra Cost (not in courier cost)</span></div>
        <div className={`stat ${accrualNet >= 0 ? "c-green" : "c-rose"}`}>
          <b>{accrualNet >= 0 ? "+" : "-"}৳ {fmt(Math.abs(accrualNet))}</b>
          <span>Accrual Net {accrualNet >= 0 ? "Profit" : "Loss"} (Billed Basis)</span>
        </div>
        <div className={`stat ${cashNet >= 0 ? "c-green" : "c-rose"}`}>
          <b>{cashNet >= 0 ? "+" : "-"}৳ {fmt(Math.abs(cashNet))}</b>
          <span>Cash-Basis Net {cashNet >= 0 ? "Profit" : "Loss"} (Collected)</span>
        </div>
      </div>
    </>
  );
}
