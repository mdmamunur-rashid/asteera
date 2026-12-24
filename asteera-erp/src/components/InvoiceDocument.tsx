import { amountToWords, fmt, sizeWithLetter } from "@/lib/util";

export type InvoiceLineItem = {
  key: string;
  name: string;
  sku: string;
  size: string;
  imageUrl: string;
  qty: number;
  price: number;
};

export type InvoiceBrand = {
  name: string;
  logoUrl: string;
  phone: string;
  address: string | null;
};

// Lightweight deterministic SVG barcode generator (clean visual Code-39/128-style bars for invoice numbers)
function InvoiceBarcode({ value }: { value: string }) {
  const text = (value || "0000").trim();
  const bars: { x: number; w: number }[] = [];
  let x = 2;
  // Start guard
  bars.push({ x, w: 2 }, { x: x + 4, w: 1 }, { x: x + 7, w: 2 });
  x += 11;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    for (let b = 0; b < 5; b++) {
      const wide = ((code >> b) & 1) === 1;
      const w = wide ? 2.4 : 1.1;
      if (b % 2 === 0) bars.push({ x, w });
      x += w + (wide ? 1.2 : 1.4);
    }
  }
  // End guard
  bars.push({ x, w: 2 }, { x: x + 4, w: 1 }, { x: x + 7, w: 2 });
  const totalW = Math.max(120, x + 12);

  return (
    <svg
      width={Math.min(180, totalW)}
      height={38}
      viewBox={`0 0 ${totalW} 38`}
      style={{ display: "block", marginBottom: 8 }}
      aria-label={`Barcode ${text}`}
    >
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={0} width={b.w} height={38} fill="#111827" />
      ))}
    </svg>
  );
}

export default function InvoiceDocument({
  brand,
  invoiceNo,
  date,
  customerName,
  phone,
  address,
  courier,
  trackingNo,
  paymentMode,
  status,
  printedAt,
  rows,
  deliveryCharge,
  discount,
  returnCost,
  total,
  paid,
  note,
  sigUrl,
  pageBreak = false,
  topRightControl,
}: {
  brand: InvoiceBrand;
  invoiceNo: string;
  date: string;
  customerName: string;
  phone: string;
  address: string;
  courier?: string;
  trackingNo?: string;
  paymentMode: string;
  status?: string;
  printedAt?: Date | null;
  rows: InvoiceLineItem[];
  deliveryCharge: number;
  discount: number;
  returnCost: number;
  total: number;
  paid: number;
  note?: string;
  sigUrl?: string;
  pageBreak?: boolean;
  topRightControl?: React.ReactNode;
}) {
  const subtotal = rows.reduce((s, l) => s + l.qty * l.price, 0);
  const effectiveDiscount = discount > 0 ? discount : Math.max(0, subtotal + deliveryCharge - total);
  const codAmount = Math.max(0, total - paid);
  const isPaid = codAmount <= 0 || paymentMode.toLowerCase() === "paid";

  return (
    <div
      className="invoice"
      style={{
        marginBottom: pageBreak ? 24 : 0,
        pageBreakAfter: pageBreak ? "always" : undefined,
        background: "#fff",
        color: "#1e293b",
      }}
    >
      {/* Top Header: Brand Logo (Left) + Corporate Address/Phone (Right) */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 18, marginBottom: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {brand.logoUrl ? (
            <img
              src={brand.logoUrl}
              alt={brand.name}
              style={{ maxWidth: 210, maxHeight: 68, width: "auto", height: "auto", objectFit: "contain", display: "block" }}
            />
          ) : (
            <h2 style={{ margin: 0, fontSize: 24, color: "#0f3d56", letterSpacing: "0.06em" }}>{brand.name}</h2>
          )}
        </div>
        <div style={{ textAlign: "right", fontSize: 12.5, lineHeight: 1.5, color: "#334155", maxWidth: 370 }}>
          {brand.address && <div style={{ whiteSpace: "pre-line" }}>{brand.address}</div>}
          {brand.phone && <div>Phone: <b>{brand.phone}</b></div>}
          {topRightControl && <div className="noprint" style={{ marginTop: 6 }}>{topRightControl}</div>}
        </div>
      </div>

      {/* Centered INVOICE Title + Teal Divider */}
      <div style={{ textAlign: "center", borderBottom: "2.5px solid #0f766e", paddingBottom: 6, marginBottom: 16 }}>
        <span style={{ fontSize: 19, fontWeight: 800, color: "#0f766e", letterSpacing: "0.24em" }}>INVOICE</span>
      </div>

      {/* 2-Column Metadata Row with Center Teal Divider */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 2px 1fr", gap: 18, alignItems: "stretch", marginBottom: 18, fontSize: 13 }}>
        <div>
          <InvoiceBarcode value={invoiceNo} />
          <div><b>Invoice NO:</b> {invoiceNo || "—"}</div>
          <div><b>Date:</b> {date}</div>
          {courier && (
            <div><b>Courier:</b> {courier}{trackingNo ? ` (${trackingNo})` : ""}</div>
          )}
          {status && (
            <div className="noprint" style={{ marginTop: 4 }}>
              <span className="badge info">{status}</span>{" "}
              {printedAt && <span className="badge ok">Printed</span>}
            </div>
          )}
        </div>

        <div style={{ background: "#0f766e", width: 2, borderRadius: 2 }} />

        <div style={{ textAlign: "right", lineHeight: 1.55 }}>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: "#0f766e", letterSpacing: "0.05em", marginBottom: 4 }}>
            INVOICE TO
          </div>
          <div><b>Name:</b> {customerName}</div>
          {phone && <div><b>Phone:</b> {phone}</div>}
          {address && <div><b>Address:</b> {address}</div>}
        </div>
      </div>

      {/* Clean Product Table: SL, Item, SKU, Size, Qty, Single Price, Price */}
      <table
        className="invoice-table"
        style={{
          width: "100%",
          borderCollapse: "collapse",
          fontSize: 12.5,
          borderTop: "1.5px solid #1e293b",
          borderBottom: "1.5px solid #cbd5e1",
        }}
      >
        <thead>
          <tr style={{ borderBottom: "1.5px solid #1e293b", background: "transparent" }}>
            <th style={{ textAlign: "left", padding: "8px 6px", width: "5%" }}>SL</th>
            <th style={{ textAlign: "left", padding: "8px 6px" }}>Item</th>
            <th style={{ textAlign: "left", padding: "8px 6px", width: "12%" }}>SKU</th>
            <th style={{ textAlign: "left", padding: "8px 6px", width: "9%" }}>Size</th>
            <th style={{ textAlign: "center", padding: "8px 6px", width: "8%" }}>Qty</th>
            <th style={{ textAlign: "right", padding: "8px 6px", width: "15%" }}>Single Price</th>
            <th style={{ textAlign: "right", padding: "8px 6px", width: "14%" }}>Price</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((l, idx) => (
            <tr key={l.key} style={{ borderBottom: "1px solid #e2e8f0" }}>
              <td style={{ padding: "8px 6px" }}>{idx + 1}</td>
              <td style={{ padding: "8px 6px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {l.imageUrl && (
                    <img
                      src={l.imageUrl}
                      alt={l.name}
                      style={{ width: 40, height: 40, objectFit: "cover", borderRadius: 5, border: "1px solid #e2e8f0", flexShrink: 0 }}
                    />
                  )}
                  <b>{l.name}</b>
                </div>
              </td>
              <td style={{ padding: "8px 6px", fontWeight: 600 }}>{l.sku}</td>
              <td style={{ padding: "8px 6px" }}>{sizeWithLetter(l.size)}</td>
              <td style={{ padding: "8px 6px", textAlign: "center" }}>{fmt(l.qty)}</td>
              <td style={{ padding: "8px 6px", textAlign: "right" }}>৳ {fmt(l.price)}</td>
              <td style={{ padding: "8px 6px", textAlign: "right", fontWeight: 600 }}>৳ {fmt(l.qty * l.price)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Bottom 2-Column Summary: In Words + Stamp (Left) & Totals (Right) */}
      <div style={{ display: "grid", gridTemplateColumns: "1.15fr 1fr", gap: 24, marginTop: 18, alignItems: "start" }}>
        <div>
          <div style={{ color: "#0f766e", fontStyle: "italic", fontWeight: 700, fontSize: 13.5, borderBottom: "1px solid #e2e8f0", paddingBottom: 6, marginBottom: 10 }}>
            Payable: ৳ {fmt(codAmount > 0 ? codAmount : total)}/- ({amountToWords(codAmount > 0 ? codAmount : total)})
          </div>

          <div style={{ display: "inline-block", marginTop: 8, marginBottom: 10 }}>
            <span
              style={{
                display: "inline-block",
                padding: "6px 20px",
                border: `3px solid ${isPaid ? "rgba(220, 38, 38, 0.35)" : "rgba(15, 118, 110, 0.45)"}`,
                color: isPaid ? "rgba(220, 38, 38, 0.45)" : "rgba(15, 118, 110, 0.65)",
                borderRadius: 8,
                fontWeight: 800,
                fontSize: 18,
                letterSpacing: "0.14em",
                transform: "rotate(-11deg)",
              }}
            >
              {isPaid ? "PAID" : "COD"}
            </span>
          </div>

          {note && (
            <div style={{ marginTop: 10, fontSize: 12.5, color: "#334155" }}>
              <b>Note:</b> {note}
            </div>
          )}
        </div>

        <div style={{ fontSize: 13 }}>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0" }}>
            <span>Subtotal:</span>
            <b>৳ {fmt(subtotal)}</b>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0" }}>
            <span>Discount:</span>
            <b>-৳ {fmt(effectiveDiscount)}</b>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0" }}>
            <span>Delivery Charge:</span>
            <b>৳ {fmt(deliveryCharge)}</b>
          </div>
          {returnCost > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0" }}>
              <span>Return Cost:</span>
              <b>৳ {fmt(returnCost)}</b>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "8px 0 6px", margin: "4px 0", borderTop: "1px solid #e2e8f0", color: "#0f766e", fontSize: 18, fontWeight: 800 }}>
            <span>Total Amount:</span>
            <span>৳ {fmt(total)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0" }}>
            <span>Paid Amount:</span>
            <b>৳ {fmt(paid)}</b>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", fontSize: 14, fontWeight: 800, color: codAmount > 0 ? "#991b1b" : "#15803d" }}>
            <span>COD Amount:</span>
            <span>৳ {fmt(codAmount)}</span>
          </div>
        </div>
      </div>

      {/* Optional Authorized Signature + Generated Invoice Footer */}
      {sigUrl && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}>
          <div style={{ textAlign: "center" }}>
            <img src={sigUrl} alt="Authorized Signature" style={{ maxHeight: 48, maxWidth: 180, objectFit: "contain" }} />
            <div style={{ borderTop: "1px solid #94a3b8", fontSize: 10.5, paddingTop: 3, color: "#64748b" }}>AUTHORIZED SIGNATURE</div>
          </div>
        </div>
      )}

      <div style={{ borderTop: "1px dashed #cbd5e1", marginTop: 22, paddingTop: 10, textAlign: "center", fontSize: 12, fontWeight: 700, color: "#64748b" }}>
        ** This is a Generated Invoice, No need to have Signature **
      </div>
    </div>
  );
}
