import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * "Knocks": notifications telling a specific user that an issue needs them. Own table, created on first use,
 * so nothing has to be migrated by hand on deploy.
 */
let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ensured ??= db
    .execute(sql`CREATE TABLE IF NOT EXISTS issue_pings (
      id SERIAL PRIMARY KEY,
      issue_id INTEGER NOT NULL,
      to_name VARCHAR(120) NOT NULL,
      by_name VARCHAR(120) NOT NULL DEFAULT '',
      kind VARCHAR(20) NOT NULL DEFAULT 'assigned',
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      seen SMALLINT NOT NULL DEFAULT 0
    )`)
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

export async function addPing(issueId: number, to: string, by: string, kind: "assigned" | "knock"): Promise<void> {
  if (!to.trim() || !(issueId > 0)) return;
  await ensureTable();
  await db.execute(sql`INSERT INTO issue_pings (issue_id, to_name, by_name, kind) VALUES (${issueId}, ${to.trim()}, ${by}, ${kind})`);
}

export type Ping = { id: number; issueId: number; kind: string; by: string; at: string; issueType: string; invoiceNo: string; note: string };

export async function unreadFor(name: string): Promise<{ count: number; items: Ping[] }> {
  try {
    await ensureTable();
    const rows = Array.from(await db.execute(sql`
      SELECT p.id, p.issue_id, p.kind, p.by_name, p.created_at, i.issue_type, i.invoice_no, i.note
      FROM issue_pings p JOIN courier_issues i ON i.id = p.issue_id
      WHERE p.to_name = ${name} AND p.seen = 0 AND i.status = 'Open'
      ORDER BY p.id DESC LIMIT 30`)) as Record<string, unknown>[];
    const items = rows.map((r) => ({
      id: Number(r.id), issueId: Number(r.issue_id), kind: String(r.kind), by: String(r.by_name),
      at: new Date(String(r.created_at)).toISOString(), issueType: String(r.issue_type), invoiceNo: String(r.invoice_no), note: String(r.note),
    }));
    return { count: items.length, items };
  } catch {
    return { count: 0, items: [] };
  }
}

export async function markSeen(name: string, ids?: number[]): Promise<void> {
  await ensureTable();
  if (ids && ids.length) await db.execute(sql`UPDATE issue_pings SET seen = 1 WHERE to_name = ${name} AND id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`);
  else await db.execute(sql`UPDATE issue_pings SET seen = 1 WHERE to_name = ${name}`);
}
