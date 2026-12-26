import { detectDistrict } from "./bd-districts";
import { pathaoRequest } from "./integrations";

/**
 * City / zone for PRICE QUESTIONS ONLY, worked out from the order's district and address, for orders without a saved
 * location (the old Pathao API cannot read an address). It is never saved to the order, so booking a consignment
 * never uses a guess.
 */
export type GuessedLoc = { cityId: number; zoneId: number; cityName: string; zoneName: string };

type Item = { id: number; name: string };
const cache = new Map<string, { exp: number; items: Item[] }>();
const TTL = 12 * 3600_000;

async function list(pageName: string, path: string, idKey: string, nameKey: string): Promise<Item[]> {
  const hit = cache.get(path);
  if (hit && hit.exp > Date.now()) return hit.items;
  const r = await pathaoRequest(pageName, "GET", path);
  if (!r.ok) return [];
  const rows = (r.json.data as { data?: Record<string, unknown>[] } | undefined)?.data ?? [];
  const items = rows.map((x) => ({ id: Number(x[idKey]), name: String(x[nameKey] ?? "").trim() })).filter((x) => x.id > 0 && x.name);
  if (items.length) cache.set(path, { exp: Date.now() + TTL, items });
  return items;
}

const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9ঀ-৿]+/g, " ").trim()} `;
/** One spelling per district, so Pathao's "Comilla" matches "Cumilla". */
const canon = (name: string) => (/b\.?\s*baria/i.test(name) ? "Brahmanbaria" : detectDistrict(name) || name.trim()).toLowerCase();

export async function guessOrderLoc(pageName: string, district: string, address: string): Promise<GuessedLoc | null> {
  const wanted = (district ?? "").trim() || detectDistrict(address ?? "");
  if (!wanted) return null;
  const cities = await list(pageName, "/aladdin/api/v1/city-list", "city_id", "city_name");
  const target = canon(wanted);
  const city = cities.find((c) => c.name.toLowerCase() === wanted.toLowerCase()) ?? cities.find((c) => canon(c.name) === target);
  if (!city) return null;
  const zones = await list(pageName, `/aladdin/api/v1/cities/${city.id}/zone-list`, "zone_id", "zone_name");
  const hay = words(address ?? "");
  const named = zones.filter((z) => words(z.name).trim() && hay.includes(words(z.name))).sort((a, b) => b.name.length - a.name.length)[0];
  const zone = named ?? zones.find((z) => /sadar/i.test(z.name)) ?? zones[0];
  return zone ? { cityId: city.id, zoneId: zone.id, cityName: city.name, zoneName: zone.name } : null;
}
