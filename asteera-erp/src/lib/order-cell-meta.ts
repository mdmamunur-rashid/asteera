import { sql } from "drizzle-orm";
import { db } from "@/db";

/** Per-cell formatting and notes of the Order Sheet. Own table, created on first use. */
export type CellFmt = { b?: 1; i?: 1; u?: 1; c?: string; bg?: string; al?: "left" | "center" | "right"; nf?: "comma" | "taka" };
export type CellMeta = { fmt?: CellFmt; note?: string; noteBy?: string; noteAt?: string };
export type MetaMap = Record<number, Record<string, CellMeta>>;

let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ensured ??= db
    .execute(sql`CREATE TABLE IF NOT EXISTS order_cell_meta (
      order_id INTEGER NOT NULL,
      col_key VARCHAR(60) NOT NULL,
      fmt TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      note_by VARCHAR(120) NOT NULL DEFAULT '',
      note_at VARCHAR(40) NOT NULL DEFAULT '',
      PRIMARY KEY (order_id, col_key)
    )`)
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

export async function getCellMeta(): Promise<MetaMap> {
  const out: MetaMap = {};
  try {
    await ensureTable();
    const rows = Array.from(await db.execute(sql`SELECT order_id, col_key, fmt, note, note_by, note_at FROM order_cell_meta`)) as Record<string, unknown>[];
    for (const r of rows) {
      const m: CellMeta = {};
      try { const f = JSON.parse(String(r.fmt || "{}")); if (f && Object.keys(f).length) m.fmt = f; } catch { /* ignore */ }
      if (String(r.note)) { m.note = String(r.note); m.noteBy = String(r.note_by); m.noteAt = String(r.note_at); }
      if (m.fmt || m.note) (out[Number(r.order_id)] ??= {})[String(r.col_key)] = m;
    }
  } catch { /* ignore */ }
  return out;
}

const COLOR = /^#[0-9a-fA-F]{6}$/;
export function cleanFmt(f: unknown): CellFmt {
  const x = (f && typeof f === "object" ? f : {}) as Record<string, unknown>;
  const o: CellFmt = {};
  if (x.b) o.b = 1;
  if (x.i) o.i = 1;
  if (x.u) o.u = 1;
  if (typeof x.c === "string" && COLOR.test(x.c)) o.c = x.c;
  if (typeof x.bg === "string" && COLOR.test(x.bg)) o.bg = x.bg;
  if (x.al === "left" || x.al === "center" || x.al === "right") o.al = x.al;
  if (x.nf === "comma" || x.nf === "taka") o.nf = x.nf;
  return o;
}

/** Sets a cell's format and/or note. `fmt` undefined = leave; `note` undefined = leave; empty fmt / "" note clears. */
export async function setCellMeta(id: number, key: string, patch: { fmt?: CellFmt; note?: string }, user: string): Promise<CellMeta | null> {
  await ensureTable();
  const cur = (Array.from(await db.execute(sql`SELECT fmt, note, note_by, note_at FROM order_cell_meta WHERE order_id = ${id} AND col_key = ${key}`)) as Record<string, unknown>[])[0];
  let fmtObj: CellFmt = {};
  try { fmtObj = JSON.parse(String(cur?.fmt || "{}")); } catch { /* ignore */ }
  let note = String(cur?.note ?? ""), by = String(cur?.note_by ?? ""), at = String(cur?.note_at ?? "");
  if (patch.fmt !== undefined) fmtObj = cleanFmt(patch.fmt);
  if (patch.note !== undefined) { note = patch.note.trim().slice(0, 1000); by = note ? user : ""; at = note ? new Date().toISOString().slice(0, 16).replace("T", " ") : ""; }
  const fmtText = Object.keys(fmtObj).length ? JSON.stringify(fmtObj) : "";
  if (!fmtText && !note) {
    await db.execute(sql`DELETE FROM order_cell_meta WHERE order_id = ${id} AND col_key = ${key}`);
    return null;
  }
  await db.execute(sql`INSERT INTO order_cell_meta (order_id, col_key, fmt, note, note_by, note_at)
    VALUES (${id}, ${key}, ${fmtText}, ${note}, ${by}, ${at})
    ON CONFLICT (order_id, col_key) DO UPDATE SET fmt = EXCLUDED.fmt, note = EXCLUDED.note, note_by = EXCLUDED.note_by, note_at = EXCLUDED.note_at`);
  return { ...(fmtText ? { fmt: fmtObj } : {}), ...(note ? { note, noteBy: by, noteAt: at } : {}) };
}
