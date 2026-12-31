import { and, gte, inArray, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { billDay } from "./bill-day";
import { courierSpend } from "./courier-spend";
import { ensureFlowTables } from "./flow-data";
import { getCostMap } from "./order-costs";
import { earnings, orderCommission, type Cycle, type PayrollSettings } from "./payroll";
import { ensureWorkersTable } from "./production-works";
import { getSettingsMap } from "./settings";
import { isPaidReturn } from "./util";

/** Employees, advances, attendance and paid salaries. Own tables, created on first use. */
let ensured: Promise<void> | null = null;
export function ensurePayrollTables(): Promise<void> {
  ensured ??= ensureFlowTables()
    .then(() => ensureWorkersTable())
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS hr_employees (
      id SERIAL PRIMARY KEY, name VARCHAR(100) NOT NULL, company VARCHAR(20) NOT NULL, phone VARCHAR(30) NOT NULL DEFAULT '',
      join_date DATE, active BOOLEAN NOT NULL DEFAULT TRUE, cycle VARCHAR(10) NOT NULL DEFAULT 'monthly',
      salary NUMERIC(12,2) NOT NULL DEFAULT 0, commission_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
      moderator_name VARCHAR(100) NOT NULL DEFAULT '', worker_name VARCHAR(100) NOT NULL DEFAULT '',
      absence_rate NUMERIC(12,2) NOT NULL DEFAULT 0, ot_hour_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
      ot_day_rate NUMERIC(12,2) NOT NULL DEFAULT 0)`))
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS hr_advances (
      id SERIAL PRIMARY KEY, employee_id INTEGER NOT NULL, date DATE NOT NULL, amount NUMERIC(12,2) NOT NULL,
      note VARCHAR(200) NOT NULL DEFAULT '', created_by VARCHAR(100) NOT NULL DEFAULT '')`))
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS hr_attendance (
      id SERIAL PRIMARY KEY, employee_id INTEGER NOT NULL, date DATE NOT NULL, kind VARCHAR(10) NOT NULL,
      qty NUMERIC(8,2) NOT NULL, note VARCHAR(200) NOT NULL DEFAULT '')`))
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS hr_salaries (
      id SERIAL PRIMARY KEY, employee_id INTEGER NOT NULL, period_from DATE NOT NULL, period_to DATE NOT NULL, paid_on DATE NOT NULL,
      fixed NUMERIC(12,2) NOT NULL DEFAULT 0, commission NUMERIC(12,2) NOT NULL DEFAULT 0, production NUMERIC(12,2) NOT NULL DEFAULT 0,
      overtime NUMERIC(12,2) NOT NULL DEFAULT 0, absence NUMERIC(12,2) NOT NULL DEFAULT 0,
      advance NUMERIC(12,2) NOT NULL DEFAULT 0, net NUMERIC(12,2) NOT NULL DEFAULT 0, created_by VARCHAR(100) NOT NULL DEFAULT '')`))
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS hr_piece_rates (
      sku VARCHAR(60) NOT NULL, work_type VARCHAR(40) NOT NULL, rate NUMERIC(12,2) NOT NULL, PRIMARY KEY (sku, work_type))`))
    .then(() => db.execute(sql`ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS user_id INTEGER, ADD COLUMN IF NOT EXISTS supplier_id INTEGER`))
    .then(() => db.execute(sql`ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS emp_code VARCHAR(20) NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS email VARCHAR(150) NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS position VARCHAR(60) NOT NULL DEFAULT ''`))
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS hr_payments (
      id SERIAL PRIMARY KEY, employee_id INTEGER NOT NULL, date DATE NOT NULL, kind VARCHAR(60) NOT NULL, amount NUMERIC(12,2) NOT NULL,
      note VARCHAR(300) NOT NULL DEFAULT '', expense_id INTEGER, created_by VARCHAR(100) NOT NULL DEFAULT '')`))
    .then(() => db.execute(sql`ALTER TABLE hr_salaries ADD COLUMN IF NOT EXISTS commission_tracked BOOLEAN NOT NULL DEFAULT FALSE`))
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS hr_commission_orders (order_id INTEGER PRIMARY KEY, salary_id INTEGER NOT NULL)`))
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

type Row = Record<string, unknown>;
type Conn = Pick<typeof db, "execute" | "select">;
const rows = async (q: ReturnType<typeof sql>, conn: Conn = db) => Array.from(await conn.execute(q)) as Row[];
const num = (v: unknown) => Number(v) || 0;
const low = (v: unknown) => String(v).trim().toLowerCase();

export type Employee = {
  id: number; code: string; empCode: string; email: string; position: string; name: string; company: string; phone: string; joinDate: string; active: boolean; cycle: Cycle;
  salary: number; commissionRate: number; moderatorName: string; workerName: string; absenceRate: number; otHourRate: number; otDayRate: number; userId: number; supplierId: number;
};

/** The company's own ID if one was entered, else a running one. */
export const employeeCode = (id: number, own?: unknown) => String(own ?? "") || `EMP-${String(id).padStart(4, "0")}`;

export async function getEmployees(conn: Conn = db): Promise<Employee[]> {
  await ensurePayrollTables();
  return (await rows(sql`SELECT *, join_date::text AS joined FROM hr_employees ORDER BY company, name`, conn)).map((r) => ({
    id: num(r.id), code: employeeCode(num(r.id), r.emp_code), empCode: String(r.emp_code), email: String(r.email), position: String(r.position), name: String(r.name), company: String(r.company), phone: String(r.phone),
    joinDate: r.joined == null ? "" : String(r.joined), active: Boolean(r.active), cycle: r.cycle === "weekly" ? "weekly" : "monthly",
    salary: num(r.salary), commissionRate: num(r.commission_rate), moderatorName: String(r.moderator_name), workerName: String(r.worker_name),
    absenceRate: num(r.absence_rate), otHourRate: num(r.ot_hour_rate), otDayRate: num(r.ot_day_rate), userId: num(r.user_id), supplierId: num(r.supplier_id),
  }));
}

export async function getPayrollSettings(): Promise<PayrollSettings> {
  const s = await getSettingsMap();
  return {
    commissionBasis: s.payroll_commission_basis === "percent" ? "percent" : "sale",
    advanceMode: s.payroll_advance_mode === "instalment" ? "instalment" : "full",
    instalment: num(s.payroll_instalment),
  };
}

/** Advance given and not yet taken back from a salary, per employee. */
export async function getOutstanding(conn: Conn = db): Promise<Map<number, number>> {
  await ensurePayrollTables();
  const out = new Map<number, number>();
  for (const r of await rows(sql`SELECT employee_id, SUM(amount) AS n FROM (
      SELECT employee_id, amount FROM hr_advances UNION ALL SELECT employee_id, -advance FROM hr_salaries) x GROUP BY employee_id`, conn)) {
    out.set(num(r.employee_id), Math.round(num(r.n) * 100) / 100);
  }
  return out;
}

export type PieceLine = { sku: string; type: string; qty: number; rate: number };

/** Pieces received back in the period from works that carry a worker's name. */
async function piecesByWorker(from: string, to: string, conn: Conn) {
  const own = new Map((await rows(sql`SELECT sku, work_type, rate FROM hr_piece_rates`, conn)).map((r) => [`${low(r.sku)}|${r.work_type}`, num(r.rate)]));
  const got = await rows(sql`
    SELECT p.worker, w.sku, w.work_type, w.rate, w.fabric_per_unit, r.qty FROM production_receipts r
      JOIN production_works w ON w.id = r.work_id JOIN production_workers p ON p.work_key = 'w' || w.id
      WHERE r.date BETWEEN ${from}::date AND ${to}::date
    UNION ALL
    SELECT p.worker, w.sku, w.work_type, w.rate, w.fabric_per_unit, w.received_qty FROM production_works w
      JOIN production_workers p ON p.work_key = 'w' || w.id
      WHERE w.received_date BETWEEN ${from}::date AND ${to}::date AND NOT EXISTS (SELECT 1 FROM production_flow f WHERE f.work_id = w.id)`, conn);
  const out = new Map<string, PieceLine[]>();
  for (const r of got) {
    const sku = String(r.sku).trim(), type = String(r.work_type);
    // The worker's own piece rate, else what one piece cost in the production log (rate per goj × goj per piece).
    const rate = own.get(`${sku.toLowerCase()}|${type}`) ?? Math.round(num(r.rate) * (num(r.fabric_per_unit) || 1) * 100) / 100;
    const list = out.get(low(r.worker)) ?? [];
    const same = list.find((l) => l.sku === sku && l.type === type && l.rate === rate);
    if (same) same.qty += num(r.qty);
    else list.push({ sku, type, qty: num(r.qty), rate });
    out.set(low(r.worker), list);
  }
  return out;
}

/** Every name an employee may appear under in an order's "Initiate By": their own, the extra one set for them, and their login's. */
function orderNames(e: Employee, users: Map<number, string>): string[] {
  return [...new Set([e.name, e.moderatorName, users.get(e.userId) ?? ""].map(low).filter(Boolean))];
}
const userNames = async (conn: Conn) => new Map((await conn.select({ id: schema.users.id, name: schema.users.name }).from(schema.users)).map((u) => [u.id, u.name]));

/** For the order sheet: who can be picked, and every name that counts as an employee. */
export async function getStaffNames(): Promise<{ options: string[]; known: string[] }> {
  const [list, users] = await Promise.all([getEmployees(), userNames(db)]);
  return { options: list.filter((e) => e.active).map((e) => e.name).sort(), known: list.flatMap((e) => orderNames(e, users)) };
}

/**
 * Delivered orders billed between two dates that no salary has paid commission for yet.
 * `value` is the order's total and delivery charge; a partial delivery counts what was really sold.
 */
async function deliveredOrders(from: string, to: string, conn: Conn) {
  const list = await conn.select({
    id: schema.orders.id, by: schema.orders.initiateBy, total: schema.orders.total, deliveryCharge: schema.orders.deliveryCharge,
    status: schema.orders.status, paid: schema.orders.paid, courierPaid: schema.orders.courierPaid, day: billDay,
  }).from(schema.orders)
    .where(and(gte(billDay, from), lte(billDay, to), inArray(schema.orders.status, ["Delivered", "Partial Delivery", "Exchange Resolved"])));
  const done = new Set((await rows(sql`SELECT order_id FROM hr_commission_orders`, conn)).map((r) => num(r.order_id)));
  const costs = list.some((o) => o.status === "Partial Delivery") ? await getCostMap() : null;
  return list.filter((o) => !done.has(o.id)).flatMap((o) => {
    let total = num(o.total);
    if (o.status === "Partial Delivery" && num(o.courierPaid) !== 0) {
      const charge = courierSpend(costs?.get(o.id)).courier;
      const collected = Math.max(0, num(o.courierPaid) + charge);
      if (isPaidReturn(collected, total)) return []; // only the delivery charge came in: nothing was sold
      total = Math.min(total, num(o.paid) + charge);
    }
    return [{ id: o.id, by: low(o.by), day: String(o.day), total, deliveryCharge: num(o.deliveryCharge) }];
  });
}

export type Attendance = { id: number; employeeId: number; date: string; kind: string; qty: number; note: string };

/** What each of these employees earned between two dates. */
export async function getEarnings(list: Employee[], from: string, to: string, settings: PayrollSettings, conn: Conn = db) {
  await ensurePayrollTables();
  // An order delivered after its period was already paid is picked up by the next salary.
  const floors = new Map((await rows(sql`SELECT employee_id, MIN(period_from)::text AS f FROM hr_salaries WHERE commission_tracked GROUP BY employee_id`, conn))
    .map((r) => [num(r.employee_id), String(r.f)]));
  const floorOf = (id: number) => { const f = floors.get(id); return f && f < from ? f : from; };
  const orders = await deliveredOrders(list.reduce((min, e) => (floorOf(e.id) < min ? floorOf(e.id) : min), from), to, conn);
  const users = await userNames(conn);
  const pieces = await piecesByWorker(from, to, conn);
  const att = await rows(sql`SELECT employee_id, kind, SUM(qty) AS n FROM hr_attendance WHERE date BETWEEN ${from}::date AND ${to}::date GROUP BY employee_id, kind`, conn);
  const of = (id: number, kind: string) => num(att.find((a) => num(a.employee_id) === id && a.kind === kind)?.n);
  return new Map(list.map((e) => {
    const names = e.commissionRate > 0 ? new Set(orderNames(e, users)) : null;
    const sold = names ? orders.filter((o) => names.has(o.by) && o.day >= floorOf(e.id)) : [];
    const made = e.workerName ? pieces.get(low(e.workerName)) ?? [] : [];
    const x = {
      commission: sold.reduce((s, o) => s + orderCommission(settings, e.commissionRate, o), 0),
      production: made.reduce((s, l) => s + l.qty * l.rate, 0),
      absentDays: of(e.id, "absent"), otHours: of(e.id, "ot_hour"), otDays: of(e.id, "ot_day"),
    };
    return [e.id, { ...earnings(e, x), ...x, commission: earnings(e, x).commission, production: earnings(e, x).production, orders: sold.length, orderIds: sold.map((o) => o.id), pieces: made }];
  }));
}

export type Salary = {
  id: number; employeeId: number; name: string; company: string; from: string; to: string; paidOn: string;
  fixed: number; commission: number; production: number; overtime: number; absence: number; advance: number; net: number; gross: number;
};

/** Saved salaries whose period ends between two dates (all of them when no dates are given). */
export async function getSalaries(from = "0001-01-01", to = "9999-12-31"): Promise<Salary[]> {
  await ensurePayrollTables();
  return (await rows(sql`SELECT s.*, s.period_from::text AS f, s.period_to::text AS t, s.paid_on::text AS p, e.name, e.company
    FROM hr_salaries s JOIN hr_employees e ON e.id = s.employee_id
    WHERE s.period_to BETWEEN ${from || "0001-01-01"}::date AND ${to || "9999-12-31"}::date ORDER BY s.period_to DESC, e.name`)).map((r) => {
    const s = { fixed: num(r.fixed), commission: num(r.commission), production: num(r.production), overtime: num(r.overtime), absence: num(r.absence) };
    return {
      id: num(r.id), employeeId: num(r.employee_id), name: String(r.name), company: String(r.company), from: String(r.f), to: String(r.t), paidOn: String(r.p),
      ...s, advance: num(r.advance), net: num(r.net), gross: Math.round(Math.max(0, s.fixed + s.commission + s.production + s.overtime - s.absence) * 100) / 100,
    };
  });
}

export type Payment = { key: string; employeeId: number; code: string; name: string; company: string; date: string; type: string; note: string; amount: number };

/**
 * Every payment to a person, wherever it was entered: salary sheet (sal-), advance (adv-), HRM or Expenses (pay-)
 * and supplier ledger payments to the supplier account linked to them (sup-).
 */
export async function getPayments(f: { employeeId?: number; from?: string; to?: string; key?: string } = {}): Promise<Payment[]> {
  await ensurePayrollTables();
  const list = await rows(sql`
    SELECT x.key, x.employee_id, x.date::text AS d, x.type, x.note, x.amount, e.name, e.company, e.emp_code FROM (
      SELECT 'sal-' || id AS key, employee_id, paid_on AS date, 'Salary'::text AS type, (period_from::text || ' to ' || period_to::text) AS note, net::numeric AS amount FROM hr_salaries
      UNION ALL
      SELECT 'adv-' || id, employee_id, date, 'Advance', note, amount::numeric FROM hr_advances
      UNION ALL
      SELECT 'pay-' || p.id, p.employee_id, p.date, p.kind, p.note, COALESCE(x.amount, p.amount)::numeric FROM hr_payments p
        LEFT JOIN expenses x ON x.id = p.expense_id WHERE p.expense_id IS NULL OR x.payment_status = 'Paid'
      UNION ALL
      SELECT 'sup-' || s.id, h.id, s.date, 'Supplier ledger payment', s.note, s.amount::numeric FROM supplier_payments s
        JOIN hr_employees h ON h.supplier_id = s.supplier_id
    ) x JOIN hr_employees e ON e.id = x.employee_id
    WHERE x.date BETWEEN ${f.from || "0001-01-01"}::date AND ${f.to || "9999-12-31"}::date
      AND (${f.employeeId ?? 0}::int = 0 OR x.employee_id = ${f.employeeId ?? 0}::int)
      AND (${f.key ?? ""}::text = '' OR x.key = ${f.key ?? ""}::text)
    ORDER BY x.date DESC, x.key DESC LIMIT 1000`);
  return list.map((r) => ({
    key: String(r.key), employeeId: num(r.employee_id), code: employeeCode(num(r.employee_id), r.emp_code), name: String(r.name), company: String(r.company),
    date: String(r.d), type: String(r.type), note: String(r.note ?? ""), amount: num(r.amount),
  }));
}
