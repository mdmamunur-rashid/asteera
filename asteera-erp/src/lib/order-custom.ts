import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Values of user-created blank columns in the Order Sheet (key = "custom_xxxx"). Own table, created on first use,
 * so adding a column never changes the orders table.
 */
export const SHEET_LAYOUT_KEY = "order_sheet_layout";

let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ensured ??= db
    .execute(sql`CREATE TABLE IF NOT EXISTS order_custom_cells (
      order_id INTEGER NOT NULL,
      col_key VARCHAR(60) NOT NULL,
      value TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (order_id, col_key)
    )`)
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

/** order id -> { custom_key: value }. Never throws. */
export async function getCustomCells(): Promise<Map<number, Record<string, string>>> {
  const m = new Map<number, Record<string, string>>();
  try {
    await ensureTable();
    const rows = Array.from(await db.execute(sql`SELECT order_id, col_key, value FROM order_custom_cells`)) as Record<string, unknown>[];
    for (const r of rows) {
      const id = Number(r.order_id);
      (m.get(id) ?? m.set(id, {}).get(id)!)[String(r.col_key)] = String(r.value ?? "");
    }
  } catch {
    /* ignore */
  }
  return m;
}

/** Saves every custom_* value found on the given row objects. */
export async function saveCustomCellsFromRows(rows: { id: number; row: Record<string, unknown> }[]): Promise<void> {
  const writes: { id: number; key: string; value: string }[] = [];
  for (const { id, row } of rows) {
    for (const [k, v] of Object.entries(row)) {
      if (/^custom_[A-Za-z0-9_]{1,50}$/.test(k)) writes.push({ id, key: k, value: String(v ?? "").slice(0, 2000) });
    }
  }
  if (writes.length === 0) return;
  await ensureTable();
  for (const w of writes) {
    await db.execute(sql`INSERT INTO order_custom_cells (order_id, col_key, value) VALUES (${w.id}, ${w.key}, ${w.value})
      ON CONFLICT (order_id, col_key) DO UPDATE SET value = EXCLUDED.value`);
  }
}
