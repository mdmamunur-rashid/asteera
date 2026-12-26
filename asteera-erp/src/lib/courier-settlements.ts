import { inArray, sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * What each courier parcel (consignment) has already paid out through a payment CSV, so uploading the same file again
 * deposits and records only the difference. Own table, created on first use.
 */
let ensured: Promise<void> | null = null;
export function ensureSettlementTable(): Promise<void> {
  ensured ??= db
    .execute(sql`CREATE TABLE IF NOT EXISTS courier_settlements (
      consignment VARCHAR(80) PRIMARY KEY,
      order_id INTEGER NOT NULL,
      payout NUMERIC(12,2) NOT NULL DEFAULT 0,
      fee NUMERIC(12,2) NOT NULL DEFAULT 0,
      at TIMESTAMP NOT NULL DEFAULT NOW()
    )`)
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

export type Settled = { consignment: string; orderId: number; payout: number; fee: number };

export async function getSettlements(orderIds: number[]): Promise<Settled[]> {
  await ensureSettlementTable();
  if (orderIds.length === 0) return [];
  const rows = Array.from(await db.execute(sql`SELECT consignment, order_id, payout, fee FROM courier_settlements WHERE ${inArray(sql`order_id`, orderIds)}`)) as Record<string, unknown>[];
  return rows.map((r) => ({ consignment: String(r.consignment), orderId: Number(r.order_id), payout: Number(r.payout) || 0, fee: Number(r.fee) || 0 }));
}
