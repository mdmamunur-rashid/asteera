import { and, getTableColumns, gte, inArray, lte, notInArray, asc, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { billDay } from "./bill-day";
import { getCostMap } from "./order-costs";
import { courierSpend, notCsvCourierExpense } from "./courier-spend";
import { getWorks } from "./production-works";
import { getFieldSettings } from "./production-fields";
import { STAGE_WORKS, fieldsFor } from "./work-rows";

/**
 * Profit of made-to-order goods: sold price − (fabric + print/sewing + actual courier cost + extra return cost + expenses).
 *
 * Unit cost of a SKU comes from "SKU Fabric Need", else its latest production batch, else the item's purchase price.
 * Fabric is priced at the average of all purchases of that fabric. Print rate is per unit of fabric, sewing per piece.
 */
export type ProfitRow = {
  id: number; date: string; ref: string; status: string; skus: string;
  sales: number; fabric: number; making: number; courier: number; returnExtra: number; profit: number;
  missing: boolean; deliveryFee: number; discount: number; cod: number;
};
export type SkuRow = { sku: string; qty: number; fabricUnit: number; makingUnit: number; known: boolean };
export type ExpenseRow = { id: number; date: string; category: string; purpose: string; amount: number };
export type Profit = {
  rows: ProfitRow[]; sales: number; fabric: number; making: number; courier: number; returnExtra: number; expenses: number; net: number;
  missingSkus: string[]; skuRows: SkuRow[]; expenseRows: ExpenseRow[];
};

type UnitCost = { fabric: number; making: number };

async function unitCosts(): Promise<Map<string, UnitCost>> {
  const settings = await getFieldSettings();
  const sewPerGoj = fieldsFor(settings, "Sewing").perGoj, printPerGoj = fieldsFor(settings, "Printing").perGoj;
  const [items, refs, batches, purchases] = await Promise.all([
    db.select({ sku: schema.items.sku, price: schema.items.purchasePrice }).from(schema.items),
    db.select().from(schema.skuProductionRefs),
    db.select().from(schema.productionBatches).orderBy(asc(schema.productionBatches.id)),
    db.select({ fabricId: schema.fabricPurchases.fabricId, qty: sql<number>`COALESCE(SUM(${schema.fabricPurchases.qty}),0)`, value: sql<number>`COALESCE(SUM(${schema.fabricPurchases.qty}*${schema.fabricPurchases.unitPrice}),0)` })
      .from(schema.fabricPurchases).groupBy(schema.fabricPurchases.fabricId),
  ]);
  const fabricPrice = new Map(purchases.map((p) => [p.fabricId, Number(p.qty) > 0 ? Number(p.value) / Number(p.qty) : 0]));
  const key = (sku: string) => sku.trim().toLowerCase();
  // "SKU Fabric Need" rates follow each work's basis (per goj or per piece); old batches printed per goj, sewed per piece.
  const fromRecipe = (r: { fabricId: number | null; fabricPerUnit: number; printRate: number; sewUnitCost: number }, ref = false): UnitCost => ({
    fabric: r.fabricPerUnit * (r.fabricId ? fabricPrice.get(r.fabricId) ?? 0 : 0),
    making: (ref && !printPerGoj ? 1 : r.fabricPerUnit) * r.printRate + (ref && sewPerGoj && r.fabricPerUnit > 0 ? r.fabricPerUnit : 1) * r.sewUnitCost,
  });
  const out = new Map<string, UnitCost>();
  for (const i of items) if (i.price > 0) out.set(key(i.sku), { fabric: 0, making: i.price });
  for (const b of batches) { const c = fromRecipe(b); if (c.fabric + c.making > 0) out.set(key(b.sku), c); } // later batches win
  for (const r of refs) { const c = fromRecipe(r, true); if (c.fabric + c.making > 0) out.set(key(r.sku), c); }
  return out;
}

/** "A, B" with quantity "2, 1" (or one total) -> [[A,2],[B,1]] */
function skuQtys(skuText: string, qtyText: string): [string, number][] {
  const skus = skuText.split(/[,/]+/).map((s) => s.trim()).filter(Boolean);
  const qtys = (qtyText || "1").split(/[,/]+/).map((q) => Math.max(0, Number(q.trim()) || 1));
  return skus.map((sku, i) => [sku, skus.length === 1 ? qtys[0] || 1 : qtys.length === skus.length ? qtys[i] : qtys[0] % skus.length === 0 ? qtys[0] / skus.length : 1]);
}

export async function computeProfit(from: string, to: string): Promise<Profit> {
  const [orders, costs, units, expenseRows] = await Promise.all([
    db.select({ ...getTableColumns(schema.orders), billDay }).from(schema.orders)
      .where(and(gte(billDay, from), lte(billDay, to), notInArray(schema.orders.status, ["", "New", "Cancelled"]))),
    getCostMap(),
    unitCosts(),
    db.select({ id: schema.expenses.id, date: schema.expenses.date, category: schema.expenses.category, purpose: schema.expenses.purpose, amount: schema.expenses.amount }).from(schema.expenses)
      .where(and(gte(schema.expenses.date, from), lte(schema.expenses.date, to), notCsvCourierExpense)).orderBy(asc(schema.expenses.date)),
  ]);

  // Sewing and printing are already in each sold piece's cost; other works count as spending once done.
  const otherWorks = (await getWorks()).filter((w) => w.status === "Done" && !STAGE_WORKS.includes(w.type) && w.date >= from && w.date <= to);
  expenseRows.push(...otherWorks.map((w) => ({ id: -w.id, date: w.date, category: `${w.type} work`, purpose: w.sku, amount: w.qty * (w.fabricPerUnit || 1) * w.rate })));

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
    const spend = courierSpend(costs.get(o.id), o.status === "Returned" || o.status === "Partial Delivery" ? Number(o.returnCost) : 0);
    // What was really sold: a return keeps only what the courier collected; a partial delivery what has been paid.
    const collected = Number(o.courierPaid) > 0 ? Number(o.courierPaid) + spend.courier : 0;
    const sales = o.status === "Returned" ? collected
      : o.status === "Partial Delivery" && collected > 0 ? Math.min(Number(o.total), Number(o.paid) + spend.courier)
      : Number(o.total);
    const parts = o.productSku.trim() ? skuQtys(o.productSku, o.productQty) : linesByOrder.get(o.id) ?? [];
    let fabric = 0, making = 0, gap = parts.length === 0;
    // A returned garment is back in stock, so its making cost is counted when it sells again.
    if (o.status !== "Returned") {
      for (const [sku, qty] of parts) {
        const unit = units.get(sku.toLowerCase());
        const used = bySku.get(sku.toLowerCase()) ?? { sku, qty: 0, fabricUnit: unit?.fabric ?? 0, makingUnit: unit?.making ?? 0, known: Boolean(unit) };
        used.qty += qty;
        bySku.set(sku.toLowerCase(), used);
        if (!unit) { missing.add(sku); gap = true; continue; }
        fabric += unit.fabric * qty;
        making += unit.making * qty;
      }
    } else gap = false;
    return {
      id: o.id, date: o.billDay, ref: o.invoiceNo || `Q ${o.queryNo || o.id}`, status: o.status,
      skus: parts.map(([s, q]) => `${s} × ${q}`).join(", "),
      sales, fabric, making, courier: spend.courier, returnExtra: spend.returnExtra,
      profit: sales - fabric - making - spend.courier - spend.returnExtra, missing: gap,
      deliveryFee: costs.get(o.id)?.deliveryFee ?? 0, discount: costs.get(o.id)?.discount ?? 0, cod: costs.get(o.id)?.codCharge ?? 0,
    };
  });

  const sum = (k: "sales" | "fabric" | "making" | "courier" | "returnExtra") => rows.reduce((s, r) => s + r[k], 0);
  const expenses = expenseRows.reduce((s, e) => s + Number(e.amount), 0);
  const t = { sales: sum("sales"), fabric: sum("fabric"), making: sum("making"), courier: sum("courier"), returnExtra: sum("returnExtra") };
  return { rows, ...t, expenses, net: t.sales - t.fabric - t.making - t.courier - t.returnExtra - expenses, missingSkus: [...missing], skuRows: [...bySku.values()].sort((a, b) => b.qty - a.qty), expenseRows };
}
