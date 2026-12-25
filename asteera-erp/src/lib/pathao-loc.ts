import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Per-order Pathao delivery location (city / zone / area). Kept in its own table, created on first use, so no existing
 * table changes and nothing has to be migrated by hand on deploy.
 */
export type OrderLoc = { cityId: number; zoneId: number; areaId: number | null; cityName: string; zoneName: string; areaName: string };

let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ensured ??= db
    .execute(sql`CREATE TABLE IF NOT EXISTS order_pathao_loc (
      order_id INTEGER PRIMARY KEY,
      city_id INTEGER NOT NULL,
      zone_id INTEGER NOT NULL,
      area_id INTEGER,
      city_name VARCHAR(120) NOT NULL DEFAULT '',
      zone_name VARCHAR(160) NOT NULL DEFAULT '',
      area_name VARCHAR(160) NOT NULL DEFAULT ''
    )`)
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

export async function getOrderLoc(orderId: number): Promise<OrderLoc | null> {
  await ensureTable();
  const rows = Array.from(await db.execute(sql`SELECT city_id, zone_id, area_id, city_name, zone_name, area_name FROM order_pathao_loc WHERE order_id = ${orderId}`)) as Record<string, unknown>[];
  const r = rows[0];
  if (!r) return null;
  return {
    cityId: Number(r.city_id), zoneId: Number(r.zone_id), areaId: r.area_id == null ? null : Number(r.area_id),
    cityName: String(r.city_name ?? ""), zoneName: String(r.zone_name ?? ""), areaName: String(r.area_name ?? ""),
  };
}

export async function saveOrderLoc(orderId: number, l: OrderLoc): Promise<void> {
  await ensureTable();
  await db.execute(sql`INSERT INTO order_pathao_loc (order_id, city_id, zone_id, area_id, city_name, zone_name, area_name)
    VALUES (${orderId}, ${l.cityId}, ${l.zoneId}, ${l.areaId}, ${l.cityName}, ${l.zoneName}, ${l.areaName})
    ON CONFLICT (order_id) DO UPDATE SET city_id = EXCLUDED.city_id, zone_id = EXCLUDED.zone_id, area_id = EXCLUDED.area_id,
      city_name = EXCLUDED.city_name, zone_name = EXCLUDED.zone_name, area_name = EXCLUDED.area_name`);
}

export async function clearOrderLoc(orderId: number): Promise<void> {
  await ensureTable();
  await db.execute(sql`DELETE FROM order_pathao_loc WHERE order_id = ${orderId}`);
}
