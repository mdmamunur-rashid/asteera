"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { str } from "@/lib/util";

export async function createCourierIssue(f: FormData) {
  await requireSession();
  const invoiceNo = str(f, "invoiceNo");
  const issueType = str(f, "issueType") || "Other";
  const note = str(f, "note");
  const assignedTo = str(f, "assignedTo");
  if (!invoiceNo) redirect("/courier/issues?error=Invoice+number+required");

  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.invoiceNo, invoiceNo)).limit(1);
  if (!o) redirect("/courier/issues?error=Order+not+found+for+invoice");

  await db.insert(schema.courierIssues).values({
    orderId: o.id,
    invoiceNo: o.invoiceNo,
    customerName: o.customerName,
    phone: o.phone,
    issueType,
    note,
    assignedTo,
    status: "Open",
    savedOrder: 0,
  });

  revalidatePath("/courier/issues");
  redirect("/courier/issues?ok=Courier+issue+logged");
}

export async function resolveCourierIssue(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const saved = str(f, "saved") === "1" ? 1 : 0;
  if (id > 0) {
    await db.update(schema.courierIssues).set({
      status: "Resolved",
      savedOrder: saved,
      resolvedAt: sql`NOW()`,
    }).where(eq(schema.courierIssues.id, id));
  }
  revalidatePath("/courier/issues");
  redirect("/courier/issues?ok=Issue+marked+resolved");
}
