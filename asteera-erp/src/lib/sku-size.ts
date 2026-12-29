import { sql } from "drizzle-orm";
import { db } from "@/db";

/** SKUs marked "No size". Own table, created on first use; every SKU not listed has sizes. */
let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ensured ??= db
    .execute(sql`CREATE TABLE IF NOT EXISTS sku_no_size (sku VARCHAR(60) PRIMARY KEY)`)
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

const key = (sku: string) => sku.trim().toLowerCase();

export async function getNoSizeSkus(): Promise<Set<string>> {
  await ensureTable();
  return new Set((Array.from(await db.execute(sql`SELECT sku FROM sku_no_size`)) as Record<string, unknown>[]).map((r) => String(r.sku)));
}

export async function setNoSize(sku: string, noSize: boolean): Promise<void> {
  await ensureTable();
  if (noSize) await db.execute(sql`INSERT INTO sku_no_size (sku) VALUES (${key(sku)}) ON CONFLICT (sku) DO NOTHING`);
  else await db.execute(sql`DELETE FROM sku_no_size WHERE sku = ${key(sku)}`);
}
