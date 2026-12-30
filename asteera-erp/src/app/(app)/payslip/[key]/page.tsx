import Link from "next/link";
import { notFound } from "next/navigation";
import PrintButton from "@/components/PrintButton";
import { canAccess, requireSession } from "@/lib/auth";
import { COMPANY_LABEL } from "@/lib/payroll";
import { getEmployees, getPayments, getSalaries } from "@/lib/payroll-data";
import { fmt } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function Payslip({ params }: { params: Promise<{ key: string }> }) {
  const session = await requireSession();
  const { key } = await params;
  const pay = (await getPayments({ key }))[0];
  if (!pay) notFound();
  const e = (await getEmployees()).find((x) => x.id === pay.employeeId);
  // A person sees their own slips; everyone else's need the payroll permission.
  const manager = canAccess(session, "payroll");
  if (!e || (!manager && e.userId !== session.uid)) notFound();
  const salary = key.startsWith("sal-") ? (await getSalaries()).find((s) => `sal-${s.id}` === key) : undefined;

  const lines: [string, number][] = salary
    ? [["Fixed salary", salary.fixed], ["Commission", salary.commission], ["Production (piece work)", salary.production], ["Overtime", salary.overtime],
      ["Less: absence", -salary.absence], ["Total earned", salary.gross], ["Less: advance taken back", -salary.advance]]
    : [[pay.type, pay.amount]];
  const amount = (n: number) => `${n < 0 ? "− " : ""}৳ ${fmt(Math.abs(n))}`;

  return (
    <>
      <div className="toolbar noprint">
        <Link href={manager ? "/payroll/payments" : "/my-payslips"} className="btn secondary">← Back</Link>
        <PrintButton label="🖨 Print payslip" />
      </div>
      <div className="card" style={{ maxWidth: 560, margin: "0 auto" }}>
        <div style={{ textAlign: "center", marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>{COMPANY_LABEL[e.company] ?? e.company}</h3>
          <div>{salary ? "Salary Payslip" : "Payment Slip"} · {key.toUpperCase()}</div>
        </div>
        <table>
          <tbody>
            <tr><td>Name</td><td style={{ textAlign: "right" }}><b>{e.name}</b></td></tr>
            <tr><td>Employee ID</td><td style={{ textAlign: "right" }}>{e.code}</td></tr>
            <tr><td>Payment date</td><td style={{ textAlign: "right" }}>{pay.date}</td></tr>
            {salary && <tr><td>Pay period</td><td style={{ textAlign: "right" }}>{salary.from} to {salary.to}</td></tr>}
            {pay.note && <tr><td>Note</td><td style={{ textAlign: "right" }}>{pay.note}</td></tr>}
          </tbody>
        </table>
        <table style={{ marginTop: 14 }}>
          <tbody>
            {lines.map(([label, value]) => <tr key={label}><td>{label}</td><td style={{ textAlign: "right" }}>{amount(value)}</td></tr>)}
            <tr style={{ fontWeight: 700, fontSize: 16 }}><td>Amount paid</td><td style={{ textAlign: "right" }}>৳ {fmt(pay.amount)}</td></tr>
          </tbody>
        </table>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 56, fontSize: 13 }}>
          <span style={{ borderTop: "1px solid #000", paddingTop: 4, width: 170, textAlign: "center" }}>Received by</span>
          <span style={{ borderTop: "1px solid #000", paddingTop: 4, width: 170, textAlign: "center" }}>Authorised by</span>
        </div>
      </div>
    </>
  );
}
