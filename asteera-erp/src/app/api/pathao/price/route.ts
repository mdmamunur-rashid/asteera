import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { pathaoRequest } from "@/lib/integrations";

export const dynamic = "force-dynamic";

/** POST /api/pathao/price  { page, cityId, zoneId, weight?, deliveryType? } -> Pathao delivery price for that page's store. */
export async function POST(req: NextRequest) {
  if (!(await getSession())) return NextResponse.json({ ok: false, error: "Not signed in" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const cityId = Number(b.cityId), zoneId = Number(b.zoneId);
  const weight = Math.min(10, Math.max(0.5, Number(b.weight) || 0.5));
  const deliveryType = Number(b.deliveryType) === 12 ? 12 : 48;
  if (!(cityId > 0) || !(zoneId > 0)) return NextResponse.json({ ok: false, error: "Choose a city and a zone first." }, { status: 400 });

  const r = await pathaoRequest(String(b.page ?? ""), "POST", "/aladdin/api/v1/merchant/price-plan", (storeId: number) => ({
    store_id: storeId, item_type: 2, delivery_type: deliveryType, item_weight: weight, recipient_city: cityId, recipient_zone: zoneId,
  }));
  if (!r.ok) return NextResponse.json({ ok: false, error: r.message }, { status: 502 });
  if (!r.storeId) return NextResponse.json({ ok: false, error: "Pathao Store ID is missing for this page." }, { status: 400 });
  const d = (r.json.data ?? {}) as Record<string, unknown>;
  return NextResponse.json({
    ok: true,
    price: Number(d.price ?? 0),
    discount: Number(d.discount ?? 0) + Number(d.promo_discount ?? 0),
    additional: Number(d.additional_charge ?? 0),
    finalPrice: Number(d.final_price ?? d.price ?? 0),
    codPercentage: Number(d.cod_percentage ?? 0),
    codEnabled: Boolean(d.cod_enabled),
    raw: r.json, // exact Pathao response, shown in the order page so the fields can be checked
  });
}
