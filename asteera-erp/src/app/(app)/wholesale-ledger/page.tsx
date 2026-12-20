import Link from "next/link";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import PrintButton from "@/components/PrintButton";
import { getDefaultBrand } from "@/lib/settings";
import { fmt } from "@/lib/util";
import { deleteOrder } from "../sales/actions";
import { receiveWholesalePayment } from "./actions";

export const dynamic = "force-dynamic";

export default async function WholesaleLedgerPage({
  searchParams,
}: {
  searchParams: Promise<{ buyer?: string; phone?: string; ok?: string; error?: string }>;
}) {
  const [{ buyer = "", phone = "", ok, error }, brand] = await Promise.all([
    searchParams,
    getDefaultBrand(),
  ]);

  const rows = await db
    .select({
      customerName: schema.orders.customerName,
      phone: schema.orders.phone,
      ordersCount: sql<number>`COUNT(*)`,
      total: sql<number>`COALESCE(SUM(${schema.orders.total}),0)`,
      paid: sql<number>`COALESCE(SUM(${schema.orders.paid}),0)`,
    })
    .from(schema.orders)
    .where(and(eq(schema.orders.pageName, "Wholesale"), ne(schema.orders.status, "Cancelled")))
    .groupBy(schema.orders.customerName, schema.orders.phone);

  const buyerOrders = buyer
    ? await db
        .select()
        .from(schema.orders)
        .where(
          and(
            eq(schema.orders.pageName, "Wholesale"),
            eq(schema.orders.customerName, buyer),
            eq(schema.orders.phone, phone),
            ne(schema.orders.status, "Cancelled"),
          ),
        )
        .orderBy(desc(schema.orders.date), desc(schema.orders.id))
    : [];

  const grandBilled = rows.reduce((s, r) => s + Number(r.total), 0);
  const grandPaid = rows.reduce((s, r) => s + Number(r.paid), 0);
  const grandDue = Math.max(0, grandBilled - grandPaid);

  return (
    <>
      <div className="noprint" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Wholesale Ledger &amp; Receivables</h2>
        <div style={{ display: "flex", gap: 8 }}>
          <Link href="/sales/new?pageName=Wholesale" className="btn">+ New Wholesale Bill</Link>
          {buyer && <PrintButton />}
        </div>
      </div>

      {error && <div className="err noprint">{error}</div>}
      {ok && <div className="card noprint" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <div className="grid noprint" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
        <div className="stat c-blue"><b>৳ {fmt(grandBilled)}</b><span>Total Wholesale Billed</span></div>
        <div className="stat c-green"><b>৳ {fmt(grandPaid)}</b><span>Cash Collected</span></div>
        <div className="stat c-rose"><b>৳ {fmt(grandDue)}</b><span>Total Receivable Due</span></div>
      </div>

      <div className="card noprint">
        <table>
          <thead><tr><th>Buyer / Shop</th><th>Phone</th><th>Orders</th><th>Total Billed</th><th>Cash Paid</th><th>Balance Due</th><th>Statement &amp; Payment</th></tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const due = Math.max(0, Number(r.total) - Number(r.paid));
              const isSelected = buyer === r.customerName && phone === r.phone;
              return (
                <tr key={i} style={isSelected ? { background: "#fffbeb" } : undefined}>
                  <td><b>{r.customerName}</b></td>
                  <td>{r.phone || "—"}</td>
                  <td>{r.ordersCount}</td>
                  <td>৳ {fmt(r.total)}</td>
                  <td>৳ {fmt(r.paid)}</td>
                  <td><b style={{ color: due > 0 ? "#b91c1c" : "#047857" }}>৳ {fmt(due)}</b></td>
                  <td>
                    <Link
                      href={`/wholesale-ledger?buyer=${encodeURIComponent(r.customerName)}&phone=${encodeURIComponent(r.phone)}`}
                      className="btn secondary"
                      style={{ padding: "4px 10px", fontSize: 12 }}
                    >
                      View / Receive Pay
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p>No wholesale ledger entries yet. <Link href="/wholesale">View Wholesale Orders</Link></p>}
      </div>

      {buyer && (
        <div className="invoice" style={{ maxWidth: "100%" }}>
          <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "2px solid var(--primary)", paddingBottom: 10, marginBottom: 14 }}>
            <div>
              {brand.logoUrl && <img src={brand.logoUrl} alt={brand.name} style={{ maxHeight: 54, maxWidth: 180, objectFit: "contain" }} />}
              <h3 style={{ margin: "4px 0 0" }}>{brand.name} — Wholesale Buyer Statement</h3>
              <small><b>Buyer:</b> {buyer} {phone ? `(${phone})` : ""}</small>
            </div>
            <div className="noprint">
              <form action={receiveWholesalePayment} className="toolbar" style={{ marginBottom: 0 }}>
                <input type="hidden" name="customerName" value={buyer} />
                <input type="hidden" name="phone" value={phone} />
                <input type="number" step="any" min={1} name="amount" placeholder="Receive amount (৳)" required />
                <button className="btn">Receive Payment</button>
              </form>
            </div>
          </div>

          <table className="invoice-table">
            <thead><tr><th>Invoice #</th><th>Date</th><th>Status</th><th>Billed (৳)</th><th>Paid (৳)</th><th>Due (৳)</th><th className="noprint">Actions</th></tr></thead>
            <tbody>
              {buyerOrders.map((o) => (
                <tr key={o.id}>
                  <td><Link href={`/sales/${o.id}`}><b>{o.invoiceNo}</b></Link></td>
                  <td>{o.date}</td>
                  <td>{o.status}</td>
                  <td>৳ {fmt(o.total)}</td>
                  <td>৳ {fmt(o.paid)}</td>
                  <td><b>৳ {fmt(Math.max(0, o.total - o.paid))}</b></td>
                  <td className="noprint" style={{ whiteSpace: "nowrap" }}>
                    <Link href={`/sales/${o.id}`} className="btn secondary" style={{ padding: "4px 8px", fontSize: 12, marginRight: 6 }}>Edit</Link>
                    <form action={deleteOrder} style={{ display: "inline", margin: 0 }}>
                      <input type="hidden" name="id" value={o.id} />
                      <input type="hidden" name="returnTo" value={`/wholesale-ledger?buyer=${encodeURIComponent(buyer)}&phone=${encodeURIComponent(phone)}`} />
                      <button className="link">Delete</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
