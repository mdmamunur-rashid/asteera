"use server";
import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { canAccess, requireSession } from "@/lib/auth";
import { setExpenseCompany } from "@/lib/expense-company";
import { ensurePayrollTables } from "@/lib/payroll-data";
import { num, str, today } from "@/lib/util";

export async function createExpense(f: FormData) {
  const session = await requireSession();
  const category = str(f, "category"), amount = num(f, "amount");
  if (!category || amount <= 0) redirect("/expenses?error=Category+and+a+positive+amount+required");
  const date = str(f, "date") || today();
  // "Paid to" a person also makes their payment entry and slip.
  const employeeId = canAccess(session, "payroll") ? num(f, "employeeId") : 0;
  if (employeeId > 0) await ensurePayrollTables();
  const [added] = await db.insert(schema.expenses).values({
    date,
    category,
    purpose: str(f, "purpose"),
    amount,
    paymentStatus: str(f, "paymentStatus") || "Paid",
    paidBy: str(f, "paidBy"),
    notes: str(f, "notes"),
  }).returning({ id: schema.expenses.id });
  await setExpenseCompany(added.id, str(f, "company"));
  if (employeeId > 0) {
    await db.execute(sql`INSERT INTO hr_payments (employee_id, date, kind, amount, note, expense_id, created_by)
      VALUES (${employeeId}, ${date}::date, ${category.slice(0, 60)}, ${amount}, ${str(f, "purpose").slice(0, 300)}, ${added.id}, ${session.name})`);
  }
  revalidatePath("/expenses");
  redirect(`/expenses?month=${encodeURIComponent(date.slice(0, 7))}`);
}

export async function toggleExpenseStatus(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const next = str(f, "nextStatus") === "Unpaid" ? "Unpaid" : "Paid";
  if (id > 0) {
    await db.update(schema.expenses).set({ paymentStatus: next }).where(eq(schema.expenses.id, id));
  }
  revalidatePath("/expenses");
}

/** Moves an expense between the two businesses. */
export async function changeExpenseCompany(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (id > 0) await setExpenseCompany(id, str(f, "company"));
  revalidatePath("/expenses");
}

export async function deleteExpense(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (id > 0) {
    await db.delete(schema.expenses).where(eq(schema.expenses.id, id));
    await setExpenseCompany(id, "");
    await ensurePayrollTables();
    await db.execute(sql`DELETE FROM hr_payments WHERE expense_id = ${id}`);
  }
  revalidatePath("/expenses");
}
