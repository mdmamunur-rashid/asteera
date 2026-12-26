import { asc, desc, gt } from "drizzle-orm";
import { db, schema } from "@/db";
import CourierCsvClient from "@/components/CourierCsvClient";
import { fmt } from "@/lib/util";
import { applyCourierSettlement } from "./actions";

export const dynamic = "force-dynamic";

export default async function CourierPaymentCsvPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { ok, error } = await searchParams;
  const [orders, accounts, settled] = await Promise.all([
    db.select({
      id: schema.orders.id,
      invoiceNo: schema.orders.invoiceNo,
      trackingNo: schema.orders.trackingNo,
      customerName: schema.orders.customerName,
      total: schema.orders.total,
      paid: schema.orders.paid,
      paymentMode: schema.orders.paymentMode,
      status: schema.orders.status,
      courierPaid: schema.orders.courierPaid,
    }).from(schema.orders).orderBy(desc(schema.orders.id)), // every order can be matched
    db.select({ id: schema.cashAccounts.id, name: schema.cashAccounts.name, balance: schema.cashAccounts.balance })
      .from(schema.cashAccounts).orderBy(asc(schema.cashAccounts.name)),
    db.select().from(schema.orders).where(gt(schema.orders.courierPaid, 0)).orderBy(desc(schema.orders.id)).limit(50),
  ]);

  return (
    <>
      <h2>Courier Payment CSV</h2>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <CourierCsvClient orders={orders} accounts={accounts} applyAction={applyCourierSettlement} />

      <div className="card">
        <b>Recently Settled Courier Orders ({settled.length})</b>
        <table style={{ marginTop: 10 }}>
          <thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Courier</th><th>Status</th><th>Order Total</th><th>Courier Paid</th></tr></thead>
          <tbody>
            {settled.map((o) => (
              <tr key={o.id}>
                <td><b>{o.invoiceNo}</b></td>
                <td>{o.date}</td>
                <td>{o.customerName}</td>
                <td>{o.courier || "—"}</td>
                <td><span className="badge ok">{o.status}</span></td>
                <td>৳ {fmt(o.total)}</td>
                <td><b>৳ {fmt(o.courierPaid)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
        {settled.length === 0 && <p style={{ color: "var(--muted)" }}>No courier CSV settlements applied yet.</p>}
      </div>
    </>
  );
}
