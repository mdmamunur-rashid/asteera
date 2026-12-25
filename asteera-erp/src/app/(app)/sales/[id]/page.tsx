import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, asc, desc, eq, like, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import InvoiceDocument from "@/components/InvoiceDocument";
import LineEditor from "@/components/LineEditor";
import PrintButton from "@/components/PrintButton";
import { canViewAllOrders, getSession, resolvePermissions } from "@/lib/auth";
import { getBrandByName, getBrandings, getSettingsMap, normalizeLogoUrl } from "@/lib/settings";
import { ALL_STATUSES, fmt, last10 } from "@/lib/util";
import PathaoDeliveryCard from "@/components/PathaoDeliveryCard";
import { getOrderLoc } from "@/lib/pathao-loc";
import { saveOrderPathaoLocation, syncOrderPathaoStatus } from "../pathao-actions";
import { markPrinted, payOrder, processReturn, sendToPathao, sendToSteadfast, setOrderStatus, updateOrder } from "../actions";

export const dynamic = "force-dynamic";

export default async function OrderDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ forceBrand?: string; ok?: string; error?: string; warn?: string }>;
}) {
  const [{ id: rawId }, { forceBrand, ok, error, warn }, s] = await Promise.all([params, searchParams, getSession()]);
  const id = Number(rawId);
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id)).limit(1);
  if (!o) notFound();

  if (s) {
    const [dbUser] = await db.select().from(schema.users).where(eq(schema.users.id, s.uid)).limit(1);
    const liveSession = dbUser
      ? { uid: dbUser.id, name: dbUser.name, role: dbUser.role, permissions: resolvePermissions(dbUser.role, dbUser.permissions) }
      : s;
    if (!canViewAllOrders(liveSession) && o.initiateBy.trim().toLowerCase() !== liveSession.name.trim().toLowerCase()) {
      redirect("/sales?error=You+can+only+view+your+own+submitted+orders");
    }
  }

  const p10 = last10(o.phone);
  const pathaoLoc = await getOrderLoc(id).catch(() => null);
  const [lines, allItems, brands, activeBrand, cfg, returns, candidateOrders] = await Promise.all([
    db.select({ id: schema.orderLines.id, itemId: schema.orderLines.itemId, sku: schema.items.sku, name: schema.items.name, size: schema.items.size, imageUrl: schema.items.imageUrl, qty: schema.orderLines.qty, price: schema.orderLines.price })
      .from(schema.orderLines).innerJoin(schema.items, eq(schema.items.id, schema.orderLines.itemId)).where(eq(schema.orderLines.orderId, id)),
    db.select().from(schema.items).orderBy(asc(schema.items.sku)),
    getBrandings(),
    getBrandByName(forceBrand || o.pageName),
    getSettingsMap(),
    db.select().from(schema.orderReturns).where(eq(schema.orderReturns.orderId, id)).orderBy(desc(schema.orderReturns.id)),
    p10.length >= 6
      ? db.select().from(schema.orders).where(and(ne(schema.orders.id, id), like(schema.orders.phone, `%${p10.slice(-6)}`))).orderBy(desc(schema.orders.id)).limit(50)
      : db.select().from(schema.orders).where(and(ne(schema.orders.id, id), eq(schema.orders.customerName, o.customerName))).orderBy(desc(schema.orders.id)).limit(20),
  ]);

  const prevOrders = p10.length === 10
    ? candidateOrders.filter((c) => last10(c.phone) === p10).slice(0, 15)
    : candidateOrders;
  const sameDayDups = p10.length === 10 && o.status !== "Cancelled" && o.dupAccepted === 0
    ? prevOrders.filter((p) => p.date === o.date && p.status !== "Cancelled" && p.dupAccepted === 0)
    : [];

  const orderSizes = (o.size || "").split(/[,/]+/).map((x) => x.trim()).filter(Boolean);
  const invoiceRows = lines.length > 0
    ? lines.map((l, idx) => ({
        key: String(l.id),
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
          key: `fb-${idx}`,
          name: names[idx] || names[0] || sk,
          sku: sk,
          size: orderSizes[idx] || orderSizes[0] || "—",
          imageUrl: "",
          qty,
          price,
        };
      });

  const sigUrl = cfg.authorized_signature_url || "";
  const due = Math.max(0, o.total - o.paid);

  return (
    <>
      <PrintButton floating />
      {error && <div className="err noprint">{error}</div>}
      {warn && <div className="err noprint">{warn}</div>}
      {sameDayDups.length > 0 && (
        <div className="err noprint">
          <b>Same-day duplicate phone warning ({p10}):</b>{" "}
          {sameDayDups.map((d) => (
            <Link key={d.id} href={`/sales/${d.id}`} style={{ marginRight: 8, textDecoration: "underline", color: "#991b1b" }}>
              {d.invoiceNo} ({d.status})
            </Link>
          ))}
        </div>
      )}
      {ok && <div className="card noprint" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <InvoiceDocument
        brand={activeBrand}
        invoiceNo={o.invoiceNo || `#${o.id}`}
        date={o.date}
        customerName={o.customerName}
        phone={o.phone}
        address={o.address}
        courier={o.courier}
        trackingNo={o.trackingNo}
        paymentMode={o.paymentMode}
        status={o.status}
        printedAt={o.printedAt}
        rows={invoiceRows}
        deliveryCharge={o.deliveryCharge}
        discount={o.discount}
        returnCost={o.returnCost}
        total={o.total}
        paid={o.paid}
        note={o.note}
        sigUrl={sigUrl}
        topRightControl={
          <form className="toolbar" style={{ justifyContent: "flex-end", marginBottom: 0 }}>
            <select name="forceBrand" defaultValue={forceBrand ?? activeBrand.name}>
              {brands.map((b) => <option key={b.id} value={b.name}>{b.name}</option>)}
            </select>
            <button className="btn secondary">Switch Logo</button>
          </form>
        }
      />

      <details className="noprint card" style={{ maxWidth: 860, margin: "16px auto" }}>
        <summary className="btn secondary" style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer", listStyle: "none" }}>
          Pathao: delivery area, price &amp; status
          {pathaoLoc && <span className="badge ok">{pathaoLoc.zoneName || "Area saved"}</span>}
        </summary>
        <div style={{ marginTop: 12 }}>
          {o.courier === "Pathao" && o.trackingNo && (
            <form action={syncOrderPathaoStatus} style={{ marginBottom: 12 }}>
              <input type="hidden" name="id" value={id} />
              <button className="btn secondary">Sync status from Pathao</button>
              <small style={{ marginLeft: 8, color: "var(--muted)" }}>Current: <b>{o.status}</b> · tracking {o.trackingNo}</small>
            </form>
          )}
          <PathaoDeliveryCard orderId={id} pageName={o.pageName} initial={pathaoLoc} cod={Math.max(0, o.total - o.paid)} saveAction={saveOrderPathaoLocation} />
        </div>
      </details>

      <div className="noprint card" style={{ maxWidth: 860, margin: "16px auto" }}>
        <div className="toolbar">
          <PrintButton />
          <form action={markPrinted}><input type="hidden" name="id" value={id} /><button className="btn secondary">Mark printed</button></form>
          <form action={sendToSteadfast}><input type="hidden" name="id" value={id} /><button className="btn">Send to Steadfast</button></form>
          <form action={sendToPathao}><input type="hidden" name="id" value={id} /><button className="btn">Send to Pathao</button></form>
        </div>
        <form action={setOrderStatus} className="form">
          <input type="hidden" name="id" value={id} />
          <label>Status<select name="status" defaultValue={o.status}>{ALL_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>
          <label>Courier<input name="courier" defaultValue={o.courier} /></label>
          <label>Tracking no<input name="trackingNo" defaultValue={o.trackingNo} /></label>
          <button className="btn">Update</button>
        </form>
        <form action={payOrder} className="form" style={{ marginTop: 12 }}>
          <input type="hidden" name="id" value={id} />
          <label>Record payment<input name="amount" type="number" step="any" /></label>
          <button className="btn">Add payment</button>
        </form>
      </div>

      <details className="noprint card" style={{ maxWidth: 860, margin: "16px auto" }}>
        <summary><b>Edit Order Details &amp; Line Items</b></summary>
        <form action={updateOrder} style={{ marginTop: 12 }}>
          <input type="hidden" name="id" value={id} />
          <div className="form" style={{ marginBottom: 12 }}>
            <label>Date<input type="date" name="date" defaultValue={o.date} /></label>
            <label>Customer Name<input name="customerName" defaultValue={o.customerName} required /></label>
            <label>Phone<input name="phone" defaultValue={o.phone} /></label>
            <label>Address<input name="address" defaultValue={o.address} /></label>
            <label>Page / Brand<input name="pageName" defaultValue={o.pageName} /></label>
            <label>Status<select name="status" defaultValue={o.status}>{ALL_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>
            <label>Payment<select name="paymentMode" defaultValue={o.paymentMode}><option>COD</option><option>Paid</option></select></label>
            <label>Delivery Charge<input type="number" step="any" name="deliveryCharge" defaultValue={o.deliveryCharge} /></label>
            <label>Discount<input type="number" step="any" name="discount" defaultValue={o.discount} /></label>
            <label>Return Cost<input type="number" step="any" name="returnCost" defaultValue={o.returnCost} /></label>
            <label>Paid<input type="number" step="any" name="paid" defaultValue={o.paid} /></label>
            <label>Note<input name="note" defaultValue={o.note} /></label>
          </div>
          <LineEditor
            priceLabel="Price (MRP)"
            options={allItems.map((i) => ({ id: i.id, label: `${i.sku} — ${i.name} ${i.size}`, price: i.salePrice }))}
            initialRows={lines.map((l) => ({ itemId: l.itemId, qty: l.qty, price: l.price }))}
          />
          <button className="btn">Save Order Changes</button>
        </form>
      </details>

      <details className="noprint card" style={{ maxWidth: 860, margin: "16px auto" }}>
        <summary><b>Process Return (Full or Partial)</b></summary>
        <form action={processReturn} className="form" style={{ marginTop: 12 }}>
          <input type="hidden" name="id" value={id} />
          <label>Return Type
            <select name="returnType"><option value="Partial">Partial</option><option value="Full">Full</option></select>
          </label>
          <label>Item (for Partial)
            <select name="lineId">
              {lines.map((l) => <option key={l.id} value={l.id}>{l.sku} — {l.name} (qty {l.qty})</option>)}
            </select>
          </label>
          <label>Return Qty<input type="number" name="returnQty" step="any" defaultValue={1} /></label>
          <label>Return Cost<input type="number" name="returnCost" step="any" defaultValue={0} /></label>
          <label>Note<input name="note" /></label>
          <button className="btn danger">Process Return</button>
        </form>
        {returns.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <small>Return History:</small>
            <ul>{returns.map((r) => <li key={r.id}>{r.returnType} return (cost ৳ {fmt(r.returnCost)}) — {r.note || "No note"}</li>)}</ul>
          </div>
        )}
      </details>

      {prevOrders.length > 0 && (
        <div className="noprint card" style={{ maxWidth: 860, margin: "16px auto" }}>
          <h3 style={{ marginTop: 0 }}>Previous orders ({prevOrders.length})</h3>
          <table>
            <thead><tr><th>Date</th><th>Invoice</th><th>Customer</th><th>Order Value</th><th>Status</th></tr></thead>
            <tbody>
              {prevOrders.map((p) => (
                <tr key={p.id}>
                  <td>{p.date}</td>
                  <td><Link href={`/sales/${p.id}`}>{p.invoiceNo}</Link></td>
                  <td>{p.customerName} ({p.phone})</td>
                  <td>৳ {fmt(p.total)} <small>(Due: ৳ {fmt(Math.max(0, p.total - p.paid))})</small></td>
                  <td><span className="badge">{p.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
