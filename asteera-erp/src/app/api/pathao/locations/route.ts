import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { pathaoRequest } from "@/lib/integrations";

export const dynamic = "force-dynamic";

type Item = { id: number; name: string; home?: boolean };
// City / zone / area lists almost never change: cache them (shared by all merchants).
const cache = new Map<string, { exp: number; items: Item[] }>();
const TTL = 12 * 3600 * 1000;

/** GET /api/pathao/locations?page=<page name>&kind=cities|zones|areas&id=<parent id> */
export async function GET(req: NextRequest) {
  if (!(await getSession())) return NextResponse.json({ ok: false, error: "Not signed in" }, { status: 401 });
  const q = req.nextUrl.searchParams;
  const kind = q.get("kind") ?? "";
  const id = Number(q.get("id") ?? 0);
  const page = q.get("page") ?? "";

  let path = "";
  if (kind === "cities") path = "/aladdin/api/v1/city-list";
  else if (kind === "zones" && id > 0) path = `/aladdin/api/v1/cities/${id}/zone-list`;
  else if (kind === "areas" && id > 0) path = `/aladdin/api/v1/zones/${id}/area-list`;
  else return NextResponse.json({ ok: false, error: "Bad request" }, { status: 400 });

  const key = `${kind}:${id}`;
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return NextResponse.json({ ok: true, items: hit.items });

  const r = await pathaoRequest(page, "GET", path);
  if (!r.ok) return NextResponse.json({ ok: false, error: r.message }, { status: 502 });
  const rows = ((r.json.data as { data?: Record<string, unknown>[] } | undefined)?.data ?? []) as Record<string, unknown>[];
  const items: Item[] = rows
    .map((x) => ({
      id: Number(kind === "cities" ? x.city_id : kind === "zones" ? x.zone_id : x.area_id),
      name: String((kind === "cities" ? x.city_name : kind === "zones" ? x.zone_name : x.area_name) ?? "").trim(),
      home: kind === "areas" ? Boolean(x.home_delivery_available) : undefined,
    }))
    .filter((x) => x.id > 0 && x.name)
    .sort((a, b) => a.name.localeCompare(b.name));
  if (items.length) cache.set(key, { exp: Date.now() + TTL, items });
  return NextResponse.json({ ok: true, items });
}
