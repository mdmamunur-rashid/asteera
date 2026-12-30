"use server";
import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { COMPANIES, periodOf } from "@/lib/payroll";
import { requirePayroll } from "@/lib/payroll-access";
import { ensurePayrollTables, getEarnings, getEmployees, getOutstanding, getPayrollSettings } from "@/lib/payroll-data";
import { setSetting } from "@/lib/settings";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => Math.max(0, Number(str(f, k)) || 0);
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const today = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);

/** Only pages of this module are accepted as the way back. */
function done(f: FormData, kind: "ok" | "error", text: string): never {
  const back = str(f, "back");
  const to = back.startsWith("/payroll") ? back : "/payroll";
  revalidatePath("/payroll", "layout");
  revalidatePath("/");
  redirect(`${to}${to.includes("?") ? "&" : "?"}${new URLSearchParams({ [kind]: text })}`);
}

async function begin() {
  const session = await requirePayroll();
  await ensurePayrollTables();
  return session;
}

export async function saveEmployee(f: FormData) {
  await begin();
  const id = num(f, "id"), name = str(f, "name").slice(0, 100), company = str(f, "company");
  if (!name || !(COMPANIES as readonly string[]).includes(company)) done(f, "error", "Enter the name and choose Asteera or Aroni");
  const cycle = str(f, "cycle") === "weekly" ? "weekly" : "monthly";
  const joined = isDate(str(f, "joinDate")) ? str(f, "joinDate") : null;
  const userId = num(f, "userId") || null, supplierId = num(f, "supplierId") || null;
  // One account belongs to one person, or slips would show to the wrong one.
  const taken = (await getEmployees()).find((x) => x.id !== id && ((userId && x.userId === userId) || (supplierId && x.supplierId === supplierId)));
  if (taken) done(f, "error", `That login or supplier account is already linked to ${taken.name}`);
  const v = {
    phone: str(f, "phone").slice(0, 30), moderator: str(f, "moderatorName").slice(0, 100), worker: str(f, "workerName").slice(0, 100),
  };
  if (id > 0) {
    await db.execute(sql`UPDATE hr_employees SET name = ${name}, company = ${company}, phone = ${v.phone}, join_date = ${joined}::date,
      active = ${str(f, "active") !== "0"}, cycle = ${cycle}, salary = ${num(f, "salary")}, commission_rate = ${num(f, "commissionRate")},
      moderator_name = ${v.moderator}, worker_name = ${v.worker}, absence_rate = ${num(f, "absenceRate")},
      ot_hour_rate = ${num(f, "otHourRate")}, ot_day_rate = ${num(f, "otDayRate")},
      user_id = ${userId}::int, supplier_id = ${supplierId}::int WHERE id = ${id}`);
  } else {
    await db.execute(sql`INSERT INTO hr_employees (name, company, phone, join_date, cycle, salary, commission_rate, moderator_name, worker_name, absence_rate, ot_hour_rate, ot_day_rate, user_id, supplier_id)
      VALUES (${name}, ${company}, ${v.phone}, ${joined}::date, ${cycle}, ${num(f, "salary")}, ${num(f, "commissionRate")}, ${v.moderator}, ${v.worker},
        ${num(f, "absenceRate")}, ${num(f, "otHourRate")}, ${num(f, "otDayRate")}, ${userId}::int, ${supplierId}::int)`);
  }
  done(f, "ok", `${name} saved`);
}

export async function addAdvance(f: FormData) {
  const session = await begin();
  const employeeId = num(f, "employeeId"), amount = num(f, "amount"), date = str(f, "date");
  if (!employeeId || !(amount > 0) || !isDate(date)) done(f, "error", "Enter the date and the advance amount");
  await db.execute(sql`INSERT INTO hr_advances (employee_id, date, amount, note, created_by)
    VALUES (${employeeId}, ${date}::date, ${amount}, ${str(f, "note").slice(0, 200)}, ${session.name})`);
  done(f, "ok", "Advance saved");
}

export async function deleteAdvance(f: FormData) {
  await begin();
  const id = num(f, "id");
  const [row] = Array.from(await db.execute(sql`SELECT employee_id, amount FROM hr_advances WHERE id = ${id}`)) as Record<string, unknown>[];
  if (!row) done(f, "error", "Advance not found");
  if (((await getOutstanding()).get(Number(row.employee_id)) ?? 0) < Number(row.amount) - 0.001) {
    done(f, "error", "This advance is already taken back from a salary. Delete that salary first.");
  }
  await db.execute(sql`DELETE FROM hr_advances WHERE id = ${id}`);
  done(f, "ok", "Advance deleted");
}

/** A bonus or other payment. For Asteera people it is also written to Expenses, so profit counts it. */
export async function addPayment(f: FormData) {
  const session = await begin();
  const employeeId = num(f, "employeeId"), amount = num(f, "amount"), date = str(f, "date");
  const kind = str(f, "kind").slice(0, 60) || "Other payment", note = str(f, "note").slice(0, 300);
  const e = (await getEmployees()).find((x) => x.id === employeeId);
  if (!e || !(amount > 0) || !isDate(date)) done(f, "error", "Choose the person, date and amount");
  await db.transaction(async (tx) => {
    let expenseId: number | null = null;
    if (e.company === "Asteera") {
      const [x] = await tx.insert(schema.expenses).values({
        date, category: kind, purpose: e.name, amount, paymentStatus: "Paid", paidBy: session.name.slice(0, 80), notes: note,
      }).returning({ id: schema.expenses.id });
      expenseId = x.id;
    }
    await tx.execute(sql`INSERT INTO hr_payments (employee_id, date, kind, amount, note, expense_id, created_by)
      VALUES (${employeeId}, ${date}::date, ${kind}, ${amount}, ${note}, ${expenseId}, ${session.name})`);
  });
  done(f, "ok", "Payment saved");
}

export async function deletePayment(f: FormData) {
  await begin();
  const id = num(f, "id");
  await db.transaction(async (tx) => {
    const [row] = Array.from(await tx.execute(sql`DELETE FROM hr_payments WHERE id = ${id} RETURNING expense_id`)) as Record<string, unknown>[];
    if (row?.expense_id != null) await tx.delete(schema.expenses).where(eq(schema.expenses.id, Number(row.expense_id)));
  });
  done(f, "ok", "Payment deleted");
}

export async function addAttendance(f: FormData) {
  await begin();
  const employeeId = num(f, "employeeId"), qty = num(f, "qty"), date = str(f, "date"), kind = str(f, "kind");
  if (!employeeId || !(qty > 0) || !isDate(date) || !["absent", "ot_hour", "ot_day"].includes(kind)) done(f, "error", "Enter the date, type and quantity");
  await db.execute(sql`INSERT INTO hr_attendance (employee_id, date, kind, qty, note)
    VALUES (${employeeId}, ${date}::date, ${kind}, ${qty}, ${str(f, "note").slice(0, 200)})`);
  done(f, "ok", "Saved");
}

export async function deleteAttendance(f: FormData) {
  await begin();
  await db.execute(sql`DELETE FROM hr_attendance WHERE id = ${num(f, "id")}`);
  done(f, "ok", "Deleted");
}

/** Works the salary out again on the server, then saves it. Only the advance taken back comes from the form. */
export async function paySalary(f: FormData) {
  const session = await begin();
  const employeeId = num(f, "employeeId"), date = str(f, "date"), paidOn = str(f, "paidOn") || today();
  if (!employeeId || !isDate(date) || !isDate(paidOn)) done(f, "error", "Choose the period");
  const settings = await getPayrollSettings();
  const error = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('payroll'))`);
    const e = (await getEmployees(tx)).find((x) => x.id === employeeId);
    if (!e) return "Employee not found";
    const { from, to } = periodOf(e.cycle, date);
    const paid = Array.from(await tx.execute(sql`SELECT 1 FROM hr_salaries WHERE employee_id = ${employeeId} AND period_from <= ${to}::date AND period_to >= ${from}::date`));
    if (paid.length > 0) return `${e.name} is already paid for this period`;
    const x = (await getEarnings([e], from, to, settings, tx)).get(e.id)!;
    const cut = num(f, "advance"), due = (await getOutstanding(tx)).get(e.id) ?? 0;
    if (cut > due + 0.001) return `Only ৳${Math.max(0, due)} advance is outstanding`;
    if (cut > x.gross + 0.001) return "The advance taken back cannot be more than the salary";
    await tx.execute(sql`INSERT INTO hr_salaries (employee_id, period_from, period_to, paid_on, fixed, commission, production, overtime, absence, advance, net, created_by)
      VALUES (${e.id}, ${from}::date, ${to}::date, ${paidOn}::date, ${x.fixed}, ${x.commission}, ${x.production}, ${x.overtime}, ${x.absence},
        ${cut}, ${Math.round((x.gross - cut) * 100) / 100}, ${session.name})`);
    return "";
  });
  done(f, error ? "error" : "ok", error || "Salary saved");
}

export async function deleteSalary(f: FormData) {
  await begin();
  await db.execute(sql`DELETE FROM hr_salaries WHERE id = ${num(f, "id")}`);
  done(f, "ok", "Salary deleted");
}

export async function savePayrollSettings(f: FormData) {
  await begin();
  await setSetting("payroll_commission_basis", str(f, "commissionBasis") === "percent" ? "percent" : "sale");
  await setSetting("payroll_advance_mode", str(f, "advanceMode") === "instalment" ? "instalment" : "full");
  await setSetting("payroll_instalment", String(num(f, "instalment")));
  done(f, "ok", "Settings saved");
}

/** A rate of 0 removes it, so the production log's rate applies again. */
export async function savePieceRate(f: FormData) {
  await begin();
  const sku = str(f, "sku").toLowerCase().slice(0, 60), type = str(f, "type").slice(0, 40), rate = num(f, "rate");
  if (!sku || !type) done(f, "error", "Enter the SKU and the work");
  if (!(rate > 0)) await db.execute(sql`DELETE FROM hr_piece_rates WHERE sku = ${sku} AND work_type = ${type}`);
  else await db.execute(sql`INSERT INTO hr_piece_rates (sku, work_type, rate) VALUES (${sku}, ${type}, ${rate})
    ON CONFLICT (sku, work_type) DO UPDATE SET rate = EXCLUDED.rate`);
  done(f, "ok", "Piece rate saved");
}
