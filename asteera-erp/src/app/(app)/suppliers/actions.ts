"use server";
import { eq, inArray, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { getWorks } from "@/lib/production-works";
import { requireSession } from "@/lib/auth";
import { str } from "@/lib/util";

export async function createSupplier(f: FormData) {
  await requireSession();
  const code = str(f, "code"), name = str(f, "name");
  if (!code || !name) redirect("/suppliers?error=Code+and+name+required");
  try {
    await db.insert(schema.suppliers).values({
      code, name, type: str(f, "type") || "Other", address: str(f, "address"), phone: str(f, "phone"),
    });
  } catch {
    redirect("/suppliers?error=Supplier+code+already+exists");
  }
  revalidatePath("/suppliers");
  redirect("/suppliers?ok=Supplier+added");
}

export async function updateSupplier(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const code = str(f, "code"), name = str(f, "name");
  if (!id || !code || !name) redirect(`/suppliers?edit=${id}&error=Code+and+name+required`);
  try {
    await db.update(schema.suppliers).set({
      code,
      name,
      type: str(f, "type") || "Other",
      phone: str(f, "phone"),
      address: str(f, "address"),
    }).where(eq(schema.suppliers.id, id));
  } catch {
    redirect(`/suppliers?edit=${id}&error=Supplier+code+already+exists`);
  }
  revalidatePath("/suppliers");
  revalidatePath("/purchases");
  revalidatePath("/ledger");
  revalidatePath("/production");
  redirect("/suppliers?ok=Supplier+updated");
}

export async function deleteSupplier(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (!id) redirect("/suppliers");

  const works = await getWorks();
  const [po, led, prod] = await Promise.all([
    db.select({ id: schema.purchaseOrders.id }).from(schema.purchaseOrders).where(eq(schema.purchaseOrders.supplierId, id)).limit(1),
    db.select({ id: schema.ledgerEntries.id }).from(schema.ledgerEntries).where(eq(schema.ledgerEntries.supplierId, id)).limit(1),
    db.select({ id: schema.productionBatches.id }).from(schema.productionBatches)
      .where(or(eq(schema.productionBatches.printSupplierId, id), eq(schema.productionBatches.sewSupplierId, id))).limit(1),
  ]);

  if (po.length > 0 || led.length > 0 || prod.length > 0 || works.some((w) => w.supplierId === id)) {
    redirect("/suppliers?error=Supplier+has+purchase%2C+ledger%2C+or+production+history+and+can%27t+be+deleted");
  }

  await db.delete(schema.suppliers).where(eq(schema.suppliers.id, id));
  revalidatePath("/suppliers");
  redirect("/suppliers?ok=Supplier+deleted");
}

export async function cleanInvalidSuppliers() {
  await requireSession();
  const all = await db.select().from(schema.suppliers);
  const numericOnly = all.filter((s) => /^[\d,.\s-]+$/.test(s.name.trim()));
  if (numericOnly.length === 0) redirect("/suppliers?ok=No+invalid+numeric+rows+found");

  const [pos, leds, prods, fabs] = await Promise.all([
    db.select({ sid: schema.purchaseOrders.supplierId }).from(schema.purchaseOrders),
    db.select({ sid: schema.ledgerEntries.supplierId }).from(schema.ledgerEntries),
    db.select({ p: schema.productionBatches.printSupplierId, s: schema.productionBatches.sewSupplierId }).from(schema.productionBatches),
    db.select({ sid: schema.fabricPurchases.supplierId }).from(schema.fabricPurchases),
  ]);

  const usedIds = new Set<number>();
  for (const r of pos) usedIds.add(r.sid);
  for (const r of leds) usedIds.add(r.sid);
  for (const r of prods) {
    if (r.p) usedIds.add(r.p);
    if (r.s) usedIds.add(r.s);
  }
  for (const r of fabs) if (r.sid) usedIds.add(r.sid);
  for (const w of await getWorks()) if (w.supplierId) usedIds.add(w.supplierId);

  const deletableIds = numericOnly.map((s) => s.id).filter((id) => !usedIds.has(id));
  if (deletableIds.length > 0) {
    await db.delete(schema.suppliers).where(inArray(schema.suppliers.id, deletableIds));
  }
  revalidatePath("/suppliers");
  redirect(`/suppliers?ok=${encodeURIComponent(`Cleaned ${deletableIds.length} invalid numeric supplier row(s)`)}`);
}
