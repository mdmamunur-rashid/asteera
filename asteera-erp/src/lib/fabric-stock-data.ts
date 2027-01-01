import { eq, inArray, notInArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { billDay } from "./bill-day";
import { fabricBalance, type Entry, type Moved } from "./fabric-balance";
import { loadFlow } from "./flow-data";
import { getFieldSettings } from "./production-fields";
import { getWorks } from "./production-works";
import { skuQtys } from "./profit";
import { getReturnedBySize } from "./returned-stock";
import { workTypes } from "./work-rows";

const low = (s: string) => s.trim().toLowerCase();

/** Reads purchases, production, billed sales and returns, and places every piece of cloth. `from`/`to` only narrow "sold in period". */
export async function getFabricStock(from: string, to: string) {
  const [fabrics, purchases, batches, works, settings, refs, orders, returns] = await Promise.all([
    db.select().from(schema.fabrics).orderBy(schema.fabrics.name),
    db.select().from(schema.fabricPurchases),
    db.select().from(schema.productionBatches).orderBy(schema.productionBatches.id),
    getWorks(),
    getFieldSettings(),
    db.select().from(schema.skuProductionRefs),
    db.select({ id: schema.orders.id, day: billDay, productSku: schema.orders.productSku, productQty: schema.orders.productQty })
      .from(schema.orders).where(notInArray(schema.orders.status, ["", "New", "Cancelled"])),
    getReturnedBySize(),
  ]);
  // Same order rows as profit: billed ones only; an order without SKU text falls back to its product lines.
  const billed = orders.filter((o) => o.day);
  const noText = billed.filter((o) => !o.productSku.trim()).map((o) => o.id);
  const lines = noText.length > 0
    ? await db.select({ orderId: schema.orderLines.orderId, sku: schema.items.sku, qty: schema.orderLines.qty })
      .from(schema.orderLines).innerJoin(schema.items, eq(schema.items.id, schema.orderLines.itemId))
      .where(inArray(schema.orderLines.orderId, noText))
    : [];
  const linesByOrder = new Map<number, [string, number][]>();
  for (const l of lines) linesByOrder.set(l.orderId, [...(linesByOrder.get(l.orderId) ?? []), [l.sku, Number(l.qty)]]);

  // A SKU's fabric and goj per piece: "SKU Fabric Need" first, else its latest batch.
  const setup = new Map<string, { fabricId: number; goj: number }>();
  for (const b of batches) if (b.fabricId && b.fabricPerUnit > 0) setup.set(low(b.sku), { fabricId: b.fabricId, goj: b.fabricPerUnit });
  for (const r of refs) {
    const was = setup.get(low(r.sku));
    const fabricId = r.fabricId ?? was?.fabricId ?? 0, goj = r.fabricPerUnit || was?.goj || 0;
    if (fabricId && goj > 0) setup.set(low(r.sku), { fabricId, goj });
  }

  /** Pieces that cannot be turned into goj, shown so that they can be set up. */
  const missing = new Map<string, number>();
  const skip = (sku: string, qty: number) => missing.set(sku.trim(), (missing.get(sku.trim()) ?? 0) + qty);

  const entries: Entry[] = [];
  for (const b of batches) {
    const own = setup.get(low(b.sku));
    const fabricId = b.fabricId ?? own?.fabricId ?? 0, goj = b.fabricPerUnit || own?.goj || 0;
    if (!fabricId || !(goj > 0)) { skip(b.sku, b.qty); continue; }
    const sew = Boolean(b.sewSupplierId) || b.sewStatus !== "Not Started";
    const print = Boolean(b.printSupplierId) || b.printStatus !== "Not Started";
    const openAt = print && b.printStatus !== "Done" ? "Printing" : sew && b.sewStatus !== "Done" ? "Sewing" : "";
    entries.push({ sku: b.sku.trim(), fabricId, goj, qty: b.qty, types: ["Sewing", "Printing"], openAt, sewn: sew && b.sewStatus === "Done" });
  }
  for (const w of works) {
    if (!w.sku.trim()) continue;
    const own = setup.get(low(w.sku));
    const fabricId = own?.fabricId ?? 0, goj = w.fabricPerUnit || own?.goj || 0;
    if (!fabricId || !(goj > 0)) { skip(w.sku, w.qty); continue; }
    const done = w.status === "Done";
    entries.push({ sku: w.sku.trim(), fabricId, goj, qty: w.qty, types: [w.type], openAt: done ? "" : w.type, sewn: done && w.type === "Sewing" });
  }

  const sold: Moved[] = [], soldInPeriod: Moved[] = [];
  for (const o of billed) {
    const inPeriod = (!from || o.day >= from) && (!to || o.day <= to);
    for (const [sku, qty] of o.productSku.trim() ? skuQtys(o.productSku, o.productQty) : linesByOrder.get(o.id) ?? []) {
      const own = setup.get(low(sku));
      if (!own) { skip(sku, qty); continue; }
      sold.push({ sku, ...own, qty });
      if (inPeriod) soldInPeriod.push({ sku, ...own, qty });
    }
  }
  const returned: Moved[] = [];
  for (const r of returns) {
    const own = setup.get(low(r.sku));
    if (own) returned.push({ sku: r.sku, ...own, qty: r.qty });
  }

  const purchased = new Map<number, number>();
  for (const p of purchases) purchased.set(p.fabricId, (purchased.get(p.fabricId) ?? 0) + p.qty);
  const types = workTypes(works, settings);
  // The usual order on the shop floor; works added later follow.
  const order = [...new Set(["Printing", "Sewing", "Embroidery", ...types])].filter((t) => types.includes(t) || t === "Embroidery");

  const balances = fabricBalance(fabrics.map((f) => f.id), purchased, entries, sold, returned, soldInPeriod, order);
  const names = new Map(fabrics.map((f) => [f.id, f]));
  const { waste, pieceWaste } = await loadFlow();
  // Wasted pieces leave the place they were counted in: between works, or ready garments.
  for (const x of pieceWaste) {
    const f = balances.find((b) => b.fabricId === x.fabricId);
    const goj = x.qty * (f?.skus.find((s) => low(s.sku) === low(x.sku))?.gpp || setup.get(low(x.sku))?.goj || 0);
    if (!f || !goj) continue;
    if (x.fromStock) { f.made -= goj; f.ready -= goj; } else f.between -= goj;
  }
  const piecesWasted = (id: number) => pieceWaste.filter((x) => x.fabricId === id).reduce((s, x) => {
    const own = balances.find((b) => b.fabricId === id)?.skus.find((k) => low(k.sku) === low(x.sku));
    return s + x.qty * (own?.gpp || setup.get(low(x.sku))?.goj || 0);
  }, 0);
  const wastedBy = (id: number) => waste.filter((w) => w.fabricId === id).reduce((s, w) => s + w.goj, 0);
  return {
    works: order,
    fabrics: balances.map((b) => ({ ...b, wasted: wastedBy(b.fabricId) + piecesWasted(b.fabricId), store: b.store - wastedBy(b.fabricId), name: names.get(b.fabricId)!.name, unit: names.get(b.fabricId)!.unit })),
    missing: [...missing].sort((a, b) => b[1] - a[1]),
  };
}
