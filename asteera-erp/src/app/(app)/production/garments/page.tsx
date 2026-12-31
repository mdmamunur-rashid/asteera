import { and, gte, inArray, lte, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { canSeeCost } from "@/lib/auth";
import { notCsvCourierExpense } from "@/lib/courier-spend";
import { getAroniExpenseIds } from "@/lib/expense-company";
import { costTotal } from "@/lib/flow";
import { loadFlow } from "@/lib/flow-data";
import { ensurePayrollTables, getSalaries } from "@/lib/payroll-data";
import { requireProduction } from "@/lib/production-access";
import { fmt } from "@/lib/util";

export const dynamic = "force-dynamic";

/** Profit of the garments: what Asteera pays for each finished piece (P.Price) less what it cost to make. */
export default async function GarmentsProfit({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const session = await requireProduction("production-summary");
  if (!canSeeCost(session)) redirect("/production/daily-sewing");
  const [{ from = "", to = "" }, flow, sups] = await Promise.all([searchParams, loadFlow(), db.select().from(schema.suppliers)]);

  // Piece pay is already inside the work costs above, so only the rest of each Aroni salary is taken off here.
  const wages = (await getSalaries(from, to)).filter((s) => s.company === "Aroni").reduce((sum, s) => sum + Math.max(0, s.gross - s.production), 0);
  // Bonuses and other payments recorded in HRM for Aroni people; those entered on Expenses are counted there.
  await ensurePayrollTables();
  const [hrm] = Array.from(await db.execute(sql`SELECT COALESCE(SUM(p.amount), 0) AS n FROM hr_payments p JOIN hr_employees e ON e.id = p.employee_id
    WHERE e.company = 'Aroni' AND p.expense_id IS NULL AND p.date BETWEEN ${from || "0001-01-01"}::date AND ${to || "9999-12-31"}::date`)) as Record<string, unknown>[];
  const extras = Number(hrm.n) || 0;
  const ids = await getAroniExpenseIds();
  const spent = ids.length === 0 ? 0 : (await db.select({ amount: schema.expenses.amount }).from(schema.expenses)
    .where(and(inArray(schema.expenses.id, ids), gte(schema.expenses.date, from || "0001-01-01"), lte(schema.expenses.date, to || "9999-12-31"), notCsvCourierExpense)))
    .reduce((sum, x) => sum + Number(x.amount), 0);
  const supName = new Map(sups.map((s) => [s.id, s.name]));
  const skuOf = new Map(flow.works.map((w) => [w.id, w.sku]));
  const lots = flow.receipts.filter((r) => r.finished && (!from || r.date >= from) && (!to || r.date <= to));
  const names = [...new Set(lots.flatMap((l) => Object.keys(l.costs)))].sort((a, b) => Number(b === "Fabric") - Number(a === "Fabric") || a.localeCompare(b));

  type Line = { supplier: string; sku: string; qty: number; value: number; costs: Record<string, number> };
  const groups = new Map<string, Line>();
  for (const l of lots) {
    const supplier = supName.get(l.supplierId ?? 0) ?? "—", sku = skuOf.get(l.workId) ?? "—";
    const key = `${supplier}|${sku.toLowerCase()}`;
    const g = groups.get(key) ?? { supplier, sku, qty: 0, value: 0, costs: {} };
    g.qty += l.qty;
    g.value += l.qty * l.price;
    for (const [n, v] of Object.entries(l.costs)) g.costs[n] = (g.costs[n] ?? 0) + v * l.qty;
    groups.set(key, g);
  }
  const lines = [...groups.values()].sort((a, b) => a.supplier.localeCompare(b.supplier) || a.sku.localeCompare(b.sku));
  const total: Line = { supplier: "", sku: "", qty: 0, value: 0, costs: {} };
  for (const g of lines) {
    total.qty += g.qty;
    total.value += g.value;
    for (const [n, v] of Object.entries(g.costs)) total.costs[n] = (total.costs[n] ?? 0) + v;
  }
  const cells = (g: Line) => {
    const profit = g.value - costTotal(g.costs);
    return (
      <>
        <td>{fmt(g.qty)}</td>
        <td>৳ {fmt(g.value)}</td>
        {names.map((n) => <td key={n}>৳ {fmt(g.costs[n] ?? 0)}</td>)}
        <td style={{ color: profit < 0 ? "#b91c1c" : "#166534" }}><b>৳ {fmt(profit)}</b></td>
      </>
    );
  };

  return (
    <>
      <h2>Garments profit</h2>
      <form className="toolbar">
        <label>From <input type="date" name="from" defaultValue={from} /></label>
        <label>To <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn secondary">Show</button>
      </form>
      <p style={{ fontSize: 13, color: "var(--muted)" }}>Finished pieces × P.Price, less fabric and work costs. Counted on the day the pieces were finished.</p>
      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Supplier</th><th>SKU</th><th>Finished</th><th>PO value</th>{names.map((n) => <th key={n}>{n}</th>)}<th>Profit</th></tr></thead>
          <tbody>
            {lines.map((g) => <tr key={`${g.supplier}|${g.sku}`}><td>{g.supplier}</td><td><b>{g.sku}</b></td>{cells(g)}</tr>)}
            {lines.length === 0 && <tr><td colSpan={5 + names.length} style={{ color: "var(--muted)" }}>No finished pieces in this period.</td></tr>}
          </tbody>
          {lines.length > 0 && <tfoot><tr><td colSpan={2}><b>Total</b></td>{cells(total)}</tr></tfoot>}
        </table>
        <p style={{ textAlign: "right", marginBottom: 0 }}>
          Profit ৳ {fmt(total.value - costTotal(total.costs))} − Aroni salaries and payments ৳ {fmt(wages + extras)} − Aroni expenses ৳ {fmt(spent)} =
          <b style={{ color: total.value - costTotal(total.costs) - wages - extras - spent < 0 ? "#b91c1c" : "#166534" }}> Net ৳ {fmt(total.value - costTotal(total.costs) - wages - extras - spent)}</b>
        </p>
      </div>
    </>
  );
}
