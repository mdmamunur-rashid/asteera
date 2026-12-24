import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import InvoiceDocument from "@/components/InvoiceDocument";
import PrintButton from "@/components/PrintButton";
import PrintFitPage from "@/components/PrintFitPage";
import { getBrandings, getDefaultBrand, getSettingsMap, normalizeLogoUrl } from "@/lib/settings";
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
        const orderSizes = (o.size || "").split(/[,/]+/).map((x) => x.trim()).filter(Boolean);
        const invoiceRows = lines.length > 0
          ? lines.map((l, idx) => ({
              key: `${o.id}-${idx}`,
              name: l.name,
              sku: l.sku,
              size: orderSizes[idx] || (lines.length === 1 ? orderSizes[0] : "") || l.size || "—",
              imageUrl: normalizeLogoUrl(l.imageUrl),
              qty: l.qty,
              price: l.price,
            }))
          : (o.productSku || "").split(/[,/]+/).map((sk) => sk.trim()).filter(Boolean).map((sk, idx, arr) => {
              const qtys = (o.productQty || "").split(/[,/]+/).map((q) => Math.max(1, Number(q.trim()) || 1));
              const names = (o.productNameList || "").split(/[/,]+/).map((x) => x.trim()).filter(Boolean);
              const qty = arr.length === 1 ? (qtys[0] || 1) : (qtys.length === arr.length ? qtys[idx] : 1);
              const price = arr.length === 1 ? Math.max(0, o.total - o.deliveryCharge) / qty : 0;
              return {
                key: `${o.id}-fb-${idx}`,
                name: names[idx] || names[0] || sk,
                sku: sk,
                size: orderSizes[idx] || orderSizes[0] || "—",
                imageUrl: "",
                qty,
                price,
              };
            });
        const orderBrand = forcedBrand ?? brandMap.get((o.pageName || "").trim().toLowerCase()) ?? defaultBrand;
        return (
          <PrintFitPage key={o.id}>
          <InvoiceDocument
            brand={orderBrand}
            invoiceNo={o.invoiceNo || `#${o.id}`}
            date={o.date}
            customerName={o.customerName}
            phone={o.phone}
            address={o.address}
            courier={o.courier}
            trackingNo={o.trackingNo}
            paymentMode={o.paymentMode}
            rows={invoiceRows}
            deliveryCharge={o.deliveryCharge}
            discount={o.discount}
            returnCost={o.returnCost}
            total={o.total}
            paid={o.paid}
            note={o.note}
            sigUrl={sigUrl}
          />
          </PrintFitPage>
        );
      })}
    </>
  );
}
