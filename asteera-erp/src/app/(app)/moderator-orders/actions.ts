"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { canViewAllOrders, extractAllowedPages, requireSession, resolvePermissions } from "@/lib/auth";
import { detectDistrict } from "@/lib/bd-districts";
import { tracked } from "@/lib/edit-log";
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

/** Saves an inline edit of one order still waiting for review. */
export async function updateModeratorOrder(f: FormData): Promise<{ ok: boolean; error?: string }> {
  const s = await requireSession();
  const [dbUser] = await db.select().from(schema.users).where(eq(schema.users.id, s.uid)).limit(1);
  const live = dbUser
    ? { uid: dbUser.id, name: dbUser.name, role: dbUser.role, permissions: resolvePermissions(dbUser.role, dbUser.permissions) }
    : s;

  const id = Number(f.get("id"));
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id)).limit(1);
  if (!o || o.status !== "New") return { ok: false, error: "This order is no longer waiting for review." };
  if (!canViewAllOrders(live) && o.initiateBy.trim().toLowerCase() !== live.name.trim().toLowerCase()) {
    return { ok: false, error: "You can only edit your own orders." };
  }

  const text = (key: string, max: number) => str(f, key).slice(0, max);
  const amount = (key: string) => Math.max(0, Number(str(f, key).replace(/,/g, "")) || 0);
  const customerName = text("customerName", 160);
  if (!customerName) return { ok: false, error: "Customer name is required." };

  const pageName = text("pageName", 120);
  const allowed = live.role.toLowerCase() === "admin" ? [] : extractAllowedPages(live.permissions).map((p) => p.toLowerCase());
  if (allowed.length > 0 && (!allowed.includes(o.pageName.toLowerCase()) || !allowed.includes(pageName.toLowerCase()))) {
    return { ok: false, error: "You do not have access to that page." };
  }

  const address = text("address", 400);
  let district = text("district", 80);
  if (address !== o.address && district === o.district) district = detectDistrict(address) || district;

  const productSku = text("productSku", 160);
  const productQty = text("productQty", 80);
  const total = amount("total"), paid = amount("paid"), deliveryCharge = amount("deliveryCharge");
  const productChanged = productSku !== o.productSku || productQty !== o.productQty;
  const priceChanged = total !== o.total || deliveryCharge !== o.deliveryCharge;

  // Order lines drive stock and the invoice, so they are rebuilt whenever the product or price changes.
  let lines: { itemId: number; qty: number; catalog: number }[] = [];
  let productNameList = o.productNameList;
  if (productChanged) {
    const skus = productSku.split(/[,/]+/).map((x) => x.trim()).filter(Boolean);
    const qtys = productQty.split(/[,/]+/).map((x) => Math.max(1, Number(x.trim()) || 1));
    const items = await db.select().from(schema.items);
    const bySku = new Map(items.map((i) => [i.sku.trim().toLowerCase(), i]));
    const unknown = skus.filter((k) => !bySku.has(k.toLowerCase()));
    if (skus.length === 0 || unknown.length > 0) {
      return { ok: false, error: unknown.length ? `Unknown SKU: ${unknown.join(", ")}` : "Enter at least one SKU." };
    }
    lines = skus.map((k, i) => {
      const item = bySku.get(k.toLowerCase())!;
      const qty = skus.length === 1 ? (qtys[0] || 1) : (qtys.length === skus.length ? qtys[i] : 1);
      return { itemId: item.id, qty, catalog: item.salePrice };
    });
    productNameList = skus.map((k) => bySku.get(k.toLowerCase())!.name).join(" / ").slice(0, 400);
  } else if (priceChanged) {
    lines = await db.select({ itemId: schema.orderLines.itemId, qty: schema.orderLines.qty, catalog: schema.items.salePrice })
      .from(schema.orderLines).innerJoin(schema.items, eq(schema.items.id, schema.orderLines.itemId)).where(eq(schema.orderLines.orderId, id));
  }

  // Same rule as a new order: the total is the agreed price, anything under the catalogue price is discount.
  const subtotal = lines.reduce((sum, l) => sum + l.qty * l.catalog, 0);
  const discount = lines.length > 0 ? Math.max(0, subtotal + deliveryCharge - total) : o.discount;
  const extra = lines.length > 0 ? total - (subtotal + deliveryCharge) : 0;
  const priced = lines.map((l, i) => ({
    orderId: id, itemId: l.itemId, qty: l.qty,
    price: i === 0 && extra > 0 && l.qty > 0 ? Number((l.catalog + extra / l.qty).toFixed(2)) : l.catalog,
  }));

  await tracked(live.name, "moderator orders", [id], () => db.transaction(async (tx) => {
    await tx.update(schema.orders).set({
      customerName, pageName, address, district, productSku, productQty, productNameList,
      phone: text("phone", 30),
      size: text("size", 80),
      note: text("note", 400),
      courier: text("courier", 30),
      total, paid, deliveryCharge, discount,
    }).where(eq(schema.orders.id, id));
    if (priced.length > 0) {
      await tx.delete(schema.orderLines).where(eq(schema.orderLines.orderId, id));
      await tx.insert(schema.orderLines).values(priced);
    }
  }));

  revalidatePath("/moderator-orders");
  revalidatePath("/sales");
  revalidatePath(`/sales/${id}`);
  revalidatePath("/sheet-edit");
  return { ok: true };
}
