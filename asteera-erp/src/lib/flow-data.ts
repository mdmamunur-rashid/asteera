import { sql } from "drizzle-orm";
import { db } from "@/db";
import { getSettingsMap } from "./settings";
import { ensureWorksTable } from "./production-works";
import { type Costs, type FlowConfig, type FlowLot, type FlowWork, type LegacyUse } from "./flow";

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
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS sku_suppliers (sku VARCHAR(60) PRIMARY KEY, supplier_id INTEGER NOT NULL)`))
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS fabric_wastage (
      id SERIAL PRIMARY KEY, date DATE NOT NULL, fabric_id INTEGER NOT NULL, goj NUMERIC(12,2) NOT NULL,
      reason VARCHAR(200) NOT NULL DEFAULT '', created_by VARCHAR(100) NOT NULL DEFAULT '')`))
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS piece_wastage (
      id SERIAL PRIMARY KEY, date DATE NOT NULL, work_type VARCHAR(40) NOT NULL, sku VARCHAR(60) NOT NULL,
      from_stock BOOLEAN NOT NULL DEFAULT FALSE, item_id INTEGER, fabric_id INTEGER NOT NULL DEFAULT 0, qty NUMERIC(12,2) NOT NULL,
      reason VARCHAR(200) NOT NULL DEFAULT '', created_by VARCHAR(100) NOT NULL DEFAULT '')`))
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
export type FlowEntry = FlowWork & { date: string; costsIn: Costs };

export type Wastage = { id: number; date: string; fabricId: number; goj: number; reason: string; createdBy: string };

/** Pieces thrown away after a work. Finished ones (fromStock) come off product stock, others off the ready count. */
export type PieceWaste = { id: number; date: string; type: string; sku: string; fromStock: boolean; itemId: number; fabricId: number; qty: number; reason: string; createdBy: string };

/** Everything on the flow. Pass a transaction to read what that transaction sees. */
export async function loadFlow(conn: Pick<typeof db, "execute"> = db) {
  await ensureFlowTables();
  const [w, r, p] = [
    await run(sql`SELECT w.id, w.date::text AS date, w.work_type, w.sku, w.qty, f.source, f.fabric_id, f.goj_per_piece, f.costs_in
      FROM production_flow f JOIN production_works w ON w.id = f.work_id`, conn),
    await run(sql`SELECT id, work_id, date::text AS date, qty, finished, costs, price, supplier_id, po_id FROM production_receipts ORDER BY id`, conn),
    await run(sql`SELECT id, date::text AS date, fabric_id, qty, unit_price FROM fabric_purchases`, conn),
  ];
  const works: FlowEntry[] = w.map((x) => ({
    id: Number(x.id), date: String(x.date), type: String(x.work_type), sku: String(x.sku), qty: Number(x.qty) || 0, source: String(x.source),
    fabricId: Number(x.fabric_id) || 0, gojPerPiece: Number(x.goj_per_piece) || 0, costsIn: costs(x.costs_in),
  }));
  const receipts: Receipt[] = r.map((x) => ({
    id: Number(x.id), workId: Number(x.work_id), date: String(x.date), qty: Number(x.qty) || 0, finished: Boolean(x.finished),
    costs: costs(x.costs), price: Number(x.price) || 0, supplierId: x.supplier_id == null ? null : Number(x.supplier_id), poId: x.po_id == null ? null : Number(x.po_id),
  }));
  const purchases = p.map((x) => ({ id: Number(x.id), date: String(x.date), fabricId: Number(x.fabric_id), qty: Number(x.qty) || 0, unitPrice: Number(x.unit_price) || 0 }));
  const waste: Wastage[] = (await run(sql`SELECT id, date::text AS date, fabric_id, goj, reason, created_by FROM fabric_wastage`, conn)).map((x) => ({
    id: Number(x.id), date: String(x.date), fabricId: Number(x.fabric_id), goj: Number(x.goj) || 0, reason: String(x.reason), createdBy: String(x.created_by),
  }));
  const pieceWaste: PieceWaste[] = (await run(sql`SELECT id, date::text AS date, work_type, sku, from_stock, item_id, fabric_id, qty, reason, created_by FROM piece_wastage`, conn)).map((x) => ({
    id: Number(x.id), date: String(x.date), type: String(x.work_type), sku: String(x.sku), fromStock: Boolean(x.from_stock),
    itemId: Number(x.item_id) || 0, fabricId: Number(x.fabric_id) || 0, qty: Number(x.qty) || 0, reason: String(x.reason), createdBy: String(x.created_by),
  }));
  return { works, receipts, purchases, waste, pieceWaste, legacyUses: await loadLegacyUse(conn) };
}

/** Dated goj taken by batches and works that are not on the flow. */
async function loadLegacyUse(conn: Pick<typeof db, "execute">) {
  const batches = await run(sql`SELECT date::text AS date, sku, fabric_id, qty, fabric_per_unit FROM production_batches ORDER BY id`, conn);
  const refs = await run(sql`SELECT sku, fabric_id, fabric_per_unit FROM sku_production_refs`, conn);
  const works = await run(sql`SELECT w.date::text AS date, w.work_type, w.sku, w.qty, w.fabric_per_unit FROM production_works w
    WHERE NOT EXISTS (SELECT 1 FROM production_flow f WHERE f.work_id = w.id)`, conn);
  const low = (v: unknown) => String(v).trim().toLowerCase();
  // A SKU's fabric and goj per piece: "SKU Fabric Need" first, else its latest batch.
  const setup = new Map<string, { fabricId: number; goj: number }>();
  for (const b of batches) if (Number(b.fabric_id) && Number(b.fabric_per_unit) > 0) setup.set(low(b.sku), { fabricId: Number(b.fabric_id), goj: Number(b.fabric_per_unit) });
  for (const r of refs) {
    const was = setup.get(low(r.sku));
    const fabricId = Number(r.fabric_id) || was?.fabricId || 0, goj = Number(r.fabric_per_unit) || was?.goj || 0;
    if (fabricId && goj > 0) setup.set(low(r.sku), { fabricId, goj });
  }
  const uses: LegacyUse[] = [];
  const add = (x: Record<string, unknown>, types: string[]) => {
    const own = setup.get(low(x.sku));
    const fabricId = Number(x.fabric_id) || own?.fabricId || 0, goj = Number(x.fabric_per_unit) || own?.goj || 0;
    if (!low(x.sku) || !fabricId || !(goj > 0)) return;
    for (const type of types) uses.push({ fabricId, sku: String(x.sku), type, goj: goj * (Number(x.qty) || 0), date: String(x.date) });
  };
  for (const b of batches) add(b, ["Sewing", "Printing"]);
  for (const w of works) add(w, [String(w.work_type)]);
  return uses;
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
