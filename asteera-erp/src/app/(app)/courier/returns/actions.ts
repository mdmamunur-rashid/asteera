"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { num, str } from "@/lib/util";
import { saveReturnCourierCost } from "@/lib/order-costs";

/** Courier cost of returning a Returned / Partial Delivery order (what the courier charges the business). */
export async function saveReturnCourierCostAction(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (!id) redirect("/courier/returns?error=Invalid+order");
  try {
    await saveReturnCourierCost(id, num(f, "returnCourierCost"));
  } catch {
    redirect("/courier/returns?error=Could+not+save+courier+cost");
  }
  revalidatePath("/courier/returns");
  redirect("/courier/returns?ok=Return+courier+cost+saved");
}

/** A receive date from the form, kept at noon so the day never shifts; null when empty or invalid. */
function parseReceiveDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Corrects the date of a return that was already received. */
export async function saveReturnDateAction(f: FormData) {
  await requireSession();
  const returnId = Number(f.get("returnId"));
  const date = parseReceiveDate(str(f, "receiveDate"));
  if (!returnId || !date) redirect("/courier/returns?error=Invalid+receive+date");
  await db.update(schema.orderReturns).set({ createdAt: date }).where(eq(schema.orderReturns.id, returnId));
  revalidatePath("/courier/returns");
  revalidatePath("/inventory");
  redirect("/courier/returns?ok=Receive+date+updated");
}

export async function receiveReturnOrder(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const returnType = str(f, "returnType") === "Partial" ? "Partial" : "Full";
  const returnSku = str(f, "returnSku");
  const receiveQty = Math.max(0, num(f, "receiveQty"));
  const returnCost = Math.max(0, num(f, "returnCost"));
  const note = str(f, "note");
  const receivedAt = parseReceiveDate(str(f, "receiveDate")) ?? new Date();

  if (!id) redirect("/courier/returns?error=Invalid+order");
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id)).limit(1);
  if (!o) redirect("/courier/returns?error=Order+not+found");

  const lines = await db
    .select({
      id: schema.orderLines.id,
      itemId: schema.orderLines.itemId,
      qty: schema.orderLines.qty,
      price: schema.orderLines.price,
      sku: schema.items.sku,
    })
    .from(schema.orderLines)
    .innerJoin(schema.items, eq(schema.items.id, schema.orderLines.itemId))
    .where(eq(schema.orderLines.orderId, id));

  const returnedItems: { lineId: number; itemId: number; sku: string; qty: number }[] = [];

  await db.transaction(async (tx) => {
    if (returnType === "Full") {
      for (const l of lines) {
        returnedItems.push({ lineId: l.id, itemId: l.itemId, sku: l.sku, qty: l.qty });
      }
      await tx.update(schema.orderLines).set({ qty: 0 }).where(eq(schema.orderLines.orderId, id));
      await tx.update(schema.orders).set({
        status: "Returned",
        returnCost: o.returnCost + returnCost,
        total: returnCost,
      }).where(eq(schema.orders.id, id));
    } else {
      const target = returnSku
        ? lines.find((l) => l.sku.trim().toLowerCase() === returnSku.trim().toLowerCase()) ?? lines[0]
        : lines[0];

      if (target && receiveQty > 0) {
        const actualRet = Math.min(target.qty, receiveQty);
        const newQty = Math.max(0, target.qty - actualRet);
        returnedItems.push({ lineId: target.id, itemId: target.itemId, sku: target.sku, qty: actualRet });
        await tx.update(schema.orderLines).set({ qty: newQty }).where(eq(schema.orderLines.id, target.id));
        const newSubtotal = lines.reduce((sum, l) => sum + (l.id === target.id ? newQty : l.qty) * l.price, 0);
        const newTotal = Math.max(0, newSubtotal + o.deliveryCharge - o.discount + o.returnCost + returnCost);
        await tx.update(schema.orders).set({
          status: "Partial Delivery",
          returnCost: o.returnCost + returnCost,
          total: newTotal,
        }).where(eq(schema.orders.id, id));
      } else {
        await tx.update(schema.orders).set({
          status: "Partial Delivery",
          returnCost: o.returnCost + returnCost,
        }).where(eq(schema.orders.id, id));
      }
    }

    await tx.insert(schema.orderReturns).values({
      orderId: id,
      invoiceNo: o.invoiceNo,
      returnType,
      itemsJson: JSON.stringify(
        returnedItems.length > 0
          ? returnedItems
          : [{ sku: returnSku || o.productSku, qty: receiveQty || 1 }],
      ),
      returnCost,
      note,
      createdAt: receivedAt,
    });
  });

  revalidatePath("/courier/returns");
  revalidatePath("/sales");
  revalidatePath("/sheet-edit");
  revalidatePath("/p-demand");
  revalidatePath("/inventory");
  redirect(`/courier/returns?ok=${encodeURIComponent(`Return received for ${o.invoiceNo}`)}`);
}
