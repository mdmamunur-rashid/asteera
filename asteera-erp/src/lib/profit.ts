import { and, getTableColumns, gte, inArray, lte, notInArray, asc, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { dayOf, type DateBasis } from "./bill-day";
import { getCostMap } from "./order-costs";
import { getAroniExpenseIds } from "./expense-company";
import { courierSpend, notCsvCourierExpense } from "./courier-spend";
import { isPaidReturn } from "./util";
import { getSalaries } from "./payroll-data";

/**
 * Profit: sold price − (product cost at P.Price + actual courier cost + extra return cost + expenses).
 * Fabric, printing and sewing figures of the production module are deliberately not part of it.
 */
export type ProfitRow = {
  id: number; date: string; ref: string; status: string; skus: string;
  sales: number; product: number; courier: number; returnExtra: number; profit: number;
  missing: boolean; deliveryFee: number; discount: number; cod: number;
};
export type SkuRow = { sku: string; qty: number; unit: number; known: boolean };
export type ExpenseRow = { id: number; date: string; category: string; purpose: string; amount: number };
export type Profit = {
  rows: ProfitRow[]; sales: number; product: number; courier: number; returnExtra: number; expenses: number; net: number;
  missingSkus: string[]; skuRows: SkuRow[]; expenseRows: ExpenseRow[];
};

/** Cost of one piece = the product's P.Price in Inventory (sizes of one SKU share it). */
async function unitCosts(): Promise<Map<string, number>> {
  const items = await db.select({ sku: schema.items.sku, price: schema.items.purchasePrice }).from(schema.items);
  const out = new Map<string, number>();
  for (const i of items) if (i.price > 0) out.set(i.sku.trim().toLowerCase(), i.price);
  return out;
}

/** "A, B" with quantity "2, 1" (or one total) -> [[A,2],[B,1]] */
export function skuQtys(skuText: string, qtyText: string): [string, number][] {
  const skus = skuText.split(/[,/]+/).map((s) => s.trim()).filter(Boolean);
  const qtys = (qtyText || "1").split(/[,/]+/).map((q) => Math.max(0, Number(q.trim()) || 1));
  return skus.map((sku, i) => [sku, skus.length === 1 ? qtys[0] || 1 : qtys.length === skus.length ? qtys[i] : qtys[0] % skus.length === 0 ? qtys[0] / skus.length : 1]);
}

export async function computeProfit(from: string, to: string, basis: DateBasis = "bill"): Promise<Profit> {
  const day = dayOf(basis);
  const [orders, costs, units, allSpent, salaries, aroni] = await Promise.all([
    db.select({ ...getTableColumns(schema.orders), day }).from(schema.orders)
      .where(and(gte(day, from), lte(day, to), notInArray(schema.orders.status, ["", "New", "Cancelled"]))),
    getCostMap(),
    unitCosts(),
    db.select({ id: schema.expenses.id, date: schema.expenses.date, category: schema.expenses.category, purpose: schema.expenses.purpose, amount: schema.expenses.amount }).from(schema.expenses)
      .where(and(gte(schema.expenses.date, from), lte(schema.expenses.date, to), notCsvCourierExpense)).orderBy(asc(schema.expenses.date)),
    getSalaries(from, to),
    getAroniExpenseIds(),
  ]);
  // Aroni's expenses come off Garments profit, not this one.
  const spent = allSpent.filter((e) => !aroni.includes(e.id));
  // Asteera salaries are its expense, on the last day of their period. Aroni's are counted in Garments profit:
  // what Asteera pays per piece (P.Price) already covers them.
  const expenseRows: ExpenseRow[] = [...spent, ...salaries.filter((s) => s.company === "Asteera")
    .map((s) => ({ id: -s.id, date: s.to, category: "Salary", purpose: s.name, amount: s.gross }))];

  // Orders whose SKU text is empty fall back to their product lines.
  const noText = orders.filter((o) => !o.productSku.trim()).map((o) => o.id);
  const lines = noText.length > 0
    ? await db.select({ orderId: schema.orderLines.orderId, sku: schema.items.sku, qty: schema.orderLines.qty })
      .from(schema.orderLines).innerJoin(schema.items, sql`${schema.items.id} = ${schema.orderLines.itemId}`)
      .where(inArray(schema.orderLines.orderId, noText))
    : [];
  const linesByOrder = new Map<number, [string, number][]>();
  for (const l of lines) linesByOrder.set(l.orderId, [...(linesByOrder.get(l.orderId) ?? []), [l.sku, Number(l.qty)]]);

  const missing = new Set<string>();
  const bySku = new Map<string, SkuRow>();
  const rows: ProfitRow[] = orders.map((o) => {
    // What the courier collected: its payout plus its own charge. The payout is negative when the charge was higher.
    const collected = Number(o.courierPaid) !== 0 ? Math.max(0, Number(o.courierPaid) + courierSpend(costs.get(o.id)).courier) : 0;
    const returned = o.status === "Returned" || o.status === "Paid Return"
      || (o.status === "Partial Delivery" && isPaidReturn(collected, Number(o.total)));
    const spend = courierSpend(costs.get(o.id), returned || o.status === "Partial Delivery" ? Number(o.returnCost) : 0);
    // What was really sold: a return keeps only what the courier collected; a partial delivery what has been paid.
    const sales = returned ? collected
      : o.status === "Partial Delivery" && collected > 0 ? Math.min(Number(o.total), Number(o.paid) + spend.courier)
      : Number(o.total);
    const parts = o.productSku.trim() ? skuQtys(o.productSku, o.productQty) : linesByOrder.get(o.id) ?? [];
    let product = 0, gap = parts.length === 0;
    // A returned garment is back in stock, so its making cost is counted when it sells again.
    if (!returned) {
      for (const [sku, qty] of parts) {
        const unit = units.get(sku.toLowerCase());
        const used = bySku.get(sku.toLowerCase()) ?? { sku, qty: 0, unit: unit ?? 0, known: Boolean(unit) };
        used.qty += qty;
        bySku.set(sku.toLowerCase(), used);
        if (!unit) { missing.add(sku); gap = true; continue; }
        product += unit * qty;
      }
    } else gap = false;
    return {
      id: o.id, date: o.day, ref: o.invoiceNo || `Q ${o.queryNo || o.id}`, status: o.status,
      skus: parts.map(([s, q]) => `${s} × ${q}`).join(", "),
      sales, product, courier: spend.courier, returnExtra: spend.returnExtra,
      profit: sales - product - spend.courier - spend.returnExtra, missing: gap,
      deliveryFee: costs.get(o.id)?.deliveryFee ?? 0, discount: costs.get(o.id)?.discount ?? 0, cod: costs.get(o.id)?.codCharge ?? 0,
    };
  });

  const sum = (k: "sales" | "product" | "courier" | "returnExtra") => rows.reduce((s, r) => s + r[k], 0);
  const expenses = expenseRows.reduce((s, e) => s + Number(e.amount), 0);
  const t = { sales: sum("sales"), product: sum("product"), courier: sum("courier"), returnExtra: sum("returnExtra") };
  return { rows, ...t, expenses, net: t.sales - t.product - t.courier - t.returnExtra - expenses, missingSkus: [...missing], skuRows: [...bySku.values()].sort((a, b) => b.qty - a.qty), expenseRows };
}
