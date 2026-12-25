import { inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCostMap } from "./order-costs";
import { getCustomCells, SHEET_LAYOUT_KEY } from "./order-custom";
import { getSettingsMap } from "./settings";

/**
 * Edit history ("version history", like Google Sheets): who changed which cell of which order, when, from what to what.
 * Own table, created on first use, so nothing has to be migrated by hand on deploy. Logging never breaks a save.
 */
export const ORDER_FIELDS: Record<string, string> = {
  queryNo: "Query No", websiteOrderNo: "Website Order No", initiateBy: "Initiated By", pageName: "Page", date: "Order Date",
  productNameList: "Product Name", productSku: "SKU", productQty: "Qty", size: "Size", total: "Total", deliveryCharge: "Delivery Charge",
  paid: "Paid", discount: "Discount", note: "Note", paymentMode: "Payment Mode", customerName: "Customer Name", phone: "Phone",
  address: "Address", district: "District", status: "Status", courier: "Courier", invoiceNo: "Invoice No", trackingNo: "Tracking No",
  billDate: "Bill Date", courierPaid: "Courier Paid", returnCost: "Return Cost", dupAccepted: "Duplicate accepted",
  courierCost: "Courier Cost", courierFee: "Pathao Delivery Fee", codCharge: "COD Charge",
};
export const NUMERIC_FIELDS = new Set(["total", "deliveryCharge", "paid", "discount", "courierPaid", "returnCost", "dupAccepted", "courierCost", "courierFee", "codCharge"]);

let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ensured ??= (async () => {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS edit_log (
      id SERIAL PRIMARY KEY,
      at TIMESTAMP NOT NULL DEFAULT NOW(),
      user_name VARCHAR(120) NOT NULL DEFAULT '',
      entity_id INTEGER NOT NULL DEFAULT 0,
      ref VARCHAR(80) NOT NULL DEFAULT '',
      field VARCHAR(60) NOT NULL DEFAULT '',
      field_label VARCHAR(120) NOT NULL DEFAULT '',
      old_value TEXT NOT NULL DEFAULT '',
      new_value TEXT NOT NULL DEFAULT '',
      source VARCHAR(30) NOT NULL DEFAULT ''
    )`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS edit_log_entity_idx ON edit_log (entity_id, field)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS edit_log_at_idx ON edit_log (at)`);
  })().catch((e) => { ensured = null; throw e; });
  return ensured;
}

export type Snapshot = Map<number, Record<string, string>>;

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** Current value of every tracked field for the given orders (orders table + courier costs + custom columns). */
export async function snapshotOrders(ids: number[]): Promise<Snapshot> {
  const snap: Snapshot = new Map();
  if (ids.length === 0) return snap;
  try {
    const [rows, costs, custom] = await Promise.all([
      db.select().from(schema.orders).where(inArray(schema.orders.id, ids)),
      getCostMap(),
      getCustomCells(),
    ]);
    for (const o of rows) {
      const rec: Record<string, string> = {};
      for (const k of Object.keys(ORDER_FIELDS)) {
        if (k === "courierCost" || k === "courierFee" || k === "codCharge") continue;
        const v = (o as Record<string, unknown>)[k];
        rec[k] = NUMERIC_FIELDS.has(k) ? String(Number(v) || 0) : str(v);
      }
      const c = costs.get(o.id);
      rec.courierCost = String(c?.courier ?? 0);
      rec.courierFee = String(c?.deliveryFee ?? 0);
      rec.codCharge = String(c?.codCharge ?? 0);
      for (const [k, v] of Object.entries(custom.get(o.id) ?? {})) rec[k] = str(v);
      snap.set(o.id, rec);
    }
  } catch { /* history must never break a save */ }
  return snap;
}

async function customLabels(): Promise<Record<string, string>> {
  try {
    const cfg = await getSettingsMap();
    const raw = JSON.parse(cfg[SHEET_LAYOUT_KEY] || "{}") as { custom?: { key: string; label: string }[] };
    return Object.fromEntries((raw.custom ?? []).map((c) => [c.key, c.label]));
  } catch { return {}; }
}

type Entry = { entityId: number; ref: string; field: string; label: string; oldValue: string; newValue: string };

export async function writeEntries(user: string, source: string, entries: Entry[]): Promise<void> {
  if (entries.length === 0) return;
  try {
    await ensureTable();
    for (const e of entries) {
      await db.execute(sql`INSERT INTO edit_log (user_name, entity_id, ref, field, field_label, old_value, new_value, source)
        VALUES (${user}, ${e.entityId}, ${e.ref.slice(0, 80)}, ${e.field}, ${e.label.slice(0, 120)}, ${e.oldValue.slice(0, 4000)}, ${e.newValue.slice(0, 4000)}, ${source})`);
    }
  } catch { /* ignore */ }
}

/** Compares before/after snapshots and records every changed cell. */
export async function logDiff(user: string, source: string, before: Snapshot, after: Snapshot): Promise<void> {
  try {
    const labels = await customLabels();
    const entries: Entry[] = [];
    for (const [id, b] of before) {
      const a = after.get(id);
      if (!a) continue;
      const ref = a.invoiceNo || a.queryNo || `#${id}`;
      for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
        if ((b[k] ?? "") !== (a[k] ?? "")) {
          entries.push({ entityId: id, ref, field: k, label: ORDER_FIELDS[k] ?? labels[k] ?? k, oldValue: b[k] ?? "", newValue: a[k] ?? "" });
        }
      }
    }
    await writeEntries(user, source, entries);
  } catch { /* ignore */ }
}

/** Runs `change` and records what it changed on those orders. */
export async function tracked<T>(user: string, source: string, ids: number[], change: () => Promise<T>): Promise<T> {
  const before = await snapshotOrders(ids);
  const result = await change();
  const after = await snapshotOrders(ids);
  await logDiff(user, source, before, after);
  // Price or courier changes recalculate the Pathao charges (loaded lazily to avoid an import cycle).
  const { autoCharges, chargeIds } = await import("./auto-charges");
  await autoCharges(chargeIds(before, after));
  return result;
}

export async function logRowEvent(user: string, source: string, snap: Snapshot, label: "row created" | "row deleted"): Promise<void> {
  const entries: Entry[] = [];
  for (const [id, r] of snap) {
    entries.push({ entityId: id, ref: r.invoiceNo || r.queryNo || `#${id}`, field: "_row", label: label === "row created" ? "(row created)" : "(row deleted)", oldValue: "", newValue: [r.customerName, r.phone, r.total].filter(Boolean).join(" · ") });
  }
  await writeEntries(user, source, entries);
}

export type LogRow = { id: number; at: string; user: string; entityId: number; ref: string; field: string; label: string; oldValue: string; newValue: string; source: string };

export async function searchLog(p: { q?: string; user?: string; field?: string; from?: string; to?: string; entityId?: number; limit?: number }): Promise<LogRow[]> {
  try {
    await ensureTable();
    const conds = [sql`TRUE`];
    const q = (p.q ?? "").trim();
    if (q) {
      const like = `%${q}%`;
      const num = q.replace(/^#/, "");
      conds.push(sql`(user_name ILIKE ${like} OR ref ILIKE ${like} OR field_label ILIKE ${like} OR field ILIKE ${like} OR old_value ILIKE ${like} OR new_value ILIKE ${like} OR source ILIKE ${like} OR entity_id::text = ${num})`);
    }
    if (p.user) conds.push(sql`user_name = ${p.user}`);
    if (p.field) conds.push(sql`field = ${p.field}`);
    if (p.from && /^\d{4}-\d{2}-\d{2}$/.test(p.from)) conds.push(sql`at >= ${p.from}::date`);
    if (p.to && /^\d{4}-\d{2}-\d{2}$/.test(p.to)) conds.push(sql`at < (${p.to}::date + INTERVAL '1 day')`);
    if (p.entityId) conds.push(sql`entity_id = ${p.entityId}`);
    const lim = Math.min(1000, Math.max(1, p.limit ?? 300));
    const rows = Array.from(await db.execute(sql`SELECT * FROM edit_log WHERE ${sql.join(conds, sql` AND `)} ORDER BY id DESC LIMIT ${lim}`)) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: Number(r.id), at: new Date(String(r.at)).toISOString(), user: String(r.user_name), entityId: Number(r.entity_id), ref: String(r.ref),
      field: String(r.field), label: String(r.field_label), oldValue: String(r.old_value), newValue: String(r.new_value), source: String(r.source),
    }));
  } catch {
    return [];
  }
}

export async function logFilters(): Promise<{ users: string[]; fields: { field: string; label: string }[] }> {
  try {
    await ensureTable();
    const users = Array.from(await db.execute(sql`SELECT DISTINCT user_name FROM edit_log ORDER BY user_name`)) as Record<string, unknown>[];
    const fields = Array.from(await db.execute(sql`SELECT field, MAX(field_label) AS label FROM edit_log GROUP BY field ORDER BY MAX(field_label)`)) as Record<string, unknown>[];
    return { users: users.map((u) => String(u.user_name)).filter(Boolean), fields: fields.map((f) => ({ field: String(f.field), label: String(f.label) })) };
  } catch {
    return { users: [], fields: [] };
  }
}

export async function getLogRow(id: number): Promise<LogRow | null> {
  await ensureTable();
  const rows = Array.from(await db.execute(sql`SELECT * FROM edit_log WHERE id = ${id}`)) as Record<string, unknown>[];
  const r = rows[0];
  if (!r) return null;
  return {
    id: Number(r.id), at: new Date(String(r.at)).toISOString(), user: String(r.user_name), entityId: Number(r.entity_id), ref: String(r.ref),
    field: String(r.field), label: String(r.field_label), oldValue: String(r.old_value), newValue: String(r.new_value), source: String(r.source),
  };
}
