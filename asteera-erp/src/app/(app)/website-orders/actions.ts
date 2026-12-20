"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { detectDistrict } from "@/lib/bd-districts";
import { nextInvoiceNo } from "@/lib/queries";
import { num, str, today } from "@/lib/util";

export async function createManualWebsiteOrder(f: FormData) {
  await requireSession();
  const customerName = str(f, "customerName") || "Website Customer";
  const phone = str(f, "phone");
  const address = str(f, "address");
  const district = str(f, "district") || detectDistrict(address);
  const pageName = str(f, "pageName") || "Asteera";
  const websiteOrderNo = str(f, "websiteOrderNo");
  const productSku = str(f, "productSku");
  const productNameList = str(f, "productNameList");
  const productQty = str(f, "productQty") || "1";
  const size = str(f, "size");
  const deliveryCharge = f.get("deliveryCharge") !== null && str(f, "deliveryCharge") !== ""
    ? num(f, "deliveryCharge")
    : (district.toLowerCase().includes("dhaka") ? 70 : 130);
  const discount = num(f, "discount");
  const paid = num(f, "paid");
  const total = num(f, "total");
  const note = str(f, "note");

  const invoiceNo = await nextInvoiceNo();
  await db.insert(schema.orders).values({
    invoiceNo,
    websiteOrderNo,
    initiateBy: "Website",
    pageName,
    date: str(f, "date") || today(),
    customerName,
    phone,
    address,
    district,
    productSku,
    productNameList,
    productQty,
    size,
    status: "", // Blank status in Website Orders Queue
    paymentMode: paid > 0 && paid >= total ? "Paid" : "COD",
    deliveryCharge,
    discount,
    total,
    paid,
    note,
  });

  revalidatePath("/website-orders");
  revalidatePath("/sales");
  redirect(`/website-orders?site=${encodeURIComponent(pageName)}&ok=Website+order+added+with+blank+status`);
}

export async function updateWebsiteOrder(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (!id) redirect("/website-orders?error=Invalid+order");

  const address = str(f, "address");
  const district = str(f, "district") || detectDistrict(address);
  const deliveryCharge = num(f, "deliveryCharge");
  const discount = num(f, "discount");
  const paid = num(f, "paid");
  const total = num(f, "total");

  await db.update(schema.orders).set({
    websiteOrderNo: str(f, "websiteOrderNo"),
    pageName: str(f, "pageName") || "Website",
    date: str(f, "date") || undefined,
    customerName: str(f, "customerName") || "Website Customer",
    phone: str(f, "phone"),
    address,
    district,
    productSku: str(f, "productSku"),
    productNameList: str(f, "productNameList"),
    productQty: str(f, "productQty"),
    size: str(f, "size"),
    deliveryCharge,
    discount,
    paid,
    total,
    paymentMode: str(f, "paymentMode") === "Paid" ? "Paid" : "COD",
    note: str(f, "note"),
  }).where(eq(schema.orders.id, id));

  revalidatePath("/website-orders");
  revalidatePath("/sheet-edit");
  revalidatePath("/sales");
  redirect("/website-orders?ok=Website+order+updated");
}

export async function sendToOrderSheet(f: FormData) {
  await requireSession();
  const mode = str(f, "mode"); // "selected" | "all"
  const overridePage = str(f, "targetPageName");
  const siteFilter = str(f, "siteFilter");
  const rawReturn = str(f, "returnTo");
  const backTo = rawReturn.startsWith("/") ? rawReturn : (siteFilter ? `/website-orders?site=${encodeURIComponent(siteFilter)}` : "/website-orders");
  const ids = f.getAll("ids").map(Number).filter((n) => n > 0);

  let targetIds = ids;
  if (mode === "all") {
    const conds = [eq(schema.orders.status, "")];
    if (siteFilter) conds.push(eq(schema.orders.pageName, siteFilter));
    const pending = await db.select({ id: schema.orders.id })
      .from(schema.orders)
      .where(conds.length > 1 ? and(...conds) : conds[0]);
    targetIds = pending.map((r) => r.id);
  }

  if (targetIds.length === 0) {
    redirect(`${backTo}${backTo.includes("?") ? "&" : "?"}error=No+pending+website+orders+selected`);
  }

  await db.update(schema.orders).set({
    status: "Confirmed",
    ...(overridePage ? { pageName: overridePage } : {}),
  }).where(inArray(schema.orders.id, targetIds));

  revalidatePath("/website-orders");
  revalidatePath("/sheet-edit");
  revalidatePath("/sales");
  redirect(`${backTo}${backTo.includes("?") ? "&" : "?"}ok=${encodeURIComponent(`Sent ${targetIds.length} order(s) to Order Sheet as Confirmed`)}`);
}

export async function deleteWebsiteOrder(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (id > 0) {
    await db.transaction(async (tx) => {
      await tx.delete(schema.orderLines).where(eq(schema.orderLines.orderId, id));
      await tx.delete(schema.orders).where(eq(schema.orders.id, id));
    });
  }
  revalidatePath("/website-orders");
  revalidatePath("/sales");
  redirect("/website-orders?ok=Website+order+deleted");
}
