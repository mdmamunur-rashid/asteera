import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import PrintButton from "@/components/PrintButton";
import { getBrandings, getDefaultBrand, getSettingsMap, normalizeLogoUrl } from "@/lib/settings";
import { fmt } from "@/lib/util";
import { markAllUnprinted } from "../actions";

export const dynamic = "force-dynamic";

export default async function BulkPrintSales({
  searchParams,
}: {
  searchParams: Promise<{ forceBrand?: string; ids?: string; ok?: string }>;
}) {
  const [{ forceBrand, ids: idsParam, ok }, brands, cfg] = await Promise.all([
    searchParams,
    getBrandings(),
    getSettingsMap(),
  ]);

  const selectedIds = (idsParam ?? "").split(",").map(Number).filter((n) => n > 0);
  const orders = selectedIds.length > 0
    ? await db.select().from(schema.orders).where(inArray(schema.orders.id, selectedIds)).orderBy(desc(schema.orders.id))
    : await db.select().from(schema.orders).where(and(isNull(schema.orders.printedAt), ne(schema.orders.invoiceNo, ""))).orderBy(desc(schema.orders.id)).limit(50);

  // Increment print count and record printedAt on every printed order
  const ids = orders.map((o) => o.id);
  if (ids.length > 0 && !ok) {
    await db
      .update(schema.orders)
      .set({
        printedAt: sql`NOW()`,
        printCount: sql`${schema.orders.printCount} + 1`,
      })
      .where(inArray(schema.orders.id, ids));
  }

  const defaultBrand = await getDefaultBrand();
  const brandMap = new Map(brands.map((b) => [b.name.trim().toLowerCase(), b]));
  const forcedBrand = forceBrand ? (brandMap.get(forceBrand.trim().toLowerCase()) ?? defaultBrand) : null;
  const sigUrl = cfg.authorized_signature_url || "";
  const allLines = ids.length > 0
    ? await db.select({ orderId: schema.orderLines.orderId, sku: schema.items.sku, name: schema.items.name, size: schema.items.size, imageUrl: schema.items.imageUrl, qty: schema.orderLines.qty, price: schema.orderLines.price })
        .from(schema.orderLines).innerJoin(schema.items, eq(schema.items.id, schema.orderLines.itemId)).where(inArray(schema.orderLines.orderId, ids))
    : [];

  return (
    <>
      <PrintButton floating />
      <div className="noprint toolbar">
        <PrintButton />
        <form action={markAllUnprinted}><button className="btn">Mark all unprinted as printed</button></form>
        <form className="toolbar" style={{ marginBottom: 0 }}>
          {idsParam && <input type="hidden" name="ids" value={idsParam} />}
          <select name="forceBrand" defaultValue={forceBrand ?? ""}>
            <option value="">Auto (by Page Name)</option>
            {brands.map((b) => <option key={b.id} value={b.name}>{b.name}</option>)}
          </select>
          <button className="btn secondary">Apply Logo</button>
        </form>
      </div>
      {ok && <div className="card noprint" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}
      {orders.length === 0 ? <div className="card"><p>No invoices to print.</p></div> : orders.map((o) => {
        const lines = allLines.filter((l) => l.orderId === o.id);
        const orderBrand = forcedBrand ?? brandMap.get((o.pageName || "").trim().toLowerCase()) ?? defaultBrand;
        return (
          <div key={o.id} className="invoice" style={{ marginBottom: 24, pageBreakAfter: "always" }}>
            <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "2px solid var(--primary)", paddingBottom: 12, marginBottom: 14 }}>
              <div>
                {orderBrand.logoUrl && <img src={orderBrand.logoUrl} alt={orderBrand.name} style={{ maxHeight: 76, maxWidth: 220, objectFit: "contain" }} />}
                <h3 style={{ margin: "4px 0 0" }}>{orderBrand.name}</h3>
                {orderBrand.phone && <small>Phone: {orderBrand.phone}</small>}
                {orderBrand.address && <><br /><small style={{ whiteSpace: "pre-line" }}>{orderBrand.address}</small></>}
              </div>
              <div style={{ textAlign: "right" }}>
                <h3 style={{ margin: 0 }}>Invoice #{o.invoiceNo}</h3>
                <small>Date: {o.date}</small>
              </div>
            </div>
            <p style={{ fontSize: 13 }}><b>Invoice To:</b> {o.customerName} ({o.phone})<br />{o.address}</p>
            <table className="invoice-table">
              <thead><tr><th>Sl.</th><th>Item</th><th>Qty</th><th>Price (৳)</th><th>Total (৳)</th></tr></thead>
              <tbody>
                {lines.map((l, i) => {
                  const imgUrl = normalizeLogoUrl(l.imageUrl);
                  return (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        {imgUrl && <img src={imgUrl} alt={l.name} style={{ width: 38, height: 38, objectFit: "cover", borderRadius: 4, border: "1px solid var(--line)", flexShrink: 0 }} />}
                        <span>{l.name} {l.size} <small>({l.sku})</small></span>
                      </div>
                    </td>
                    <td>{fmt(l.qty)}</td>
                    <td>৳ {fmt(l.price)}</td>
                    <td>৳ {fmt(l.qty * l.price)}</td>
                  </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr><td colSpan={4} align="right"><b>Total</b></td><td><b>৳ {fmt(o.total)}</b></td></tr>
                <tr><td colSpan={4} align="right"><b>Amount Due ({o.paymentMode})</b></td><td><b>৳ {fmt(Math.max(0, o.total - o.paid))}</b></td></tr>
              </tfoot>
            </table>
            <div className="sig-row">
              <div className="sig-box">
                <div className="sig-space">
                  {sigUrl && <img src={sigUrl} alt="Authorized Signature" style={{ maxHeight: 48, maxWidth: 180, objectFit: "contain" }} />}
                </div>
                <div className="sig-line">AUTHORIZED SIGNATURE</div>
              </div>
              <div className="sig-box">
                <div className="sig-space" />
                <div className="sig-line">CUSTOMER SIGNATURE</div>
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}
