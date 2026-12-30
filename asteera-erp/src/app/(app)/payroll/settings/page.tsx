import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import PayrollTabs from "@/components/PayrollTabs";
import { requirePayroll } from "@/lib/payroll-access";
import { ensurePayrollTables, getPayrollSettings } from "@/lib/payroll-data";
import { getFieldSettings } from "@/lib/production-fields";
import { getWorks } from "@/lib/production-works";
import { getSkuWorkRates } from "@/lib/sku-work-rates";
import { fmt } from "@/lib/util";
import { fieldsFor, unitPrice, workTypes } from "@/lib/work-rows";
import { savePayrollSettings, savePieceRate } from "../actions";

export const dynamic = "force-dynamic";

export default async function PayrollSettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requirePayroll();
  const p = await searchParams;
  await ensurePayrollTables();
  const [s, rates, refs, ownRates, fields, works] = await Promise.all([
    getPayrollSettings(), db.execute(sql`SELECT sku, work_type, rate FROM hr_piece_rates`),
    db.select().from(schema.skuProductionRefs), getSkuWorkRates(), getFieldSettings(), getWorks(),
  ]);
  // What one piece pays: the rate set here, else the SKU's rate as new work in the Production Log takes it.
  const own = new Map((Array.from(rates) as Record<string, unknown>[]).map((r) => [`${r.sku}|${r.work_type}`, Number(r.rate)]));
  const paidTypes = [...new Set([...workTypes(works, fields), "Embroidery"])].filter((t) => fieldsFor(fields, t).worker);
  const lines = new Map<string, { sku: string; type: string; basis: string; pay: number; set: boolean }>();
  for (const r of refs) {
    const sku = r.sku.trim().toLowerCase();
    for (const type of paidTypes) {
      const use = fieldsFor(fields, type);
      const price = unitPrice(type, { sewUnitCost: r.sewUnitCost, printRate: r.printRate, fabricPerUnit: r.fabricPerUnit, works: ownRates[sku] }, use.rate, use.perGoj);
      if (price.missing) continue;
      const basis = price.goj ? `৳${fmt(price.rate)} per goj × ${fmt(price.perPiece)} goj` : `৳${fmt(price.rate)} per piece`;
      lines.set(`${sku}|${type}`, { sku, type, basis, pay: Math.round(price.rate * (price.goj ? price.perPiece : 1) * 100) / 100, set: false });
    }
  }
  for (const [key, rate] of own) {
    const [sku, type] = key.split("|");
    lines.set(key, { sku, type, basis: "Set here", pay: rate, set: true });
  }
  const table = [...lines.values()].sort((a, b) => a.sku.localeCompare(b.sku) || a.type.localeCompare(b.type));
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
        <p style={{ fontSize: 12.5, color: "var(--muted)" }}>These come from each SKU&apos;s rates in SKU Fabric Need. Enter a rate below only where a worker is paid differently; a rate of 0 goes back to the SKU&apos;s rate. Work already in the Production Log keeps the rate it was added with.</p>
        <form action={savePieceRate} className="toolbar">
          {back}
          <input name="sku" placeholder="SKU" required />
          <input name="type" defaultValue="Sewing" placeholder="Work" required />
          <input type="number" step="any" min="0" name="rate" placeholder="৳ per piece" required />
          <button className="btn">Save rate</button>
        </form>
        <table>
          <thead><tr><th>SKU</th><th>Work</th><th>Rate from</th><th>Pays per piece</th></tr></thead>
          <tbody>
            {table.map((l) => (
              <tr key={`${l.sku}|${l.type}`}><td><b>{l.sku.toUpperCase()}</b></td><td>{l.type}</td><td>{l.set ? <span className="badge warn">{l.basis}</span> : l.basis}</td><td>৳ {fmt(l.pay)}</td></tr>
            ))}
            {table.length === 0 && <tr><td colSpan={4} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No sewing rates yet. Add them in SKU Fabric Need.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
