"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { getSettingsMap, setSetting } from "@/lib/settings";
import { str } from "@/lib/util";
import { CUSTOM_TYPES_KEY, parseCustomTypes } from "@/lib/issue-types";

/** Logs an issue. The invoice is optional (an issue can be about a customer, product, payment, anything). */
export async function createIssue(f: FormData) {
  await requireSession();
  const invoiceNo = str(f, "invoiceNo");
  const custom = str(f, "customType").slice(0, 60);
  const issueType = (custom || str(f, "issueType") || "Other").slice(0, 60);
  const note = str(f, "note").slice(0, 400);
  const assignedTo = str(f, "assignedTo");

  let orderId = 0, inv = "", customerName = str(f, "customerName"), phone = str(f, "phone");
  if (invoiceNo) {
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.invoiceNo, invoiceNo)).limit(1);
    if (!o) redirect("/issues?error=Order+not+found+for+that+invoice+number");
    orderId = o.id; inv = o.invoiceNo; customerName = customerName || o.customerName; phone = phone || o.phone;
  } else if (!note && !custom) {
    redirect("/issues?error=Write+a+note+or+give+an+invoice+number");
  }

  if (custom) { // remember a new custom type so it shows up in the dropdown next time
    const cfg = await getSettingsMap();
    const list = parseCustomTypes(cfg[CUSTOM_TYPES_KEY]);
    if (!list.some((t) => t.toLowerCase() === custom.toLowerCase())) await setSetting(CUSTOM_TYPES_KEY, JSON.stringify([...list, custom]));
  }

  await db.insert(schema.courierIssues).values({
    orderId, invoiceNo: inv, customerName, phone, issueType, note, assignedTo, status: "Open", savedOrder: 0,
  });
  revalidatePath("/issues");
  redirect("/issues?ok=Issue+logged");
}

export async function resolveIssue(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const saved = str(f, "saved") === "1" ? 1 : 0;
  const resolution = str(f, "resolution").slice(0, 200);
  if (id > 0) {
    const [cur] = await db.select({ note: schema.courierIssues.note }).from(schema.courierIssues).where(eq(schema.courierIssues.id, id)).limit(1);
    const note = resolution ? `${cur?.note ?? ""}${cur?.note ? " → " : ""}Resolved: ${resolution}`.slice(0, 400) : cur?.note ?? "";
    await db.update(schema.courierIssues).set({ status: "Resolved", savedOrder: saved, note, resolvedAt: sql`NOW()` }).where(eq(schema.courierIssues.id, id));
  }
  revalidatePath("/issues");
  redirect("/issues?ok=Issue+marked+resolved");
}

export async function reopenIssue(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (id > 0) await db.update(schema.courierIssues).set({ status: "Open", resolvedAt: null }).where(eq(schema.courierIssues.id, id));
  revalidatePath("/issues");
  redirect("/issues?status=Open&ok=Issue+re-opened");
}

export async function removeCustomType(f: FormData) {
  await requireSession();
  const name = str(f, "name");
  const cfg = await getSettingsMap();
  await setSetting(CUSTOM_TYPES_KEY, JSON.stringify(parseCustomTypes(cfg[CUSTOM_TYPES_KEY]).filter((t) => t !== name)));
  revalidatePath("/issues");
  redirect("/issues?ok=Issue+type+removed");
}
