import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { FieldSettings } from "./work-rows";

/** Supplier / worker switched on or off per kind of work. Own table, created on first use. */
let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ensured ??= db
    .execute(sql`CREATE TABLE IF NOT EXISTS production_work_fields (
      work_type VARCHAR(40) PRIMARY KEY,
      use_supplier BOOLEAN NOT NULL DEFAULT TRUE,
      use_worker BOOLEAN NOT NULL DEFAULT TRUE
    )`)
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

export async function getFieldSettings(): Promise<FieldSettings> {
  await ensureTable();
  const rows = Array.from(await db.execute(sql`SELECT work_type, use_supplier, use_worker FROM production_work_fields`)) as Record<string, unknown>[];
  return Object.fromEntries(rows.map((r) => [String(r.work_type), { supplier: Boolean(r.use_supplier), worker: Boolean(r.use_worker) }]));
}

export async function setFields(type: string, supplier: boolean, worker: boolean): Promise<void> {
  await ensureTable();
  await db.execute(sql`INSERT INTO production_work_fields (work_type, use_supplier, use_worker) VALUES (${type}, ${supplier}, ${worker})
    ON CONFLICT (work_type) DO UPDATE SET use_supplier = EXCLUDED.use_supplier, use_worker = EXCLUDED.use_worker`);
}
