import Link from "next/link";
import { requireSession } from "@/lib/auth";
import { getEmployees, getPayments } from "@/lib/payroll-data";
import { fmt } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function MyPayslips() {
  const session = await requireSession();
  const me = (await getEmployees()).filter((e) => e.userId === session.uid);
  const list = me.length > 0 ? (await Promise.all(me.map((e) => getPayments({ employeeId: e.id })))).flat().sort((a, b) => b.date.localeCompare(a.date)) : [];

  return (
    <>
      <h2>My Payslips</h2>
      {me.length === 0 && <div className="card">Your login is not linked to an employee yet. Ask an admin to choose it on your record in HRM.</div>}
      {me.length > 0 && (
        <div className="card" style={{ overflowX: "auto" }}>
          <p style={{ marginTop: 0 }}>{me.map((e) => `${e.code} · ${e.name}`).join(", ")}</p>
          <table>
            <thead><tr><th>Date</th><th>Type</th><th>Note</th><th style={{ textAlign: "right" }}>Amount</th><th>Payslip</th></tr></thead>
            <tbody>
              {list.map((x) => (
                <tr key={x.key}>
                  <td style={{ whiteSpace: "nowrap" }}>{x.date}</td><td>{x.type}</td><td>{x.note}</td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>৳ {fmt(x.amount)}</td>
                  <td><Link href={`/payslip/${x.key}`} className="btn secondary" style={{ padding: "4px 10px", fontSize: 12 }}>🖨 Open</Link></td>
                </tr>
              ))}
              {list.length === 0 && <tr><td colSpan={5} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No payments yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
