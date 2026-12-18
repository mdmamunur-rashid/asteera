import { NextResponse, type NextRequest } from "next/server";
import { desc, like, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { getSession } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ results: [] }, { status: 401 });

  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json({ results: [] });

  const term = `%${q}%`;
  const rows = await db
    .select({
      id: schema.orders.id,
      invoiceNo: schema.orders.invoiceNo,
      websiteOrderNo: schema.orders.websiteOrderNo,
      customerName: schema.orders.customerName,
      phone: schema.orders.phone,
      status: schema.orders.status,
      total: schema.orders.total,
      trackingNo: schema.orders.trackingNo,
      pageName: schema.orders.pageName,
    })
    .from(schema.orders)
    .where(
      or(
        like(schema.orders.invoiceNo, term),
        like(schema.orders.websiteOrderNo, term),
        like(schema.orders.phone, term),
        like(schema.orders.customerName, term),
        like(schema.orders.trackingNo, term),
      ),
    )
    .orderBy(desc(schema.orders.id))
    .limit(12);

  return NextResponse.json({ results: rows });
}
