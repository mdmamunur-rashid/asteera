"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { normalizeLogoUrl } from "@/lib/settings";
import { ALL_STATUSES, str } from "@/lib/util";
import { saveOrderCosts } from "@/lib/order-costs";
import { autoCharges, chargeIds } from "@/lib/auto-charges";
import { saveCustomCellsFromRows } from "@/lib/order-custom";
import { saveFormulasFromRows } from "@/lib/order-formulas";
import { logDiff, snapshotOrders } from "@/lib/edit-log";

function bdToday(): string {
  return new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
}

export async function generateBills() {
  await requireSession();
  const readyOrders = await db
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.status, "Ready to Bill"), ne(schema.orders.courier, "")))
    .orderBy(asc(schema.orders.id));

  if (readyOrders.length === 0) {
    redirect("/sheet-edit?tab=orders&error=No+orders+with+status+%22Ready+to+Bill%22+and+a+Courier+selected");
  }

  const todayStr = bdToday();
  const datePrefix = todayStr.replace(/-/g, "");
  // Next number = highest suffix already used today + 1 (a plain COUNT collides with the unique invoice index
  // whenever an invoice was deleted or edited, which crashed this action).
  const used = await db.select({ inv: schema.orders.invoiceNo }).from(schema.orders)
    .where(sql`${schema.orders.invoiceNo} LIKE ${datePrefix + "-%"}`);
  let seq = 0;
  for (const u of used) {
    const n = Number(u.inv.slice(datePrefix.length + 1));
    if (Number.isFinite(n) && n > seq) seq = n;
  }

  try {
    await db.transaction(async (tx) => {
      for (const o of readyOrders) {
        let inv = o.invoiceNo.trim();
        if (!inv) {
          seq += 1;
          inv = `${datePrefix}-${String(seq).padStart(3, "0")}`;
        }
        await tx
          .update(schema.orders)
          .set({
            invoiceNo: inv,
            status: "Billed",
            billDate: o.billDate || todayStr,
          })
          .where(eq(schema.orders.id, o.id));
      }
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Could not generate bills";
    redirect(`/sheet-edit?tab=orders&error=${encodeURIComponent(`Generate Bill failed: ${msg.slice(0, 200)}`)}`);
  }

  revalidatePath("/sheet-edit");
  revalidatePath("/sales");
  revalidatePath("/courier/dispatch");
  redirect(`/sheet-edit?tab=orders&ok=${encodeURIComponent(`Generated bills for ${readyOrders.length} order(s) — moved to Billed (Sales & Orders + Courier Dispatch)`)}`);
}

export async function saveSheetChanges(f: FormData) {
  const sess = await requireSession();
  const tab = str(f, "tab");
  const raw = str(f, "changes");
  let rows: Record<string, unknown>[] = [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) rows = parsed;
  } catch {
    redirect(`/sheet-edit?tab=${encodeURIComponent(tab)}&error=Invalid+payload`);
  }
  if (rows.length === 0) redirect(`/sheet-edit?tab=${encodeURIComponent(tab)}&ok=No+changes+to+save`);

  if (tab === "inventory") {
    await db.transaction(async (tx) => {
      for (const r of rows) {
        const id = Number(r.id);
        if (!id) continue;
        await tx.update(schema.items).set({
          sku: String(r.sku ?? "").trim(),
          name: String(r.name ?? "").trim(),
          size: String(r.size ?? "").trim(),
          type: String(r.type ?? "").trim(),
          category: String(r.category ?? "").trim(),
          purchasePrice: Number(r.purchasePrice) || 0,
          salePrice: Number(r.salePrice) || 0,
          reorderLevel: Math.round(Number(r.reorderLevel)) || 5,
          ...(r.imageUrl !== undefined ? { imageUrl: normalizeLogoUrl(String(r.imageUrl)) } : {}),
        }).where(eq(schema.items.id, id));
      }
    });
    revalidatePath("/inventory");
  } else if (tab === "orders") {
    const costUpdates: { id: number; courier?: number; deliveryFee?: number; codCharge?: number }[] = [];
    const customUpdates: { id: number; row: Record<string, unknown> }[] = [];
    const beforeSnap = await snapshotOrders(rows.map((x) => Number(x.id)).filter((n) => n > 0));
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
          district: String(r.district ?? "").trim(),
          status: st === "" || ALL_STATUSES.includes(st) ? st : "",
          courier: String(r.courier ?? "").trim(),
          invoiceNo: String(r.invoiceNo ?? "").trim(),
          trackingNo: String(r.trackingNo ?? "").trim(),
          billDate: String(r.billDate ?? "").slice(0, 10),
          courierPaid: Number(r.courierPaid) || 0,
        }).where(eq(schema.orders.id, id));
        costUpdates.push({
          id,
          ...(r.courierCost !== undefined ? { courier: Number(r.courierCost) || 0 } : {}),
          ...(r.collectedAmount !== undefined ? { collected: Number(r.collectedAmount) || 0 } : {}),
          ...(r.courierFee !== undefined ? { deliveryFee: Number(r.courierFee) || 0 } : {}),
          ...(r.codCharge !== undefined ? { codCharge: Number(r.codCharge) || 0 } : {}),
        });
        customUpdates.push({ id, row: r });
      }
    });
    await saveOrderCosts(costUpdates).catch(() => {});
    await saveCustomCellsFromRows(customUpdates).catch(() => {});
    await saveFormulasFromRows(customUpdates).catch(() => {});
    const afterSnap = await snapshotOrders(customUpdates.map((x) => x.id));
    await logDiff(sess.name, "order sheet", beforeSnap, afterSnap);
    await autoCharges(chargeIds(beforeSnap, afterSnap));
    revalidatePath("/sales");
    revalidatePath("/wholesale");
  } else if (tab === "purchases") {
    await db.transaction(async (tx) => {
      for (const r of rows) {
        const id = Number(r.id);
        if (!id) continue;
        await tx.update(schema.purchaseOrders).set({
          date: String(r.date ?? "").slice(0, 10),
          poNo: String(r.poNo ?? "").trim(),
          supplierId: Number(r.supplierId) || 1,
          paid: Number(r.paid) || 0,
          note: String(r.note ?? "").trim(),
        }).where(eq(schema.purchaseOrders.id, id));
      }
    });
    revalidatePath("/purchases");
  }

  revalidatePath("/sheet-edit");
  redirect(`/sheet-edit?tab=${encodeURIComponent(tab)}&ok=${encodeURIComponent(`Saved ${rows.length} row(s)`)}`);
}
