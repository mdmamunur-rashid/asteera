import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq, like, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { canViewAllOrders, getSession, resolvePermissions } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ results: [] }, { status: 401 });

  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json({ results: [] });

  const [dbUser] = await db.select().from(schema.users).where(eq(schema.users.id, s.uid)).limit(1);
  const liveSession = dbUser
    ? { uid: dbUser.id, name: dbUser.name, role: dbUser.role, permissions: resolvePermissions(dbUser.role, dbUser.permissions) }
    : s;
  const restrictOwner = !canViewAllOrders(liveSession) ? liveSession.name : "";

  const term = `%${q}%`;
  const searchCond = or(
    like(schema.orders.invoiceNo, term),
    like(schema.orders.websiteOrderNo, term),
    like(schema.orders.phone, term),
    like(schema.orders.customerName, term),
    like(schema.orders.trackingNo, term),
  );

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
    .where(restrictOwner ? and(eq(schema.orders.initiateBy, restrictOwner), searchCond) : searchCond)
    .orderBy(desc(schema.orders.id))
    .limit(12);

  return NextResponse.json({ results: rows });
}
