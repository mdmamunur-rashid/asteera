import { sql } from "drizzle-orm";
import { db } from "@/db";

/** The taka rate of a dollar on each campaign entry. Own table, created on first use. */
let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ensured ??= db
    .execute(sql`CREATE TABLE IF NOT EXISTS campaign_rates (campaign_id INTEGER PRIMARY KEY, rate NUMERIC(12,4) NOT NULL)`)
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

/** campaign id -> rate */
export async function getCampaignRates(): Promise<Map<number, number>> {
  await ensureTable();
  const rows = Array.from(await db.execute(sql`SELECT campaign_id, rate FROM campaign_rates`)) as Record<string, unknown>[];
  return new Map(rows.map((r) => [Number(r.campaign_id), Number(r.rate) || 0]));
}

/** A rate of 0 removes the entry's own rate, so the default applies to it. */
export async function setCampaignRate(id: number, rate: number): Promise<void> {
  await ensureTable();
  if (!(rate > 0)) await db.execute(sql`DELETE FROM campaign_rates WHERE campaign_id = ${id}`);
  else await db.execute(sql`INSERT INTO campaign_rates (campaign_id, rate) VALUES (${id}, ${rate})
    ON CONFLICT (campaign_id) DO UPDATE SET rate = EXCLUDED.rate`);
}
