import { sql } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import PayrollTabs from "@/components/PayrollTabs";
import { COMPANY_LABEL } from "@/lib/payroll";
import { requirePayroll } from "@/lib/payroll-access";
import { getEmployees, getOutstanding, getSalaries } from "@/lib/payroll-data";
import { fmt } from "@/lib/util";
import { addAdvance, addAttendance, deleteAdvance, deleteAttendance, deleteSalary } from "../actions";

export const dynamic = "force-dynamic";

const KINDS: Record<string, string> = { absent: "Absent (days)", ot_hour: "Overtime (hours)", ot_day: "Overtime (days)" };
type Row = Record<string, unknown>;

export default async function EmployeeLedger({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requirePayroll();
  const id = Number((await params).id);
  const p = await searchParams;
  const e = (await getEmployees()).find((x) => x.id === id);
  if (!e) notFound();
  const [advances, attendance, salaries, outstanding] = await Promise.all([
    db.execute(sql`SELECT id, date::text AS date, amount, note, created_by FROM hr_advances WHERE employee_id = ${id} ORDER BY date DESC, id DESC`),
    db.execute(sql`SELECT id, date::text AS date, kind, qty, note FROM hr_attendance WHERE employee_id = ${id} ORDER BY date DESC, id DESC LIMIT 100`),
    getSalaries(),
    getOutstanding(),
  ]);
  const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
  const back = `/payroll/${id}`;
  const hidden = <><input type="hidden" name="employeeId" value={id} /><input type="hidden" name="back" value={back} /></>;
  const remove = (action: (f: FormData) => Promise<void>, rowId: number) => (
    <form action={action} style={{ margin: 0 }}><input type="hidden" name="id" value={rowId} /><input type="hidden" name="back" value={back} /><button className="link">Delete</button></form>
  );

  return (
    <>
      <PayrollTabs active="employees" ok={p.ok} error={p.error} />
      <h3>{e.code} · {e.name} <small style={{ color: "var(--muted)" }}>{COMPANY_LABEL[e.company] ?? e.company}</small></h3>
      <p>Advance not yet taken back: <b>৳ {fmt(outstanding.get(id) ?? 0)}</b></p>

      <div className="card">
        <b>Give an advance</b>
        <form action={addAdvance} className="toolbar" style={{ margin: "8px 0" }}>
          {hidden}
          <input type="date" name="date" defaultValue={today} required aria-label="Date" />
          <input type="number" step="any" min="0.01" name="amount" placeholder="Amount ৳" required />
          <input name="note" placeholder="Note (optional)" />
          <button className="btn">+ Save advance</button>
        </form>
        <table>
          <thead><tr><th>Date</th><th>Amount</th><th>Note</th><th>Given by</th><th /></tr></thead>
          <tbody>{(Array.from(advances) as Row[]).map((a) => (
            <tr key={Number(a.id)}><td>{String(a.date)}</td><td>৳ {fmt(Number(a.amount))}</td><td>{String(a.note)}</td><td>{String(a.created_by)}</td><td style={{ display: "flex", gap: 8 }}><Link href={`/payslip/adv-${a.id}`} className="link">Payslip</Link>{remove(deleteAdvance, Number(a.id))}</td></tr>
          ))}</tbody>
        </table>
      </div>

      <div className="card">
        <b>Absence and overtime</b>
        <form action={addAttendance} className="toolbar" style={{ margin: "8px 0" }}>
          {hidden}
          <input type="date" name="date" defaultValue={today} required aria-label="Date" />
          <select name="kind" aria-label="Type">{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <input type="number" step="any" min="0.25" name="qty" defaultValue={1} required aria-label="Quantity" style={{ width: 90 }} />
          <input name="note" placeholder="Note (optional)" />
          <button className="btn">+ Save</button>
        </form>
        <table>
          <thead><tr><th>Date</th><th>Type</th><th>Quantity</th><th>Note</th><th /></tr></thead>
          <tbody>{(Array.from(attendance) as Row[]).map((a) => (
            <tr key={Number(a.id)}><td>{String(a.date)}</td><td>{KINDS[String(a.kind)]}</td><td>{fmt(Number(a.qty))}</td><td>{String(a.note)}</td><td>{remove(deleteAttendance, Number(a.id))}</td></tr>
          ))}</tbody>
        </table>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <b>Salaries paid</b>
        <table style={{ marginTop: 8 }}>
          <thead><tr><th>Period</th><th>Paid on</th><th>Earned</th><th>Advance cut</th><th>Net paid</th><th /></tr></thead>
          <tbody>{salaries.filter((s) => s.employeeId === id).map((s) => (
            <tr key={s.id}><td>{s.from} to {s.to}</td><td>{s.paidOn}</td><td>৳ {fmt(s.gross)}</td><td>৳ {fmt(s.advance)}</td><td><b>৳ {fmt(s.net)}</b></td><td style={{ display: "flex", gap: 8 }}><Link href={`/payslip/sal-${s.id}`} className="link">Payslip</Link>{remove(deleteSalary, s.id)}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}
