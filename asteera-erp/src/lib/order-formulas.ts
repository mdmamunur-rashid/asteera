import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Cell formulas of the Order Sheet. Stored with stable references ({columnKey@orderId}, see lib/formula-refs.ts).
 * Own table, created on first use, so nothing has to be migrated by hand on deploy.
 */
let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ensured ??= db
    .execute(sql`CREATE TABLE IF NOT EXISTS order_cell_formulas (
      order_id INTEGER NOT NULL,
      col_key VARCHAR(60) NOT NULL,
      formula TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (order_id, col_key)
    )`)
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

/** orderId -> columnKey -> stable formula. Never throws. */
export async function getFormulas(): Promise<Record<number, Record<string, string>>> {
  const out: Record<number, Record<string, string>> = {};
  try {
    await ensureTable();
    const rows = Array.from(await db.execute(sql`SELECT order_id, col_key, formula FROM order_cell_formulas`)) as Record<string, unknown>[];
    for (const r of rows) (out[Number(r.order_id)] ??= {})[String(r.col_key)] = String(r.formula);
  } catch { /* ignore */ }
  return out;
}

const KEY = /^[A-Za-z0-9_]{1,60}$/;

/** Replaces the whole formula set of each given row. */
export async function saveRowFormulas(rows: { id: number; formulas: Record<string, string> }[]): Promise<void> {
  if (rows.length === 0) return;
  await ensureTable();
  for (const r of rows) {
    if (!(r.id > 0)) continue;
    await db.execute(sql`DELETE FROM order_cell_formulas WHERE order_id = ${r.id}`);
    for (const [k, f] of Object.entries(r.formulas)) {
      const text = String(f ?? "").trim();
      if (KEY.test(k) && text.startsWith("=")) {
        await db.execute(sql`INSERT INTO order_cell_formulas (order_id, col_key, formula) VALUES (${r.id}, ${k}, ${text.slice(0, 2000)})`);
      }
    }
  }
}

/** Saves the `formulas` object carried by posted rows (rows without one are left untouched). */
export async function saveFormulasFromRows(items: { id: number; row: Record<string, unknown> }[]): Promise<void> {
  const out: { id: number; formulas: Record<string, string> }[] = [];
  for (const { id, row } of items) {
    const f = row.formulas;
    if (f && typeof f === "object" && !Array.isArray(f)) out.push({ id, formulas: f as Record<string, string> });
  }
  await saveRowFormulas(out);
}
