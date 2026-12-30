import Link from "next/link";
import PayrollTabs from "@/components/PayrollTabs";
import PrintButton from "@/components/PrintButton";
import { COMPANIES, COMPANY_LABEL, advanceCut, periodOf, type Cycle } from "@/lib/payroll";
import { requirePayroll } from "@/lib/payroll-access";
import { getEarnings, getEmployees, getOutstanding, getPayrollSettings, getSalaries } from "@/lib/payroll-data";
import { fmt } from "@/lib/util";
import { deleteSalary, paySalary } from "./actions";

export const dynamic = "force-dynamic";

const right = { textAlign: "right" as const, whiteSpace: "nowrap" as const };

export default async function SalarySheet({ searchParams }: { searchParams: Promise<{ cycle?: string; date?: string; company?: string; ok?: string; error?: string }> }) {
  await requirePayroll();
  const p = await searchParams;
  const cycle: Cycle = p.cycle === "weekly" ? "weekly" : "monthly";
  const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(p.date ?? "") ? p.date! : today;
  const company = (COMPANIES as readonly string[]).includes(p.company ?? "") ? p.company! : "";
  const { from, to } = periodOf(cycle, date);

  const [all, settings, outstanding, salaries] = await Promise.all([getEmployees(), getPayrollSettings(), getOutstanding(), getSalaries(from)]);
  const saved = new Map(salaries.filter((s) => s.from <= to && s.to >= from).map((s) => [s.employeeId, s]));
  const list = all.filter((e) => e.cycle === cycle && (e.active || saved.has(e.id)) && (!company || e.company === company));
  const earned = await getEarnings(list, from, to, settings);
  const lines = list.map((e) => {
    const s = saved.get(e.id), x = earned.get(e.id)!;
    const due = outstanding.get(e.id) ?? 0;
    const v = s ?? { ...x, advance: advanceCut(settings, due, x.gross), net: 0 };
    return { e, s, x, due, v, net: s ? s.net : Math.round((x.gross - v.advance) * 100) / 100 };
  });
  const sum = (pick: (l: (typeof lines)[number]) => number) => fmt(lines.reduce((t, l) => t + pick(l), 0));
  const back = `/payroll?${new URLSearchParams({ cycle, date, company })}`;

  return (
    <>
      <PayrollTabs active="sheet" ok={p.ok} error={p.error} />
      <form className="toolbar noprint" action="/payroll">
        <select name="cycle" defaultValue={cycle} key={cycle} aria-label="Pay cycle"><option value="monthly">Monthly</option><option value="weekly">Weekly (Sat–Fri)</option></select>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>Period of <input type="date" name="date" defaultValue={date} key={date} /></label>
        <select name="company" defaultValue={company} key={`c${company}`} aria-label="Company">
          <option value="">Both companies</option>
          {COMPANIES.map((c) => <option key={c} value={c}>{COMPANY_LABEL[c]}</option>)}
        </select>
        <button className="btn secondary">Show</button>
        <PrintButton label="🖨 Print sheet" />
      </form>
      <h3 style={{ margin: "8px 0" }}>Salary sheet: {from} to {to}{company ? ` · ${COMPANY_LABEL[company]}` : ""}</h3>
      {to > today && <p className="noprint" style={{ fontSize: 12.5, color: "#b45309" }}>This period is not over. A salary saved now does not pick up work, sales or absence entered later.</p>}
      <div className="card" style={{ overflowX: "auto" }}>
        <table style={{ fontSize: 12.5 }}>
          <thead>
            <tr>
              <th>ID</th><th>Name</th><th style={right}>Fixed</th><th style={right}>Commission</th><th style={right}>Production</th>
              <th style={right}>Overtime</th><th style={right}>Absence</th><th style={right}>Advance due</th><th style={right}>Cut / Net pay</th><th className="noprint">Payment</th>
            </tr>
          </thead>
          <tbody>
            {lines.map(({ e, s, x, due, v, net }) => (
              <tr key={e.id}>
                <td><Link href={`/payroll/${e.id}`}>{e.code}</Link></td>
                <td><b>{e.name}</b><small style={{ display: "block", color: "var(--muted)" }}>{COMPANY_LABEL[e.company] ?? e.company}</small></td>
                <td style={right}>{fmt(v.fixed)}</td>
                <td style={right}>{fmt(v.commission)}{!s && x.orders > 0 && <small style={{ display: "block", color: "var(--muted)" }}>{x.orders} sales</small>}</td>
                <td style={right}>{fmt(v.production)}{!s && x.pieces.length > 0 && <small style={{ display: "block", color: "var(--muted)" }}>{fmt(x.pieces.reduce((t, l) => t + l.qty, 0))} pcs</small>}</td>
                <td style={right}>{fmt(v.overtime)}</td>
                <td style={right}>{v.absence > 0 ? `−${fmt(v.absence)}` : fmt(0)}</td>
                <td style={right}>{fmt(due)}</td>
                <td style={right}>−{fmt(v.advance)}<b style={{ display: "block" }}>৳ {fmt(net)}</b></td>
                <td className="noprint">
                  {s ? (
                    <form action={deleteSalary} style={{ margin: 0 }}>
                      <input type="hidden" name="id" value={s.id} /><input type="hidden" name="back" value={back} />
                      <span className="badge ok">Paid {s.paidOn}</span> <Link href={`/payslip/sal-${s.id}`} className="link">Payslip</Link> <button className="link">Undo</button>
                    </form>
                  ) : (
                    <form action={paySalary} className="toolbar" style={{ marginBottom: 0, flexWrap: "nowrap" }}>
                      <input type="hidden" name="employeeId" value={e.id} /><input type="hidden" name="date" value={date} /><input type="hidden" name="back" value={back} />
                      <input type="number" step="any" min="0" name="advance" defaultValue={v.advance} key={`a${v.advance}`} title="Advance to take back" aria-label="Advance to take back" style={{ width: 80 }} />
                      <button className="btn">Pay</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
            {lines.length === 0 && <tr><td colSpan={10} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No {cycle} employees. Add them in the Employees tab.</td></tr>}
          </tbody>
          {lines.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={2}><b>Total</b></td>
                <td style={right}>{sum((l) => l.v.fixed)}</td><td style={right}>{sum((l) => l.v.commission)}</td><td style={right}>{sum((l) => l.v.production)}</td>
                <td style={right}>{sum((l) => l.v.overtime)}</td><td style={right}>{sum((l) => l.v.absence)}</td><td style={right}>{sum((l) => l.due)}</td>
                <td style={right}><b>৳ {sum((l) => l.net)}</b></td><td className="noprint" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </>
  );
}
