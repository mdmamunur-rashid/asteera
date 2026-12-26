import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { WorkRow } from "./work-rows";

/** Who added, edited or deleted which production work, and when. Own table, created on first use. Logging never breaks a save. */
let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ensured ??= db
    .execute(sql`CREATE TABLE IF NOT EXISTS production_log (
      id SERIAL PRIMARY KEY,
      at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      user_name VARCHAR(120) NOT NULL DEFAULT '',
      work_key VARCHAR(20) NOT NULL DEFAULT '',
      work_type VARCHAR(40) NOT NULL DEFAULT '',
      sku VARCHAR(60) NOT NULL DEFAULT '',
      action VARCHAR(10) NOT NULL,
      details TEXT NOT NULL DEFAULT ''
    )`)
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

export const LOG_ACTIONS = ["Added", "Edited", "Deleted"] as const;
export type LogAction = (typeof LOG_ACTIONS)[number];

export async function logWork(user: string, action: LogAction, row: Pick<WorkRow, "key" | "type" | "sku">, details: string): Promise<void> {
  try {
    await ensureTable();
    await db.execute(sql`INSERT INTO production_log (user_name, work_key, work_type, sku, action, details)
      VALUES (${user}, ${row.key}, ${row.type}, ${row.sku}, ${action}, ${details.slice(0, 1000)})`);
  } catch (e) {
    console.error("production history not written", e);
  }
}

export type ProductionLogRow = { id: number; at: string; user: string; key: string; type: string; sku: string; action: string; details: string };

export async function searchProductionLog(p: { q?: string; action?: string; from?: string; to?: string; key?: string }): Promise<ProductionLogRow[]> {
  await ensureTable();
  const conds = [sql`TRUE`];
  const q = (p.q ?? "").trim();
  if (q) {
    const like = `%${q}%`;
    conds.push(sql`(user_name ILIKE ${like} OR work_type ILIKE ${like} OR sku ILIKE ${like} OR details ILIKE ${like})`);
  }
  if (p.action) conds.push(sql`action = ${p.action}`);
  if (p.key) conds.push(sql`work_key = ${p.key}`);
  if (p.from && /^\d{4}-\d{2}-\d{2}$/.test(p.from)) conds.push(sql`(at AT TIME ZONE 'Asia/Dhaka')::date >= ${p.from}::date`);
  if (p.to && /^\d{4}-\d{2}-\d{2}$/.test(p.to)) conds.push(sql`(at AT TIME ZONE 'Asia/Dhaka')::date <= ${p.to}::date`);
  const rows = Array.from(await db.execute(sql`SELECT * FROM production_log WHERE ${sql.join(conds, sql` AND `)} ORDER BY id DESC LIMIT 500`)) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: Number(r.id), at: new Date(String(r.at)).toISOString(), user: String(r.user_name), key: String(r.work_key), type: String(r.work_type),
    sku: String(r.sku), action: String(r.action), details: String(r.details),
  }));
}
