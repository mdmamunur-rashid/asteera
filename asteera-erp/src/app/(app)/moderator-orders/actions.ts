"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { canViewAllOrders, requireSession, resolvePermissions } from "@/lib/auth";
import { str } from "@/lib/util";

export async function sendModeratorOrdersToSheet(f: FormData) {
  const s = await requireSession();
  const [dbUser] = await db.select().from(schema.users).where(eq(schema.users.id, s.uid)).limit(1);
  const liveSession = dbUser
    ? { uid: dbUser.id, name: dbUser.name, role: dbUser.role, permissions: resolvePermissions(dbUser.role, dbUser.permissions) }
    : s;

  if (!canViewAllOrders(liveSession)) {
    redirect("/moderator-orders?error=Only+Admin+or+permitted+staff+can+send+orders+to+the+Order+Sheet");
  }

  const ids = f.getAll("ids").map(Number).filter((n) => n > 0);
  const rawReturn = str(f, "returnTo");
  const backTo = rawReturn.startsWith("/") ? rawReturn : "/moderator-orders";
  if (ids.length === 0) {
    redirect(`${backTo}${backTo.includes("?") ? "&" : "?"}error=Select+at+least+one+order`);
  }

  // Move to Order Sheet with blank status and NO invoice number yet
  await db
    .update(schema.orders)
    .set({ status: "" })
    .where(and(inArray(schema.orders.id, ids), eq(schema.orders.status, "New")));

  revalidatePath("/moderator-orders");
  revalidatePath("/sheet-edit");
  revalidatePath("/sales");
  redirect(`${backTo}${backTo.includes("?") ? "&" : "?"}ok=${encodeURIComponent(`Sent ${ids.length} order(s) to Order Sheet (unbilled)`)}`);
}
