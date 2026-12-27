import { sql } from "drizzle-orm";
import { db } from "@/db";
import { getSettingsMap } from "./settings";
import { ensureWorksTable } from "./production-works";
import type { Costs, FabricCount, FlowConfig, FlowLot, FlowWork } from "./flow";

export const FLOW_KEY = "production_flow";

let ensured: Promise<void> | null = null;
export function ensureFlowTables(): Promise<void> {
  ensured ??= ensureWorksTable()
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS production_flow (
      work_id INTEGER PRIMARY KEY, source VARCHAR(40) NOT NULL, fabric_id INTEGER NOT NULL DEFAULT 0,
      goj_per_piece NUMERIC(12,3) NOT NULL DEFAULT 0, costs_in TEXT NOT NULL DEFAULT '{}')`))
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS production_receipts (
      id SERIAL PRIMARY KEY, work_id INTEGER NOT NULL, date DATE NOT NULL, qty NUMERIC(12,2) NOT NULL,
      finished BOOLEAN NOT NULL DEFAULT FALSE, costs TEXT NOT NULL DEFAULT '{}',
      price NUMERIC(12,2) NOT NULL DEFAULT 0, supplier_id INTEGER, po_id INTEGER)`))
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS fabric_counts (
      fabric_id INTEGER PRIMARY KEY, date DATE NOT NULL, goj NUMERIC(12,2) NOT NULL,
      after_purchase_id INTEGER NOT NULL DEFAULT 0, after_work_id INTEGER NOT NULL DEFAULT 0)`))
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS sku_suppliers (sku VARCHAR(60) PRIMARY KEY, supplier_id INTEGER NOT NULL)`))
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

type Row = Record<string, unknown>;
const run = async (q: ReturnType<typeof sql>, conn: Pick<typeof db, "execute"> = db) => Array.from(await conn.execute(q)) as Row[];
const costs = (v: unknown): Costs => {
  try { return JSON.parse(String(v)) as Costs; } catch { return {}; }
};

export type Receipt = FlowLot & { id: number; date: string; costs: Costs; price: number; supplierId: number | null; poId: number | null };
export type FlowEntry = FlowWork & { costsIn: Costs };

/** Everything on the flow. Pass a transaction to read what that transaction sees. */
export async function loadFlow(conn: Pick<typeof db, "execute"> = db) {
  await ensureFlowTables();
  const [w, r, c, p] = [
    await run(sql`SELECT w.id, w.work_type, w.sku, w.qty, f.source, f.fabric_id, f.goj_per_piece, f.costs_in
      FROM production_flow f JOIN production_works w ON w.id = f.work_id`, conn),
    await run(sql`SELECT id, work_id, date::text AS date, qty, finished, costs, price, supplier_id, po_id FROM production_receipts ORDER BY id`, conn),
    await run(sql`SELECT fabric_id, date::text AS date, goj, after_purchase_id, after_work_id FROM fabric_counts`, conn),
    await run(sql`SELECT id, fabric_id, qty, unit_price FROM fabric_purchases`, conn),
  ];
  const works: FlowEntry[] = w.map((x) => ({
    id: Number(x.id), type: String(x.work_type), sku: String(x.sku), qty: Number(x.qty) || 0, source: String(x.source),
    fabricId: Number(x.fabric_id) || 0, gojPerPiece: Number(x.goj_per_piece) || 0, costsIn: costs(x.costs_in),
  }));
  const receipts: Receipt[] = r.map((x) => ({
    id: Number(x.id), workId: Number(x.work_id), date: String(x.date), qty: Number(x.qty) || 0, finished: Boolean(x.finished),
    costs: costs(x.costs), price: Number(x.price) || 0, supplierId: x.supplier_id == null ? null : Number(x.supplier_id), poId: x.po_id == null ? null : Number(x.po_id),
  }));
  const counts = new Map<number, FabricCount>(c.map((x) => [Number(x.fabric_id), {
    fabricId: Number(x.fabric_id), date: String(x.date), goj: Number(x.goj) || 0, afterPurchaseId: Number(x.after_purchase_id), afterWorkId: Number(x.after_work_id),
  }]));
  const purchases = p.map((x) => ({ id: Number(x.id), fabricId: Number(x.fabric_id), qty: Number(x.qty) || 0, unitPrice: Number(x.unit_price) || 0 }));
  return { works, receipts, counts, purchases };
}

export async function getFlowConfig(): Promise<FlowConfig> {
  try {
    const raw = JSON.parse((await getSettingsMap())[FLOW_KEY] || "{}") as Partial<FlowConfig>;
    return { edges: raw.edges ?? [], configured: raw.configured ?? [] };
  } catch {
    return { edges: [], configured: [] };
  }
}

/** lower-cased SKU -> supplier that receives the automatic purchase order. */
export async function getSkuSuppliers(): Promise<Record<string, number>> {
  await ensureFlowTables();
  return Object.fromEntries((await run(sql`SELECT sku, supplier_id FROM sku_suppliers`)).map((x) => [String(x.sku), Number(x.supplier_id)]));
}

export async function setSkuSupplier(sku: string, supplierId: number): Promise<void> {
  await ensureFlowTables();
  const key = sku.trim().toLowerCase();
  if (!(supplierId > 0)) await db.execute(sql`DELETE FROM sku_suppliers WHERE sku = ${key}`);
  else await db.execute(sql`INSERT INTO sku_suppliers (sku, supplier_id) VALUES (${key}, ${supplierId})
    ON CONFLICT (sku) DO UPDATE SET supplier_id = EXCLUDED.supplier_id`);
}
