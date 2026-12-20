import Link from "next/link";
import { and, desc, eq, gte, lte, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import PrintButton from "@/components/PrintButton";
import { getDefaultBrand } from "@/lib/settings";
import { fmt, today } from "@/lib/util";
import { deleteLedgerEntry, deleteSupplierPayment, payLedger, paySupplierLumpSum, updateLedgerEntry } from "../production/actions";

export const dynamic = "force-dynamic";

export default async function Ledger({
  searchParams,
}: {
  searchParams: Promise<{ supplierId?: string; from?: string; to?: string; editBill?: string; ok?: string; error?: string }>;
}) {
  const [{ supplierId = "", from = "", to = "", editBill = "", ok, error }, sups, allEntries, brand] = await Promise.all([
    searchParams,
    db.select().from(schema.suppliers),
    db.select().from(schema.ledgerEntries).orderBy(desc(schema.ledgerEntries.date), desc(schema.ledgerEntries.id)),
    getDefaultBrand(),
  ]);

  const supMap = new Map(sups.map((s) => [s.id, s]));
  const activeSupId = Number(supplierId) || 0;
  const activeSup = activeSupId ? supMap.get(activeSupId) : undefined;

  const payFilters: SQL[] = [];
  if (activeSupId) payFilters.push(eq(schema.supplierPayments.supplierId, activeSupId));
  if (from) payFilters.push(gte(schema.supplierPayments.date, from));
  if (to) payFilters.push(lte(schema.supplierPayments.date, to));

  const payments = await db
    .select()
    .from(schema.supplierPayments)
    .where(payFilters.length > 0 ? and(...payFilters) : undefined)
    .orderBy(desc(schema.supplierPayments.date), desc(schema.supplierPayments.id))
    .limit(200);

  // Per-supplier aggregate summary
  const summaryBySup = new Map<number, { due: number; paid: number }>();
  for (const e of allEntries) {
    const cur = summaryBySup.get(e.supplierId) ?? { due: 0, paid: 0 };
    cur.due += Number(e.totalDue);
    cur.paid += Number(e.amountPaid);
    summaryBySup.set(e.supplierId, cur);
  }

  const visibleEntries = allEntries.filter((e) => {
    if (activeSupId && e.supplierId !== activeSupId) return false;
    if (from && e.date < from) return false;
    if (to && e.date > to) return false;
    return true;
  });

  const editBillId = Number(editBill) || 0;
  const editingBill = editBillId > 0 ? allEntries.find((e) => e.id === editBillId) : undefined;

  const totalDue = visibleEntries.reduce((s, e) => s + Number(e.totalDue), 0);
  const totalPaid = visibleEntries.reduce((s, e) => s + Number(e.amountPaid), 0);
  const totalBal = Math.max(0, totalDue - totalPaid);

  return (
    <>
      <div className="noprint" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Supplier Ledger &amp; Payment Memo</h2>
        <PrintButton />
      </div>

      {error && <div className="err noprint">{error}</div>}
      {ok && <div className="card noprint" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      {editingBill && (
        <div className="card noprint" style={{ borderLeft: "4px solid var(--primary)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <b>Edit Ledger Bill ({editingBill.ref})</b>
            <Link href="/ledger" className="btn secondary" style={{ padding: "4px 10px", fontSize: 12 }}>Cancel</Link>
          </div>
          <form action={updateLedgerEntry} className="form">
            <input type="hidden" name="id" value={editingBill.id} />
            <label>Date<input type="date" name="date" defaultValue={editingBill.date} /></label>
            <label>SKU<input name="sku" defaultValue={editingBill.sku} /></label>
            <label>Description<input name="description" defaultValue={editingBill.description} /></label>
            <label>Qty<input type="number" step="any" name="qty" defaultValue={editingBill.qty} /></label>
            <label>Unit Cost (৳)<input type="number" step="any" name="unitCost" defaultValue={editingBill.unitCost} /></label>
            <label>Total Due (৳)<input type="number" step="any" name="totalDue" defaultValue={editingBill.totalDue} /></label>
            <label>Amount Paid (৳)<input type="number" step="any" name="amountPaid" defaultValue={editingBill.amountPaid} /></label>
            <button className="btn">Save Changes</button>
          </form>
        </div>
      )}

      {/* 1. Make Partial / Lump-Sum Payment */}
      <div className="card noprint">
        <h3 style={{ marginTop: 0 }}>Make Supplier Payment (Partial or Full)</h3>
        <form action={paySupplierLumpSum} className="form">
          <label>Supplier *
            <select name="supplierId" defaultValue={activeSupId || ""} required>
              <option value="">— Select Supplier —</option>
              {sups.map((s) => {
                const sum = summaryBySup.get(s.id);
                const bal = sum ? Math.max(0, sum.due - sum.paid) : 0;
                return <option key={s.id} value={s.id}>{s.name} (Due: ৳{fmt(bal)})</option>;
              })}
            </select>
          </label>
          <label>Payment Amount (৳) *<input type="number" step="any" min={1} name="amount" required placeholder="e.g. 100000" /></label>
          <label>Date<input type="date" name="date" defaultValue={today()} /></label>
          <label>Method
            <select name="method">
              <option>Cash</option><option>Bank</option><option>bKash</option><option>Nagad</option><option>Cheque</option>
            </select>
          </label>
          <label>Note / Voucher #<input name="note" placeholder="Reference / note..." /></label>
          <button className="btn">Record Payment</button>
        </form>
      </div>

      {/* 2. Supplier Summary Cards / Filter */}
      <div className="card noprint">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>Supplier Balances</h3>
          <form className="toolbar" style={{ marginBottom: 0 }}>
            <select name="supplierId" defaultValue={supplierId}>
              <option value="">All Suppliers</option>
              {sups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <input type="date" name="from" defaultValue={from} />
            <input type="date" name="to" defaultValue={to} />
            <button className="btn secondary">Filter Statement</button>
            {(supplierId || from || to) && <Link href="/ledger" className="btn danger">Reset</Link>}
          </form>
        </div>

        <table>
          <thead><tr><th>Supplier</th><th>Type</th><th>Total Billed (৳)</th><th>Total Paid (৳)</th><th>Balance Due (৳)</th><th>Statement</th></tr></thead>
          <tbody>
            {Array.from(summaryBySup.entries()).map(([sid, sum]) => {
              const sup = supMap.get(sid);
              const bal = Math.max(0, sum.due - sum.paid);
              return (
                <tr key={sid} style={sid === activeSupId ? { background: "#fffbeb" } : undefined}>
                  <td><b>{sup?.name ?? `Supplier #${sid}`}</b></td>
                  <td><span className="badge info">{sup?.type ?? "—"}</span></td>
                  <td>৳ {fmt(sum.due)}</td>
                  <td>৳ {fmt(sum.paid)}</td>
                  <td><b style={{ color: bal > 0 ? "#b91c1c" : "#047857" }}>৳ {fmt(bal)}</b></td>
                  <td>
                    <Link href={`/ledger?supplierId=${sid}`} className="btn secondary" style={{ padding: "4px 10px", fontSize: 12 }}>
                      View / Print Memo
                    </Link>
                  </td>
                </tr>
              );
            })}
            {summaryBySup.size === 0 && (
              <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--muted)", padding: 16 }}>No supplier bills recorded yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* 3. Printable Statement / Memo */}
      <div className="invoice" style={{ maxWidth: "100%" }}>
        <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "2px solid var(--primary)", paddingBottom: 10, marginBottom: 14 }}>
          <div>
            {brand.logoUrl && <img src={brand.logoUrl} alt={brand.name} style={{ maxHeight: 54, maxWidth: 180, objectFit: "contain" }} />}
            <h3 style={{ margin: "4px 0 0" }}>{brand.name} — Supplier Ledger &amp; Payment Memo</h3>
            {activeSup ? (
              <small><b>Supplier:</b> {activeSup.name} ({activeSup.code}) {activeSup.phone ? `· ${activeSup.phone}` : ""}</small>
            ) : (
              <small>All Suppliers Statement</small>
            )}
          </div>
          <div style={{ textAlign: "right", fontSize: 13 }}>
            <b>Total Billed:</b> ৳ {fmt(totalDue)}<br />
            <b>Total Paid:</b> ৳ {fmt(totalPaid)}<br />
            <b style={{ color: totalBal > 0 ? "#b91c1c" : "#047857" }}>Balance Due: ৳ {fmt(totalBal)}</b>
          </div>
        </div>

        {payments.length > 0 && (
          <div style={{ marginBottom: 18 }}>
            <h4 style={{ margin: "0 0 8px" }}>Payment History</h4>
            <table className="invoice-table">
              <thead><tr><th>Date</th><th>Supplier</th><th>Method</th><th>Note / Voucher</th><th>Amount Paid (৳)</th><th className="noprint">Actions</th></tr></thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td>{p.date}</td>
                    <td>{supMap.get(p.supplierId)?.name ?? `#${p.supplierId}`}</td>
                    <td>{p.method}</td>
                    <td>{p.note || "—"}</td>
                    <td><b>৳ {fmt(p.amount)}</b></td>
                    <td className="noprint">
                      <form action={deleteSupplierPayment} style={{ display: "inline", margin: 0 }}>
                        <input type="hidden" name="id" value={p.id} />
                        <button className="link">Delete</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h4 style={{ margin: "0 0 8px" }}>Bill Details</h4>
        <table className="invoice-table">
          <thead><tr><th>Ref</th><th>Date</th><th>Supplier</th><th>SKU / Item</th><th>Qty</th><th>Rate</th><th>Due (৳)</th><th>Paid (৳)</th><th>Balance (৳)</th><th>Status</th><th className="noprint" /></tr></thead>
          <tbody>
            {visibleEntries.map((e) => {
              const bal = Math.max(0, e.totalDue - e.amountPaid);
              const st = bal <= 0 ? "Paid" : e.amountPaid > 0 ? "Partial" : "Unpaid";
              return (
                <tr key={e.id}>
                  <td>{e.ref}</td>
                  <td>{e.date}</td>
                  <td>{supMap.get(e.supplierId)?.name ?? "—"}</td>
                  <td>{e.sku}{e.description ? <><br /><small style={{ color: "var(--muted)" }}>{e.description}</small></> : ""}</td>
                  <td>{fmt(e.qty)}</td>
                  <td>৳ {fmt(e.unitCost)}</td>
                  <td>৳ {fmt(e.totalDue)}</td>
                  <td>৳ {fmt(e.amountPaid)}</td>
                  <td><b>৳ {fmt(bal)}</b></td>
                  <td><span className={`badge ${st === "Paid" ? "ok" : st === "Unpaid" ? "bad" : "warn"}`}>{st}</span></td>
                  <td className="noprint" style={{ whiteSpace: "nowrap" }}>
                    <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                      {bal > 0 && (
                        <form action={payLedger} style={{ display: "inline-flex", gap: 4, margin: 0 }}>
                          <input type="hidden" name="id" value={e.id} />
                          <input name="amount" type="number" step="any" placeholder="Pay" style={{ width: 70, padding: "4px 6px", fontSize: 12 }} />
                          <button className="btn secondary" style={{ padding: "4px 8px", fontSize: 12 }}>Pay</button>
                        </form>
                      )}
                      <Link href={`/ledger?editBill=${e.id}`} className="btn secondary" style={{ padding: "4px 8px", fontSize: 12 }}>Edit</Link>
                      <form action={deleteLedgerEntry} style={{ display: "inline", margin: 0 }}>
                        <input type="hidden" name="id" value={e.id} />
                        <button className="link">Delete</button>
                      </form>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="sig-row">
          <div className="sig-box"><div className="sig-space" /><div className="sig-line">AUTHORIZED SIGNATURE</div></div>
          <div className="sig-box"><div className="sig-space" /><div className="sig-line">SUPPLIER SIGNATURE</div></div>
        </div>
      </div>
    </>
  );
}
