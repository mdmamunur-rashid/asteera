import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { Work } from "./work-rows";

/** Work recorded on its own, outside a production batch (custom work and any type added later). Own table, created on first use. */
let ensured: Promise<void> | null = null;
export function ensureWorksTable(): Promise<void> {
  ensured ??= db
    .execute(sql`CREATE TABLE IF NOT EXISTS production_works (
      id SERIAL PRIMARY KEY,
      date DATE NOT NULL,
      work_type VARCHAR(40) NOT NULL,
      sku VARCHAR(60) NOT NULL DEFAULT '',
      item_name VARCHAR(200) NOT NULL DEFAULT '',
      supplier_id INTEGER,
      qty NUMERIC(12,2) NOT NULL DEFAULT 0,
      rate NUMERIC(12,2) NOT NULL DEFAULT 0,
      status VARCHAR(20) NOT NULL DEFAULT 'Not Started',
      received_qty NUMERIC(12,2) NOT NULL DEFAULT 0,
      received_date DATE
    )`)
    .then(() => db.execute(sql`ALTER TABLE production_works ADD COLUMN IF NOT EXISTS fabric_per_unit NUMERIC(12,3) NOT NULL DEFAULT 0`))
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

export async function getWorks(): Promise<Work[]> {
  await ensureWorksTable();
  const rows = Array.from(await db.execute(sql`SELECT id, date::text AS date, work_type, sku, item_name, supplier_id, qty, rate, status, received_qty, received_date::text AS received_date, fabric_per_unit FROM production_works ORDER BY date DESC, id DESC`)) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: Number(r.id), date: String(r.date), type: String(r.work_type), sku: String(r.sku), itemName: String(r.item_name),
    supplierId: r.supplier_id == null ? null : Number(r.supplier_id), qty: Number(r.qty) || 0, rate: Number(r.rate) || 0,
    status: String(r.status), receivedQty: Number(r.received_qty) || 0, receivedDate: r.received_date == null ? null : String(r.received_date), fabricPerUnit: Number(r.fabric_per_unit) || 0,
  }));
}

/** Worker's name of one work, keyed like the work rows: s<batch> sewing, p<batch> printing, w<id> single work. */
let ensuredWorkers: Promise<void> | null = null;
export function ensureWorkersTable(): Promise<void> {
  ensuredWorkers ??= db
    .execute(sql`CREATE TABLE IF NOT EXISTS production_workers (work_key VARCHAR(20) PRIMARY KEY, worker VARCHAR(100) NOT NULL)`)
    .then(() => undefined)
    .catch((e) => { ensuredWorkers = null; throw e; });
  return ensuredWorkers;
}

export async function getWorkers(): Promise<Map<string, string>> {
  await ensureWorkersTable();
  const rows = Array.from(await db.execute(sql`SELECT work_key, worker FROM production_workers`)) as Record<string, unknown>[];
  return new Map(rows.map((r) => [String(r.work_key), String(r.worker)]));
}

/** An empty name removes the entry. */
export async function setWorker(key: string, name: string): Promise<void> {
  await ensureWorkersTable();
  const worker = name.trim().slice(0, 100);
  if (!worker) await db.execute(sql`DELETE FROM production_workers WHERE work_key = ${key}`);
  else await db.execute(sql`INSERT INTO production_workers (work_key, worker) VALUES (${key}, ${worker})
    ON CONFLICT (work_key) DO UPDATE SET worker = EXCLUDED.worker`);
}
