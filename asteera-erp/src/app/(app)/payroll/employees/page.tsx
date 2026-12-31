import Link from "next/link";
import { db, schema } from "@/db";
import PayrollTabs from "@/components/PayrollTabs";
import { COMPANIES, COMPANY_LABEL } from "@/lib/payroll";
import { requirePayroll } from "@/lib/payroll-access";
import { getEmployees, getOutstanding, getPayrollSettings } from "@/lib/payroll-data";
import { getWorkers } from "@/lib/production-works";
import { fmt } from "@/lib/util";
import { importEmployees, saveEmployee } from "../actions";

export const dynamic = "force-dynamic";

export default async function Employees({ searchParams }: { searchParams: Promise<{ edit?: string; ok?: string; error?: string }> }) {
  await requirePayroll();
  const p = await searchParams;
  const [list, outstanding, settings, users, workers, suppliers] = await Promise.all([
    getEmployees(), getOutstanding(), getPayrollSettings(),
    db.select({ id: schema.users.id, name: schema.users.name, phone: schema.users.phone, email: schema.users.email }).from(schema.users), getWorkers(),
    db.select({ id: schema.suppliers.id, name: schema.suppliers.name }).from(schema.suppliers),
  ]);
  const e = list.find((x) => x.id === Number(p.edit));
  const money = (name: string, label: string, value: number) => (
    <label>{label}<input type="number" step="any" min="0" name={name} defaultValue={value || ""} placeholder="0" /></label>
  );

  return (
    <>
      <PayrollTabs active="employees" ok={p.ok} error={p.error} />
      <div className="card">
        <b>Import from Excel</b>
        <form action={importEmployees} className="toolbar" style={{ margin: "8px 0 4px" }}>
          <input type="hidden" name="back" value="/payroll/employees" />
          <input type="file" name="file" accept=".xlsx" required aria-label="Excel file" />
          <button className="btn">Import</button>
        </form>
        <small style={{ color: "var(--muted)" }}>Columns: Emp ID, Full Name, Phone, Email, Position, Employee Type, Salary, Joining Date, Status, Company. People already in the list are skipped.</small>
      </div>
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
          <b>{e ? `Edit ${e.code} — ${e.name}` : "Add employee / worker"}</b>
          {e && <Link href="/payroll/employees" className="btn secondary">Cancel</Link>}
        </div>
        <form action={saveEmployee} className="form" key={e?.id ?? "new"}>
          <input type="hidden" name="id" value={e?.id ?? ""} /><input type="hidden" name="back" value="/payroll/employees" />
          <label>Emp ID<input name="empCode" defaultValue={e?.empCode ?? ""} placeholder="Automatic if blank" /></label>
          <label>Name<input name="name" defaultValue={e?.name ?? ""} required /></label>
          <label>Position<input name="position" defaultValue={e?.position ?? ""} /></label>
          <label>Email<input type="email" name="email" defaultValue={e?.email ?? ""} /></label>
          <label>Company
            <select name="company" defaultValue={e?.company ?? ""} required>
              <option value="" disabled>Choose…</option>
              {COMPANIES.map((c) => <option key={c} value={c}>{COMPANY_LABEL[c]}</option>)}
            </select>
          </label>
          <label>Phone<input name="phone" defaultValue={e?.phone ?? ""} /></label>
          <label>Joining date<input type="date" name="joinDate" defaultValue={e?.joinDate ?? ""} /></label>
          <label>Pay cycle<select name="cycle" defaultValue={e?.cycle ?? "monthly"}><option value="monthly">Monthly</option><option value="weekly">Weekly</option></select></label>
          {money("salary", "Fixed salary per cycle (৳)", e?.salary ?? 0)}
          {money("commissionRate", settings.commissionBasis === "percent" ? "Commission (% of product price)" : "Commission per sale (৳)", e?.commissionRate ?? 0)}
          <label>Other name on orders (their own name already counts)
            <input name="moderatorName" list="hr-users" defaultValue={e?.moderatorName ?? ""} placeholder="User name" />
          </label>
          <label>Worker name in Production Log (for piece pay)
            <input name="workerName" list="hr-workers" defaultValue={e?.workerName ?? ""} placeholder="Worker name" />
          </label>
          <label>Login account (sees own payslips)
            <select name="userId" defaultValue={e?.userId || ""}><option value="">None</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.phone || u.email}</option>)}</select>
          </label>
          <label>Supplier account (if paid through Supplier ledger)
            <select name="supplierId" defaultValue={e?.supplierId || ""}><option value="">None</option>{suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          </label>
          {money("absenceRate", "Absence cut per day (0 = salary ÷ days)", e?.absenceRate ?? 0)}
          {money("otHourRate", "Overtime per hour (৳)", e?.otHourRate ?? 0)}
          {money("otDayRate", "Overtime per day (৳)", e?.otDayRate ?? 0)}
          {e && <label>Status<select name="active" defaultValue={e.active ? "1" : "0"}><option value="1">Working</option><option value="0">Left</option></select></label>}
          <button className="btn">{e ? "Save changes" : "+ Add"}</button>
        </form>
        <datalist id="hr-users">{users.map((u) => <option key={u.name} value={u.name} />)}</datalist>
        <datalist id="hr-workers">{[...new Set(workers.values())].sort().map((w) => <option key={w} value={w} />)}</datalist>
      </div>
      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>ID</th><th>Name</th><th>Position</th><th>Phone</th><th>Company</th><th>Paid by</th><th>Cycle</th><th>Advance due</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.id}>
                <td>{x.code}</td>
                <td><b>{x.name}</b></td>
                <td>{x.position}</td>
                <td>{x.phone}</td>
                <td>{COMPANY_LABEL[x.company] ?? x.company}</td>
                <td>{[x.salary > 0 && `Fixed ৳${fmt(x.salary)}`, x.commissionRate > 0 && `Commission ${fmt(x.commissionRate)}${settings.commissionBasis === "percent" ? "%" : "৳/sale"}`, x.workerName && "Production"].filter(Boolean).join(" + ") || "—"}</td>
                <td>{x.cycle}</td>
                <td>{fmt(outstanding.get(x.id) ?? 0)}</td>
                <td><span className={`badge ${x.active ? "ok" : "warn"}`}>{x.active ? "Working" : "Left"}</span></td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <Link href={`/payroll/${x.id}`} className="btn secondary" style={{ marginRight: 6 }}>Advance &amp; attendance</Link>
                  <Link href={`/payroll/employees?edit=${x.id}`} className="btn secondary">Edit</Link>
                </td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={10} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>Nobody added yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
