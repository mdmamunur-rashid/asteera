import Link from "next/link";

export default function PayrollTabs({ active, ok, error }: { active: "sheet" | "payments" | "employees" | "settings"; ok?: string; error?: string }) {
  const tabs = [["sheet", "/payroll", "Salary sheet"], ["payments", "/payroll/payments", "Payments & payslips"], ["employees", "/payroll/employees", "Employees"], ["settings", "/payroll/settings", "Payroll settings"]] as const;
  return (
    <>
      <h2 className="noprint">HRM</h2>
      <div className="tabs noprint">
        {tabs.map(([k, href, label]) => <Link key={k} href={href} className={`tab ${active === k ? "active" : ""}`}>{label}</Link>)}
      </div>
      {error && <div className="err noprint">{error}</div>}
      {ok && <div className="card noprint" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}
    </>
  );
}
