"use server";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { str, today } from "@/lib/util";

export async function createTask(f: FormData) {
  await requireSession();
  const title = str(f, "title");
  if (!title) redirect("/tasks?error=Task+title+is+required");
  await db.insert(schema.tasks).values({
    title,
    invoiceNo: str(f, "invoiceNo"),
    customerName: str(f, "customerName"),
    phone: str(f, "phone"),
    assignedTo: str(f, "assignedTo"),
    dueDate: str(f, "dueDate") || today(),
    priority: ["Low", "Normal", "High"].includes(str(f, "priority")) ? str(f, "priority") : "Normal",
    status: ["Pending", "In Progress", "Done"].includes(str(f, "status")) ? str(f, "status") : "Pending",
    notes: str(f, "notes"),
  });
  revalidatePath("/tasks");
  redirect("/tasks?ok=Task+added");
}

export async function updateTaskStatus(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const status = str(f, "status");
  if (id > 0 && ["Pending", "In Progress", "Done"].includes(status)) {
    await db.update(schema.tasks).set({ status }).where(eq(schema.tasks.id, id));
  }
  revalidatePath("/tasks");
}

/** An order whose status is "Exchange" shows up on the Tasks page; marking it solved sets "Exchange Resolved". */
export async function setExchangeStatus(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const status = str(f, "status");
  if (id > 0 && ["Exchange", "Exchange Resolved"].includes(status)) {
    await db.update(schema.orders).set({ status }).where(eq(schema.orders.id, id));
  }
  revalidatePath("/tasks");
  revalidatePath("/sales");
}

export async function deleteTask(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (id > 0) {
    await db.delete(schema.tasks).where(eq(schema.tasks.id, id));
  }
  revalidatePath("/tasks");
}
