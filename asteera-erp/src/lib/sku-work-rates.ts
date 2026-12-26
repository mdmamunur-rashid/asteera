import { sql } from "drizzle-orm";
import { db } from "@/db";

/** "SKU Fabric Need" rates for works added later (Sewing and Printing have their own columns). Own table, created on first use. */
let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ensured ??= db
    .execute(sql`CREATE TABLE IF NOT EXISTS sku_work_rates (
      sku VARCHAR(60) NOT NULL,
      work_type VARCHAR(40) NOT NULL,
      rate NUMERIC(12,2) NOT NULL DEFAULT 0,
      PRIMARY KEY (sku, work_type)
    )`)
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

const key = (sku: string) => sku.trim().toLowerCase();

/** lower-cased SKU -> work -> rate */
export async function getSkuWorkRates(): Promise<Record<string, Record<string, number>>> {
  await ensureTable();
  const out: Record<string, Record<string, number>> = {};
  for (const r of Array.from(await db.execute(sql`SELECT sku, work_type, rate FROM sku_work_rates`)) as Record<string, unknown>[]) {
    (out[String(r.sku)] ??= {})[String(r.work_type)] = Number(r.rate) || 0;
  }
  return out;
}

/** A rate of 0 removes the SKU's own rate, so the work's general rate applies again. */
export async function setSkuWorkRate(sku: string, type: string, rate: number): Promise<void> {
  await ensureTable();
  if (!(rate > 0)) await db.execute(sql`DELETE FROM sku_work_rates WHERE sku = ${key(sku)} AND work_type = ${type}`);
  else await db.execute(sql`INSERT INTO sku_work_rates (sku, work_type, rate) VALUES (${key(sku)}, ${type}, ${rate})
    ON CONFLICT (sku, work_type) DO UPDATE SET rate = EXCLUDED.rate`);
}

export async function deleteSkuWorkRates(sku: string): Promise<void> {
  await ensureTable();
  await db.execute(sql`DELETE FROM sku_work_rates WHERE sku = ${key(sku)}`);
}
