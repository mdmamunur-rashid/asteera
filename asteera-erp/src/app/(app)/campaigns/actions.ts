"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { num, str, today } from "@/lib/util";

export async function createCampaign(f: FormData) {
  await requireSession();
  const name = str(f, "name");
  if (!name) redirect("/campaigns?error=Campaign+name+required");
  await db.insert(schema.campaigns).values({
    date: str(f, "date") || today(),
    name,
    brand: str(f, "brand"),
    spend: num(f, "spend"),
    ordersCount: Math.round(num(f, "ordersCount")),
    revenue: num(f, "revenue"),
    notes: str(f, "notes"),
  });
  revalidatePath("/campaigns");
  redirect("/campaigns?ok=Campaign+saved");
}

export async function deleteCampaign(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (id > 0) await db.delete(schema.campaigns).where(eq(schema.campaigns.id, id));
  revalidatePath("/campaigns");
  redirect("/campaigns");
}

export async function updateCampaign(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const name = str(f, "name");
  if (!(id > 0) || !name) redirect(`/campaigns?edit=${id}&error=Campaign+name+required`);
  await db.update(schema.campaigns).set({
    date: str(f, "date") || today(),
    name,
    brand: str(f, "brand"),
    spend: num(f, "spend"),
    ordersCount: Math.round(num(f, "ordersCount")),
    revenue: num(f, "revenue"),
    notes: str(f, "notes"),
  }).where(eq(schema.campaigns.id, id));
  revalidatePath("/campaigns");
  revalidatePath("/");
  const back = str(f, "returnTo");
  const list = back.startsWith("/campaigns") ? back : "/campaigns";
  redirect(`${list}${list.includes("?") ? "&" : "?"}ok=Campaign+updated`);
}
