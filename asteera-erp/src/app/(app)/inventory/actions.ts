"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canSeeCost, requireSession } from "@/lib/auth";
import { getStockMap } from "@/lib/queries";
import { normalizeLogoUrl } from "@/lib/settings";
import { setNoSize } from "@/lib/sku-size";
import { num, str } from "@/lib/util";

const back = (msg: string) => redirect(`/inventory?error=${encodeURIComponent(msg)}`);

export async function createItem(f: FormData) {
  const admin = canSeeCost(await requireSession());
  const sku = str(f, "sku"), name = str(f, "name");
  if (!sku || !name) back("SKU and name are required");
  try {
    await db.insert(schema.items).values({
      sku, name, size: str(f, "size"), type: str(f, "type"), category: str(f, "category"),
      purchasePrice: admin ? num(f, "purchasePrice") : 0, salePrice: num(f, "salePrice"),
      reorderLevel: Math.round(num(f, "reorderLevel")) || 5,
      imageUrl: normalizeLogoUrl(str(f, "imageUrl")),
    });
  } catch {
    back(`SKU '${sku}' already exists`);
  }
  await setNoSize(sku, str(f, "hasSize") === "no"); // a disabled Size box sends nothing, so size is stored empty
  revalidatePath("/inventory");
  redirect("/inventory");
}

export async function updateItem(f: FormData) {
  const admin = canSeeCost(await requireSession());
  const id = Number(f.get("id"));
  const sku = str(f, "sku"), name = str(f, "name");
  if (!id || !sku || !name) redirect(`/inventory/${id}?error=SKU+and+name+required`);
  try {
    await db.update(schema.items).set({
      sku,
      name,
      size: str(f, "size"),
      type: str(f, "type"),
      category: str(f, "category"),
      ...(admin ? { purchasePrice: num(f, "purchasePrice") } : {}), // others never see it, so never overwrite it
      salePrice: num(f, "salePrice"),
      reorderLevel: Math.round(num(f, "reorderLevel")) || 5,
      imageUrl: normalizeLogoUrl(str(f, "imageUrl")),
    }).where(eq(schema.items.id, id));
  } catch {
    redirect(`/inventory/${id}?error=SKU+already+exists`);
  }
  await setNoSize(sku, str(f, "hasSize") === "no");
  revalidatePath("/inventory");
  redirect(`/inventory/${id}?ok=Item+updated`);
}

export async function updateItemImage(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const imageUrl = normalizeLogoUrl(str(f, "imageUrl"));
  if (id > 0) {
    await db.update(schema.items).set({ imageUrl }).where(eq(schema.items.id, id));
  }
  revalidatePath("/inventory");
  revalidatePath("/sales");
  redirect("/inventory");
}

export async function deleteItem(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const stock = (await getStockMap()).get(id);
  if (stock && (stock.purchased > 0 || stock.sold > 0)) back("Item has purchase/sales history and can't be deleted");
  await db.delete(schema.items).where(eq(schema.items.id, id));
  revalidatePath("/inventory");
  redirect("/inventory");
}
