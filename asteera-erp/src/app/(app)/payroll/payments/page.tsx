import Link from "next/link";
import PayrollTabs from "@/components/PayrollTabs";
import PrintButton from "@/components/PrintButton";
import { COMPANY_LABEL } from "@/lib/payroll";
import { requirePayroll } from "@/lib/payroll-access";
import { getEmployees, getPayments } from "@/lib/payroll-data";
import { fmt } from "@/lib/util";
import { addPayment, deletePayment } from "../actions";

export const dynamic = "force-dynamic";

export default async function Payments({ searchParams }: { searchParams: Promise<{ person?: string; from?: string; to?: string; ok?: string; error?: string }> }) {
  await requirePayroll();
  const p = await searchParams;
  const isDate = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
  const from = isDate(p.from), to = isDate(p.to), person = Number(p.person) || 0;
  const [people, list] = await Promise.all([getEmployees(), getPayments({ employeeId: person || undefined, from, to })]);
  const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
  const back = `/payroll/payments?${new URLSearchParams({ person: String(person || ""), from, to })}`;
  const options = people.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.name}</option>);

  return (
    <>
      <PayrollTabs active="payments" ok={p.ok} error={p.error} />
      <div className="card noprint">
        <b>Record another payment (bonus, conveyance…)</b>
        <p style={{ fontSize: 12.5, color: "var(--muted)", margin: "4px 0" }}>Pay salaries on the Salary sheet and advances on the person&apos;s page. Both show up here by themselves.</p>
        <form action={addPayment} className="toolbar" style={{ marginBottom: 0 }}>
          <input type="hidden" name="back" value={back} />
          <select name="employeeId" required defaultValue="" aria-label="Person"><option value="" disabled>Person…</option>{options}</select>
          <input type="date" name="date" defaultValue={today} required aria-label="Date" />
          <select name="kind" aria-label="Type"><option>Bonus</option><option>Conveyance</option><option>Other payment</option></select>
          <input type="number" step="any" min="0.01" name="amount" placeholder="Amount ৳" required />
          <input name="note" placeholder="Note (optional)" />
          <button className="btn">+ Save payment</button>
        </form>
      </div>
      <form className="toolbar noprint" action="/payroll/payments">
        <select name="person" defaultValue={person || ""} key={`p${person}`} aria-label="Person"><option value="">Everyone</option>{options}</select>
        <label>From <input type="date" name="from" defaultValue={from} key={`f${from}`} /></label>
        <label>To <input type="date" name="to" defaultValue={to} key={`t${to}`} /></label>
        <button className="btn secondary">Show</button>
        <PrintButton label="🖨 Print list" />
      </form>
      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Date</th><th>Person</th><th>Type</th><th>Note</th><th style={{ textAlign: "right" }}>Amount</th><th className="noprint">Payslip</th></tr></thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.key}>
                <td style={{ whiteSpace: "nowrap" }}>{x.date}</td>
                <td><b>{x.name}</b> <small style={{ color: "var(--muted)" }}>{x.code} · {COMPANY_LABEL[x.company] ?? x.company}</small></td>
                <td>{x.type}</td>
                <td>{x.note}</td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>৳ {fmt(x.amount)}</td>
                <td className="noprint" style={{ whiteSpace: "nowrap" }}>
                  <Link href={`/payslip/${x.key}`} className="btn secondary" style={{ padding: "4px 10px", fontSize: 12 }}>🖨 Payslip</Link>
                  {x.key.startsWith("pay-") && (
                    <form action={deletePayment} style={{ display: "inline", marginLeft: 6 }}>
                      <input type="hidden" name="id" value={x.key.slice(4)} /><input type="hidden" name="back" value={back} />
                      <button className="link">Delete</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No payments.</td></tr>}
          </tbody>
          {list.length > 0 && <tfoot><tr><td colSpan={4}><b>Total</b></td><td style={{ textAlign: "right" }}><b>৳ {fmt(list.reduce((s, x) => s + x.amount, 0))}</b></td><td className="noprint" /></tr></tfoot>}
        </table>
      </div>
    </>
  );
}
