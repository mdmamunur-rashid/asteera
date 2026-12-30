import { sql } from "drizzle-orm";
import { db } from "@/db";
import PayrollTabs from "@/components/PayrollTabs";
import { requirePayroll } from "@/lib/payroll-access";
import { ensurePayrollTables, getPayrollSettings } from "@/lib/payroll-data";
import { fmt } from "@/lib/util";
import { savePayrollSettings, savePieceRate } from "../actions";

export const dynamic = "force-dynamic";

export default async function PayrollSettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requirePayroll();
  const p = await searchParams;
  await ensurePayrollTables();
  const [s, rates] = await Promise.all([getPayrollSettings(), db.execute(sql`SELECT sku, work_type, rate FROM hr_piece_rates ORDER BY sku, work_type`)]);
  const back = <input type="hidden" name="back" value="/payroll/settings" />;

  return (
    <>
      <PayrollTabs active="settings" ok={p.ok} error={p.error} />
      <div className="card">
        <form action={savePayrollSettings} className="form">
          {back}
          <label>Commission is
            <select name="commissionBasis" defaultValue={s.commissionBasis} key={s.commissionBasis}>
              <option value="sale">A fixed amount per sale</option>
              <option value="percent">A percent of the product price</option>
            </select>
          </label>
          <label>Advance is taken back
            <select name="advanceMode" defaultValue={s.advanceMode} key={s.advanceMode}>
              <option value="full">In full from the next salary</option>
              <option value="instalment">In instalments</option>
            </select>
          </label>
          <label>Instalment per salary (৳)<input type="number" step="any" min="0" name="instalment" defaultValue={s.instalment || ""} placeholder="0" /></label>
          <button className="btn">Save settings</button>
        </form>
      </div>
      <div className="card">
        <b>Worker piece rates</b>
        <p style={{ fontSize: 12.5, color: "var(--muted)" }}>Only needed where a worker is paid differently from the Production Log. Without a rate here, one piece pays what the log shows for that work. A rate of 0 removes the entry.</p>
        <form action={savePieceRate} className="toolbar">
          {back}
          <input name="sku" placeholder="SKU" required />
          <input name="type" defaultValue="Sewing" placeholder="Work" required />
          <input type="number" step="any" min="0" name="rate" placeholder="৳ per piece" required />
          <button className="btn">Save rate</button>
        </form>
        <table>
          <thead><tr><th>SKU</th><th>Work</th><th>৳ per piece</th></tr></thead>
          <tbody>{(Array.from(rates) as Record<string, unknown>[]).map((r) => (
            <tr key={`${r.sku}|${r.work_type}`}><td><b>{String(r.sku).toUpperCase()}</b></td><td>{String(r.work_type)}</td><td>{fmt(Number(r.rate))}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}
