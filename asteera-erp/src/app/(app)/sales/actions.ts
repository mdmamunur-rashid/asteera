"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, isNull, like, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession, extractAllowedPages, resolvePermissions } from "@/lib/auth";
import { detectDistrict } from "@/lib/bd-districts";
import { dispatchMany, dispatchPathao, dispatchSteadfast } from "@/lib/integrations";
import { nextInvoiceNo } from "@/lib/queries";
import { ALL_STATUSES, last10, num, ORDER_STATUSES, parseLines, str, today } from "@/lib/util";
import { logRowEvent, snapshotOrders, tracked } from "@/lib/edit-log";

export type CreateOrderResult = {
  ok: boolean;
  id?: number;
  invoiceNo?: string;
  customerName?: string;
  pageName?: string;
  dupWarn?: string;
  error?: string;
};

export async function createOrderContinuous(f: FormData): Promise<CreateOrderResult> {
  const s = await requireSession();
  const [dbUser] = await db.select().from(schema.users).where(eq(schema.users.id, s.uid)).limit(1);
  const liveRole = (dbUser?.role ?? s.role).toLowerCase();
  const liveName = dbUser?.name ?? s.name;
  const livePerms = dbUser ? resolvePermissions(dbUser.role, dbUser.permissions) : s.permissions;
  const allowedPages = liveRole === "admin" ? [] : extractAllowedPages(livePerms);

  const customerName = str(f, "customerName");
  const pageName = str(f, "pageName");
  const lines = parseLines(str(f, "lines"));
  if (!customerName || lines.length === 0) {
    return { ok: false, error: "Customer name and at least one valid product line are required." };
  }

  if (allowedPages.length > 0 && !allowedPages.some((p) => p.toLowerCase() === pageName.toLowerCase())) {
    return { ok: false, error: `You only have access to enter orders for: ${allowedPages.join(", ")}` };
  }

  const skuSubtotal = lines.reduce((sum, l) => sum + l.qty * l.price, 0);
  const delivery = num(f, "deliveryCharge");
  const grandTotalRaw = f.get("grandTotal");
  const hasGrandTotal = grandTotalRaw !== null && String(grandTotalRaw).trim() !== "" && Number.isFinite(Number(grandTotalRaw));
  // Product price IS the agreed Grand Total (delivery included); discount = SKU price + delivery - total price
  const total = Math.max(0, hasGrandTotal ? Number(grandTotalRaw) : skuSubtotal);
  const discount = Math.max(0, skuSubtotal + delivery - total);
  const adjustedLines = lines.map((l) => ({ ...l }));
  const extraAboveCatalog = total - (skuSubtotal + delivery);
  if (extraAboveCatalog > 0 && adjustedLines.length > 0 && adjustedLines[0].qty > 0) {
    adjustedLines[0].price = Number((adjustedLines[0].price + extraAboveCatalog / adjustedLines[0].qty).toFixed(2));
  }
  // All orders created via POS go to "Orders from Moderator" (status = "New") without an invoice number
  const status = "New";
  const invoiceNo = "";
  const paymentMode = liveRole === "moderator" ? "COD" : (str(f, "paymentMode") === "Paid" ? "Paid" : "COD");

  const orderDate = str(f, "date") || today();
  const phone = str(f, "phone");
  const address = str(f, "address");

  const id = await db.transaction(async (tx) => {
    const [r] = await tx.insert(schema.orders).values({
      invoiceNo, date: orderDate, customerName,
      phone, address, district: str(f, "district") || detectDistrict(address), pageName,
      initiateBy: liveName,
      productSku: str(f, "productSku"), productNameList: str(f, "productNameList"),
      productQty: str(f, "productQty"), size: str(f, "size"), status,
      paymentMode,
      deliveryCharge: delivery, discount, total, paid: num(f, "paid"), note: str(f, "note"),
    }).returning({ id: schema.orders.id });
    await tx.insert(schema.orderLines).values(adjustedLines.map((l) => ({ orderId: r.id, itemId: l.itemId, qty: l.qty, price: l.price })));
    return r.id;
  });

  const p10 = last10(phone);
  let dupWarn = "";
  if (p10.length === 10) {
    const sameDay = await db.select({ id: schema.orders.id, invoiceNo: schema.orders.invoiceNo, phone: schema.orders.phone })
      .from(schema.orders)
      .where(and(eq(schema.orders.date, orderDate), ne(schema.orders.id, id), like(schema.orders.phone, `%${p10.slice(-6)}`)));
    const dups = sameDay.filter((o) => last10(o.phone) === p10);
    if (dups.length > 0) {
      dupWarn = `Duplicate phone (${p10}) found on ${orderDate}: ${dups.map((d) => d.invoiceNo || `#${d.id}`).join(", ")}`;
    }
  }

  revalidatePath("/moderator-orders");
  revalidatePath("/sales");
  revalidatePath("/sheet-edit");
  return { ok: true, id, invoiceNo: `#${id}`, customerName, pageName, dupWarn: dupWarn || undefined };
}

export async function createOrder(f: FormData) {
  const s = await requireSession();
  const [dbUser] = await db.select().from(schema.users).where(eq(schema.users.id, s.uid)).limit(1);
  const liveRole = (dbUser?.role ?? s.role).toLowerCase();
  const liveName = dbUser?.name ?? s.name;
  const livePerms = dbUser ? resolvePermissions(dbUser.role, dbUser.permissions) : s.permissions;
  const allowedPages = liveRole === "admin" ? [] : extractAllowedPages(livePerms);

  const customerName = str(f, "customerName");
  const pageName = str(f, "pageName");
  const lines = parseLines(str(f, "lines"));
  if (!customerName || lines.length === 0) redirect("/sales/new?error=Customer+name+and+at+least+one+valid+line+required");

  if (allowedPages.length > 0 && !allowedPages.some((p) => p.toLowerCase() === pageName.toLowerCase())) {
    redirect(`/sales/new?error=${encodeURIComponent(`You only have access to enter orders for: ${allowedPages.join(", ")}`)}`);
  }

  const subtotal = lines.reduce((s, l) => s + l.qty * l.price, 0);
  const delivery = num(f, "deliveryCharge"), discount = num(f, "discount");
  const total = Math.max(0, subtotal + delivery - discount);
  // Moderators always submit into their brand page as "New" for Admin/Employee preview before sending to Order Sheet
  const isModerator = liveRole === "moderator";
  const status = isModerator ? "New" : (ORDER_STATUSES.includes(str(f, "status")) ? str(f, "status") : "Billed");

  const orderDate = str(f, "date") || today();
  const phone = str(f, "phone");
  const address = str(f, "address");
  const id = await db.transaction(async (tx) => {
    const [r] = await tx.insert(schema.orders).values({
      invoiceNo: await nextInvoiceNo(), date: orderDate, customerName,
      phone, address, district: str(f, "district") || detectDistrict(address), pageName,
      initiateBy: liveName,
      productSku: str(f, "productSku"), productNameList: str(f, "productNameList"),
      productQty: str(f, "productQty"), size: str(f, "size"), status,
      paymentMode: str(f, "paymentMode") === "Paid" ? "Paid" : "COD",
      deliveryCharge: delivery, discount, total, paid: num(f, "paid"), note: str(f, "note"),
    }).returning({ id: schema.orders.id });
    await tx.insert(schema.orderLines).values(lines.map((l) => ({ orderId: r.id, itemId: l.itemId, qty: l.qty, price: l.price })));
    return r.id;
  });

  const p10 = last10(phone);
  let dupWarn = "";
  if (p10.length === 10) {
    const sameDay = await db.select({ id: schema.orders.id, invoiceNo: schema.orders.invoiceNo, phone: schema.orders.phone })
      .from(schema.orders)
      .where(and(eq(schema.orders.date, orderDate), ne(schema.orders.id, id), like(schema.orders.phone, `%${p10.slice(-6)}`)));
    const dups = sameDay.filter((o) => last10(o.phone) === p10);
    if (dups.length > 0) {
      dupWarn = `${isModerator ? "&" : "?"}warn=${encodeURIComponent(`Duplicate phone (${p10}) found on ${orderDate}: ${dups.map((d) => d.invoiceNo).join(", ")}`)}`;
    }
  }
  revalidatePath("/sales");
  revalidatePath("/sheet-edit");
  if (isModerator && pageName) {
    redirect(`/sales?brand=${encodeURIComponent(pageName)}&ok=${encodeURIComponent("Order submitted for review by " + liveName)}${dupWarn}`);
  }
  redirect(`/sales/${id}${dupWarn}`);
}

export async function updateOrder(f: FormData) {
  const sess = await requireSession();
  const id = Number(f.get("id"));
  const customerName = str(f, "customerName");
  const lines = parseLines(str(f, "lines"));
  if (!id || !customerName || lines.length === 0) redirect(`/sales/${id}?error=Customer+name+and+at+least+one+line+required`);

  const subtotal = lines.reduce((s, l) => s + l.qty * l.price, 0);
  const delivery = num(f, "deliveryCharge"), discount = num(f, "discount"), returnCost = num(f, "returnCost");
  const total = Math.max(0, subtotal + delivery - discount + returnCost);
  const status = ALL_STATUSES.includes(str(f, "status")) ? str(f, "status") : "Billed";

  await tracked(sess.name, "order page", [id], () => db.transaction(async (tx) => {
    await tx.update(schema.orders).set({
      date: str(f, "date") || today(),
      customerName,
      phone: str(f, "phone"),
      address: str(f, "address"),
      pageName: str(f, "pageName"),
      status,
      paymentMode: str(f, "paymentMode") === "Paid" ? "Paid" : "COD",
      deliveryCharge: delivery,
      discount,
      returnCost,
      total,
      paid: num(f, "paid"),
      note: str(f, "note"),
    }).where(eq(schema.orders.id, id));
    await tx.delete(schema.orderLines).where(eq(schema.orderLines.orderId, id));
    await tx.insert(schema.orderLines).values(lines.map((l) => ({ orderId: id, itemId: l.itemId, qty: l.qty, price: l.price })));
  }));

  revalidatePath("/sales");
  revalidatePath(`/sales/${id}`);
  redirect(`/sales/${id}?ok=Order+updated`);
}

export async function setOrderStatus(f: FormData) {
  const sess = await requireSession();
  const id = Number(f.get("id")), status = str(f, "status");
  const returnTo = str(f, "returnTo");
  if (ALL_STATUSES.includes(status)) {
    await tracked(sess.name, "sales list", [id], () => db.update(schema.orders).set({
      status,
      courier: str(f, "courier") || undefined,
      trackingNo: str(f, "trackingNo") || undefined,
    }).where(eq(schema.orders.id, id)));
  }
  revalidatePath("/sales");
  revalidatePath("/wholesale");
  revalidatePath(`/sales/${id}`);
  redirect(returnTo.startsWith("/") ? returnTo : `/sales/${id}`);
}

export async function payOrder(f: FormData) {
  const sess = await requireSession();
  const id = Number(f.get("id")), amount = num(f, "amount");
  if (amount > 0) await tracked(sess.name, "order page", [id], () => db.update(schema.orders).set({ paid: sql`${schema.orders.paid} + ${amount}` }).where(eq(schema.orders.id, id)));
  revalidatePath(`/sales/${id}`);
  redirect(`/sales/${id}`);
}

export async function markPrinted(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const toBulkPrint = str(f, "toBulkPrint") === "1";
  await db.update(schema.orders).set({
    printedAt: sql`NOW()`,
    printCount: sql`${schema.orders.printCount} + 1`,
  }).where(eq(schema.orders.id, id));
  revalidatePath("/sales");
  revalidatePath("/wholesale");
  if (toBulkPrint) redirect(`/sales/bulk-print?ids=${id}`);
  redirect(`/sales/${id}`);
}

export async function markAllUnprinted() {
  await requireSession();
  await db.update(schema.orders).set({
    printedAt: sql`NOW()`,
    printCount: sql`${schema.orders.printCount} + 1`,
  }).where(and(isNull(schema.orders.printedAt), ne(schema.orders.invoiceNo, "")));
  revalidatePath("/sales");
  revalidatePath("/sales/bulk-print");
  redirect("/sales/bulk-print?ok=Marked+all+as+printed");
}

export async function sendToSteadfast(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const rawReturn = str(f, "returnTo");
  const backTo = rawReturn.startsWith("/") ? rawReturn : `/sales/${id}`;
  const res = await dispatchSteadfast(id);
  revalidatePath("/sales");
  revalidatePath(`/sales/${id}`);
  redirect(`${backTo}${backTo.includes("?") ? "&" : "?"}${res.ok ? "ok" : "error"}=${encodeURIComponent(res.message)}`);
}

export async function sendToPathao(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const rawReturn = str(f, "returnTo");
  const backTo = rawReturn.startsWith("/") ? rawReturn : `/sales/${id}`;
  const res = await dispatchPathao(id);
  revalidatePath("/sales");
  revalidatePath(`/sales/${id}`);
  redirect(`${backTo}${backTo.includes("?") ? "&" : "?"}${res.ok ? "ok" : "error"}=${encodeURIComponent(res.message)}`);
}

export async function bulkOrderAction(f: FormData) {
  const sess = await requireSession();
  const ids = f.getAll("ids").map(Number).filter((n) => n > 0);
  const action = str(f, "bulkAction");
  const rawReturn = str(f, "returnTo");
  const backTo = rawReturn.startsWith("/") ? rawReturn : "/sales";
  if (ids.length === 0 || !action) redirect(`${backTo}?error=Select+orders+and+an+action`);

  if (action === "print") {
    redirect(`/sales/bulk-print?ids=${ids.join(",")}`);
  }
  if (action === "delete") {
    const [me] = await db.select({ role: schema.users.role }).from(schema.users).where(eq(schema.users.id, sess.uid)).limit(1);
    const back = (key: "ok" | "error", message: string) => `${backTo}${backTo.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(message)}`;
    if (me?.role.toLowerCase() !== "admin") redirect(back("error", "Only an admin can bulk delete orders"));
    const snap = await snapshotOrders(ids);
    await db.transaction(async (tx) => {
      await tx.delete(schema.orderLines).where(inArray(schema.orderLines.orderId, ids));
      await tx.delete(schema.orderReturns).where(inArray(schema.orderReturns.orderId, ids));
      await tx.delete(schema.orders).where(inArray(schema.orders.id, ids));
    });
    await logRowEvent(sess.name, "bulk delete", snap, "row deleted");
    revalidatePath("/sales");
    revalidatePath("/wholesale");
    revalidatePath("/sheet-edit");
    redirect(back("ok", `Deleted ${snap.size} order(s)`));
  }
  if (action === "send_to_sheet") {
    const targetPage = str(f, "targetPageName");
    await tracked(sess.name, "bulk action", ids, () => db.update(schema.orders).set({
      status: "Confirmed",
      ...(targetPage ? { pageName: targetPage } : {}),
    }).where(inArray(schema.orders.id, ids)));
    revalidatePath("/sales");
    revalidatePath("/website-orders");
    revalidatePath("/sheet-edit");
    redirect(`${backTo}${backTo.includes("?") ? "&" : "?"}ok=${encodeURIComponent(`Sent ${ids.length} order(s) to Order Sheet as Confirmed`)}`);
  }
  if (action === "steadfast") {
    const { okCount, errors } = await dispatchMany("Steadfast", ids);
    revalidatePath("/sales");
    revalidatePath("/wholesale");
    redirect(`${backTo}?ok=${encodeURIComponent(`Sent ${okCount}/${ids.length} to Steadfast${errors.length ? ` — Failed: ${errors.slice(0, 2).join("; ")}` : ""}`)}`);
  }
  if (action === "pathao") {
    const { okCount, errors } = await dispatchMany("Pathao", ids);
    revalidatePath("/sales");
    revalidatePath("/wholesale");
    redirect(`${backTo}?ok=${encodeURIComponent(`Sent ${okCount}/${ids.length} to Pathao${errors.length ? ` — Failed: ${errors.slice(0, 2).join("; ")}` : ""}`)}`);
  }
  if (ORDER_STATUSES.includes(action)) {
    await tracked(sess.name, "bulk action", ids, () => db.update(schema.orders).set({ status: action }).where(inArray(schema.orders.id, ids)));
    revalidatePath("/sales");
    revalidatePath("/wholesale");
    redirect(`${backTo}?ok=${encodeURIComponent(`Updated ${ids.length} order(s) to ${action}`)}`);
  }
  redirect(backTo);
}

export async function acceptDuplicate(f: FormData) {
  await requireSession();
  const ids = f.getAll("ids").map(Number).filter((n) => n > 0);
  const rawReturn = str(f, "returnTo");
  const backTo = rawReturn.startsWith("/") ? rawReturn : "/sales";
  if (ids.length > 0) {
    await db.update(schema.orders).set({ dupAccepted: 1 }).where(inArray(schema.orders.id, ids));
  }
  revalidatePath("/sales");
  revalidatePath("/wholesale");
  revalidatePath("/sheet-edit");
  redirect(`${backTo}${backTo.includes("?") ? "&" : "?"}ok=Duplication+accepted+(warning+muted)`);
}

export async function deleteOrder(f: FormData) {
  const sess = await requireSession();
  const id = Number(f.get("id"));
  const rawReturn = str(f, "returnTo");
  const backTo = rawReturn.startsWith("/") ? rawReturn : "/sales";
  if (id > 0) {
    const delSnap = await snapshotOrders([id]);
    await db.transaction(async (tx) => {
      await tx.delete(schema.orderLines).where(eq(schema.orderLines.orderId, id));
      await tx.delete(schema.orderReturns).where(eq(schema.orderReturns.orderId, id));
      await tx.delete(schema.orders).where(eq(schema.orders.id, id));
    });
    await logRowEvent(sess.name, "order deleted", delSnap, "row deleted");
  }
  revalidatePath("/sales");
  revalidatePath("/wholesale");
  revalidatePath("/sheet-edit");
  redirect(`${backTo}${backTo.includes("?") ? "&" : "?"}ok=Order+deleted`);
}

export async function processReturn(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const returnType = str(f, "returnType") === "Full" ? "Full" : "Partial";
  const returnCost = num(f, "returnCost");
  const note = str(f, "note");

  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id)).limit(1);
  if (!o) redirect("/sales");
  const lines = await db.select().from(schema.orderLines).where(eq(schema.orderLines.orderId, id));

  const returnedItems: { lineId: number; itemId: number; qty: number }[] = [];
  if (returnType === "Full") {
    for (const l of lines) {
      returnedItems.push({ lineId: l.id, itemId: l.itemId, qty: l.qty });
    }
    await db.transaction(async (tx) => {
      await tx.update(schema.orderLines).set({ qty: 0 }).where(eq(schema.orderLines.orderId, id));
      await tx.update(schema.orders).set({
        status: "Returned",
        returnCost: o.returnCost + returnCost,
        total: returnCost,
      }).where(eq(schema.orders.id, id));
      await tx.insert(schema.orderReturns).values({
        orderId: id, invoiceNo: o.invoiceNo, returnType: "Full",
        itemsJson: JSON.stringify(returnedItems), returnCost, note,
      });
    });
  } else {
    const lineId = Number(f.get("lineId"));
    const retQty = num(f, "returnQty");
    const target = lines.find((l) => l.id === lineId);
    if (!target || retQty <= 0) redirect(`/sales/${id}?error=Select+line+and+return+quantity`);
    const actualRet = Math.min(target.qty, retQty);
    const newQty = Math.max(0, target.qty - actualRet);
    returnedItems.push({ lineId: target.id, itemId: target.itemId, qty: actualRet });

    await db.transaction(async (tx) => {
      await tx.update(schema.orderLines).set({ qty: newQty }).where(eq(schema.orderLines.id, target.id));
      const newSubtotal = lines.reduce((sum, l) => sum + (l.id === target.id ? newQty : l.qty) * l.price, 0);
      const newTotal = Math.max(0, newSubtotal + o.deliveryCharge - o.discount + o.returnCost + returnCost);
      await tx.update(schema.orders).set({
        returnCost: o.returnCost + returnCost,
        total: newTotal,
      }).where(eq(schema.orders.id, id));
      await tx.insert(schema.orderReturns).values({
        orderId: id, invoiceNo: o.invoiceNo, returnType: "Partial",
        itemsJson: JSON.stringify(returnedItems), returnCost, note,
      });
    });
  }

  revalidatePath(`/sales/${id}`);
  redirect(`/sales/${id}?ok=Return+processed`);
}
