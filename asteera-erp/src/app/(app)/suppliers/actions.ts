"use server";
import { eq, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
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

  const [po, led, prod] = await Promise.all([
    db.select({ id: schema.purchaseOrders.id }).from(schema.purchaseOrders).where(eq(schema.purchaseOrders.supplierId, id)).limit(1),
    db.select({ id: schema.ledgerEntries.id }).from(schema.ledgerEntries).where(eq(schema.ledgerEntries.supplierId, id)).limit(1),
    db.select({ id: schema.productionBatches.id }).from(schema.productionBatches)
      .where(or(eq(schema.productionBatches.printSupplierId, id), eq(schema.productionBatches.sewSupplierId, id))).limit(1),
  ]);

  if (po.length > 0 || led.length > 0 || prod.length > 0) {
    redirect("/suppliers?error=Supplier+has+purchase%2C+ledger%2C+or+production+history+and+can%27t+be+deleted");
  }

  await db.delete(schema.suppliers).where(eq(schema.suppliers.id, id));
  revalidatePath("/suppliers");
  redirect("/suppliers?ok=Supplier+deleted");
}
