import { and, gte, lte, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import PrintButton from "@/components/PrintButton";
import PeriodFilter from "@/components/PeriodFilter";
import { getDefaultBrand } from "@/lib/settings";
import { fmt } from "@/lib/util";
import { billDay } from "@/lib/bill-day";
import { computeProfit } from "@/lib/profit";
import { redirect } from "next/navigation";
import { canSeeCost, getSession } from "@/lib/auth";
import { ProfitBreakdown } from "@/components/DashboardBreakdown";

export const dynamic = "force-dynamic";

export default async function ProfitLossReportPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  if (!canSeeCost(await getSession())) redirect("/");
  const { from: rawFrom, to: rawTo } = await searchParams;
  const now = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
  const from = rawFrom && /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : `${now.slice(0, 7)}-01`;
  const to = rawTo && /^\d{4}-\d{2}-\d{2}$/.test(rawTo) ? rawTo : now;

  const [brand, p, orderTotals] = await Promise.all([
    getDefaultBrand(),
    computeProfit(from, to),
    db.select({
      cashCollected: sql<number>`COALESCE(SUM(CASE WHEN ${schema.orders.status} = 'Delivered' THEN ${schema.orders.total} ELSE ${schema.orders.paid} END),0)`,
    })
      .from(schema.orders)
      .where(and(gte(billDay, from), lte(billDay, to), notInArray(schema.orders.status, ["", "Cancelled", "New", "Returned"]))),
  ]);
  const cashCollected = Number(orderTotals[0]?.cashCollected ?? 0);
  const receivableDue = Math.max(0, p.sales - cashCollected);
  const returns = p.rows.filter((r) => r.status === "Returned").length;

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>{brand.name} — Loss &amp; Profit Report</h2>
        <PeriodFilter base="/reports/profit-loss" from={from} to={to}><PrintButton /></PeriodFilter>
      </div>

      <p style={{ color: "var(--muted)" }}>Period: <b>{from}</b> to <b>{to}</b> (by bill date)</p>

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
        <div className="stat c-blue"><b>৳ {fmt(p.sales)}</b><span>Sold price ({p.rows.length} orders, {returns} returned)</span></div>
        <div className="stat c-green"><b>৳ {fmt(cashCollected)}</b><span>Cash Collected (Paid + Delivered)</span></div>
        <div className="stat c-indigo"><b>৳ {fmt(receivableDue)}</b><span>Receivable / Uncollected Due</span></div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Profit calculation</h3>
        <ProfitBreakdown p={p} />
      </div>
    </>
  );
}
