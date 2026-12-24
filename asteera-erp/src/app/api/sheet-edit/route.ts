import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getSession } from "@/lib/auth";
import { detectDistrict } from "@/lib/bd-districts";
import { ORDER_STATUSES } from "@/lib/util";

export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: { changes?: Record<string, unknown>[] };
  try {
    body = (await req.json()) as { changes?: Record<string, unknown>[] };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const rows = Array.isArray(body?.changes) ? body.changes : [];
  if (rows.length === 0) {
    return NextResponse.json({ ok: true, savedIds: [] });
  }

  const savedIds: number[] = [];
  await db.transaction(async (tx) => {
    for (const r of rows) {
      const id = Number(r.id);
      if (!id) continue;
      const st = String(r.status ?? "Billed");
      await tx.update(schema.orders).set({
        queryNo: String(r.queryNo ?? "").trim(),
        websiteOrderNo: String(r.websiteOrderNo ?? "").trim(),
        initiateBy: String(r.initiateBy ?? "").trim(),
        pageName: String(r.pageName ?? "").trim(),
        date: String(r.date ?? "").slice(0, 10),
        productNameList: String(r.productNameList ?? "").trim(),
        productSku: String(r.productSku ?? "").trim(),
        productQty: String(r.productQty ?? "").trim(),
        size: String(r.size ?? "").trim(),
        total: Number(r.total) || 0,
        deliveryCharge: Number(r.deliveryCharge) || 0,
        paid: Number(r.paid) || 0,
        discount: Number(r.discount) || 0,
        note: String(r.note ?? "").trim(),
        paymentMode: String(r.paymentMode) === "Paid" ? "Paid" : "COD",
        customerName: String(r.customerName ?? "").trim(),
        phone: String(r.phone ?? "").trim(),
        address: String(r.address ?? "").trim(),
        district: String(r.district ?? "").trim() || detectDistrict(String(r.address ?? "")),
        status: ORDER_STATUSES.includes(st) || st === "" ? st : "Billed",
        courier: String(r.courier ?? "").trim(),
        invoiceNo: String(r.invoiceNo ?? "").trim(),
        trackingNo: String(r.trackingNo ?? "").trim(),
        billDate: String(r.billDate ?? "").slice(0, 10),
        courierPaid: Number(r.courierPaid) || 0,
      }).where(eq(schema.orders.id, id));
      savedIds.push(id);
    }
  });

  revalidatePath("/sales");
  revalidatePath("/wholesale");
  revalidatePath("/sheet-edit");

  return NextResponse.json({ ok: true, savedIds });
}
