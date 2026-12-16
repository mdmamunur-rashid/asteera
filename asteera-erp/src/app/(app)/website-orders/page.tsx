import Link from "next/link";
import { desc, eq, or } from "drizzle-orm";
import { db, schema } from "@/db";
import WebsiteOrdersClient from "@/components/WebsiteOrdersClient";
import { getBrandings } from "@/lib/settings";
import { deleteWebsiteOrder, sendToOrderSheet, updateWebsiteOrder } from "./actions";

export const dynamic = "force-dynamic";

export default async function WebsiteOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; ok?: string; error?: string }>;
}) {
  const [{ view, ok, error }, brands] = await Promise.all([searchParams, getBrandings()]);
  const showAll = view === "all";

  const rows = await db
    .select()
    .from(schema.orders)
    .where(showAll ? or(eq(schema.orders.status, ""), eq(schema.orders.initiateBy, "Website")) : eq(schema.orders.status, ""))
    .orderBy(desc(schema.orders.id))
    .limit(300);

  const brandNames = Array.from(new Set([...brands.map((b) => b.name), "Asteera", "Hayabin", "Website"]));

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ margin: 0 }}>Website Orders Queue</h2>
        <div className="tabs" style={{ marginBottom: 0 }}>
          <Link href="/website-orders" className={`tab ${!showAll ? "active" : ""}`}>Pending (Blank Status)</Link>
          <Link href="/website-orders?view=all" className={`tab ${showAll ? "active" : ""}`}>All Website Orders</Link>
        </div>
      </div>

      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <WebsiteOrdersClient
        rows={rows.map((r) => ({
          id: r.id,
          invoiceNo: r.invoiceNo,
          websiteOrderNo: r.websiteOrderNo,
          pageName: r.pageName,
          date: r.date,
          customerName: r.customerName,
          phone: r.phone,
          address: r.address,
          district: r.district,
          productSku: r.productSku,
          productNameList: r.productNameList,
          productQty: r.productQty,
          size: r.size,
          deliveryCharge: r.deliveryCharge,
          discount: r.discount,
          paid: r.paid,
          total: r.total,
          paymentMode: r.paymentMode,
          note: r.note,
          status: r.status,
        }))}
        brandNames={brandNames}
        sendAction={sendToOrderSheet}
        updateAction={updateWebsiteOrder}
        deleteAction={deleteWebsiteOrder}
      />

      <div className="card" style={{ fontSize: 12, color: "var(--muted)" }}>
        <b>Website API Endpoint (Single or Bulk):</b>{" "}
        <code>POST https://asteera.erp.innerspinbd.com/api/orders/website</code>{" "}
        (Header: <code>x-api-key</code> from Settings)
        <pre style={{ margin: "8px 0 0", padding: 10, background: "#f8fafc", borderRadius: 6, overflowX: "auto", color: "#1e293b" }}>
{`{
  "orders": [
    {
      "websiteOrderNo": "WEB-1001",
      "pageName": "Asteera",
      "customerName": "Rahim",
      "phone": "01711000000",
      "address": "Uttara Sector 7, Dhaka",
      "items": [{ "sku": "AST-01", "name": "Abaya", "size": "54", "qty": 1, "price": 1850 }],
      "deliveryCharge": 70,
      "discount": 0,
      "paid": 0
    }
  ]
}`}
        </pre>
      </div>
    </>
  );
}
