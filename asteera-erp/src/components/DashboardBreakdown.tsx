import Link from "next/link";
import type { OrderCost } from "@/lib/order-costs";
import { fmt, isPaidReturn } from "@/lib/util";
import type { Profit } from "@/lib/profit";

export type PathaoOrder = { id: number; date: string; invoiceNo: string; queryNo: string; status: string; courierPaid: number; deliveryCharge: number };
export type StockLine = { id: number; sku: string; name: string; size: string; purchased: number; sold: number; remaining: number; price: number };

/**
 * Delivery charge actually received from the customer: the order's charge once delivered; for a return, only what the
 * courier collected (payout + its own cost); nothing while the parcel is still on the way.
 */
function received(o: PathaoOrder, cost: number): number {
  const collected = Number(o.courierPaid) !== 0 ? Math.max(0, Math.round((Number(o.courierPaid) + cost) * 100) / 100) : 0;
  if (o.status === "Returned" || o.status === "Paid Return") return collected;
  if (o.status === "Partial Delivery" && isPaidReturn(collected, Infinity)) return collected;
  if (["Delivered", "Partial Delivery", "Exchange", "Exchange Resolved"].includes(o.status)) return Number(o.deliveryCharge) || 0;
  return 0;
}

/** Adds up Pathao charges. "Other" is whatever the recorded courier cost holds beyond delivery fee + COD charge. */
function totals(orders: PathaoOrder[], costs: Map<number, OrderCost>) {
  const t = { parcels: 0, estimated: 0, gross: 0, discount: 0, fee: 0, cod: 0, other: 0, cost: 0, paid: 0, received: 0, margin: 0 };
  for (const o of orders) {
    const c = costs.get(o.id);
    t.paid += Number(o.courierPaid) || 0;
    const cost = c?.courier || c?.ret || 0;
    t.received += received(o, cost);
    t.margin += received(o, cost) - cost;
    if (!c || cost <= 0) continue;
    t.parcels++;
    if (c.feeEstimated) t.estimated++;
    const discount = c.deliveryFee > 0 ? c.discount : 0;
    t.gross += c.deliveryFee;
    t.discount += discount;
    t.fee += c.deliveryFee - discount;
    t.cod += c.codCharge;
    t.other += cost - (c.deliveryFee - discount) - c.codCharge;
    t.cost += cost;
  }
  return t;
}

const money = (n: number) => `${n < 0 ? "−" : ""}৳ ${fmt(Math.abs(n))}`;
const right = { textAlign: "right" as const, whiteSpace: "nowrap" as const };

export function PathaoBreakdown({ day, month, dayLabel, monthLabel, costs }: {
  day: PathaoOrder[]; month: PathaoOrder[]; dayLabel: string; monthLabel: string; costs: Map<number, OrderCost>;
}) {
  const d = totals(day, costs), m = totals(month, costs);
  const lines: [string, keyof typeof d, boolean?][] = [
    ["Parcels with a charge", "parcels"],
    ["Delivery fee before discount", "gross"],
    ["− Pathao discount", "discount"],
    ["= Delivery fee", "fee"],
    ["+ COD charge", "cod"],
    ["+ Other / additional charges", "other"],
    ["= Total Pathao cost", "cost", true],
    ["Payout received (Courier Paid)", "paid"],
    ["Delivery charge received from customers", "received"],
    ["Delivery charge − Pathao cost", "margin", true],
  ];
  return (
    <div className="card">
      <h3 style={{ marginTop: 0, color: "var(--teal)" }}>Pathao calculation</h3>
      <table>
        <thead><tr><th /><th style={right}>{dayLabel}</th><th style={right}>{monthLabel}</th></tr></thead>
        <tbody>
          {lines.map(([label, key, strong]) => (
            <tr key={key} style={strong ? { fontWeight: 700, background: "#f1f5f9" } : undefined}>
              <td>{label}</td>
              <td style={right}>{key === "parcels" ? d[key] : money(d[key])}</td>
              <td style={right}>{key === "parcels" ? m[key] : money(m[key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small style={{ color: "var(--muted)" }}>
        By order date, cancelled orders left out. {m.estimated > 0 ? `${m.estimated} parcel(s) this month still use an estimated fee until the payment CSV is uploaded.` : ""}
      </small>

      {day.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: "pointer", fontWeight: 700 }}>Order by order — {dayLabel} ({day.length})</summary>
          <table style={{ marginTop: 8 }}>
            <thead><tr><th>Order</th><th>Status</th><th style={right}>Delivery fee</th><th style={right}>Discount</th><th style={right}>COD charge</th><th style={right}>Total cost</th><th style={right}>Delivery charge received</th><th style={right}>Difference</th><th style={right}>Payout</th></tr></thead>
            <tbody>
              {day.map((o) => {
                const c = costs.get(o.id);
                return (
                  <tr key={o.id}>
                    <td><Link href={`/sales/${o.id}`}><b>{o.invoiceNo || `Q ${o.queryNo || o.id}`}</b></Link></td>
                    <td>{o.status || "—"}</td>
                    <td style={right}>{c?.feeEstimated ? "≈ " : ""}{money(c?.deliveryFee ?? 0)}</td>
                    <td style={right}>{money(c?.discount ?? 0)}</td>
                    <td style={right}>{money(c?.codCharge ?? 0)}</td>
                    <td style={right}><b>{money(c?.courier || c?.ret || 0)}</b></td>
                    <td style={right}>{money(received(o, c?.courier || c?.ret || 0))}</td>
                    <td style={{ ...right, color: received(o, c?.courier || c?.ret || 0) < (c?.courier || c?.ret || 0) ? "#b91c1c" : "#15803d" }}>{money(received(o, c?.courier || c?.ret || 0) - (c?.courier || c?.ret || 0))}</td>
                    <td style={right}>{money(Number(o.courierPaid) || 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}

/** Every line of the calculation opens to show what it is made of. */
export function ProfitBreakdown({ p }: { p: Profit }) {
  const table = (head: string[], body: (string | number | React.ReactNode)[][]) => body.length === 0
    ? <p style={{ color: "var(--muted)", fontSize: 12, margin: "4px 0" }}>Nothing in this period.</p>
    : (
      <div style={{ maxHeight: 320, overflow: "auto", margin: "4px 0 8px" }}>
        <table style={{ fontSize: 12 }}>
          <thead><tr>{head.map((h, i) => <th key={h} style={i ? right : undefined}>{h}</th>)}</tr></thead>
          <tbody>{body.map((cells, i) => <tr key={i}>{cells.map((c, j) => <td key={j} style={j ? right : undefined}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
  const link = (r: Profit["rows"][number]) => <Link href={`/sales/${r.id}`}>{r.ref}</Link>;
  const skuTable = () => table(["SKU", "Pieces", "P. Price", "Amount"],
    p.skuRows.map((s) => [s.sku, fmt(s.qty), s.known ? money(s.unit) : <span className="badge warn">no price</span>, money(s.qty * s.unit)]));
  const lines: [string, number, React.ReactNode][] = [
    ["Sold price", p.sales, table(["Order", "Status", "Sold"], p.rows.map((r) => [link(r), r.status, money(r.sales)]))],
    ["− Product cost (P. Price)", p.product, skuTable()],
    ["− Courier cost (actual)", p.courier, table(["Order", "Delivery fee", "Discount", "COD charge", "Total"],
      p.rows.filter((r) => r.courier > 0).map((r) => [link(r), money(r.deliveryFee), money(r.discount), money(r.cod), money(r.courier)]))],
    ["− Extra return cost", p.returnExtra, table(["Order", "Status", "Amount"], p.rows.filter((r) => r.returnExtra > 0).map((r) => [link(r), r.status, money(r.returnExtra)]))],
    ["− Expenses", p.expenses, table(["Date · category · purpose", "Amount"], p.expenseRows.map((e) => [`${e.date} · ${e.category}${e.purpose ? ` · ${e.purpose}` : ""}`, money(Number(e.amount))]))],
  ];
  return (
    <div>
      {lines.map(([label, value, detail]) => (
        <details key={label} style={{ borderBottom: "1px solid var(--line)" }}>
          <summary style={{ cursor: "pointer", padding: "6px 0" }}>
            <span style={{ display: "inline-flex", justifyContent: "space-between", width: "calc(100% - 20px)" }}><span>{label}</span><b>{money(value)}</b></span>
          </summary>
          {detail}
        </details>
      ))}
      <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, background: "#f1f5f9", padding: "8px 6px" }}>
        <span>= Net {p.net >= 0 ? "profit" : "loss"}</span><span style={{ color: p.net < 0 ? "#b91c1c" : "#15803d" }}>{money(p.net)}</span>
      </div>
      {p.missingSkus.length > 0 && (
        <p style={{ fontSize: 12, color: "#b91c1c" }}>
          No P. Price for {p.missingSkus.length} SKU(s): {p.missingSkus.slice(0, 8).join(", ")}{p.missingSkus.length > 8 ? "…" : ""}. Add it in <Link href="/inventory">Inventory</Link>, or the profit shows too high.
        </p>
      )}
    </div>
  );
}

export function StockBreakdown({ lines }: { lines: StockLine[] }) {
  const value = (l: StockLine) => l.remaining * l.price;
  const plus = lines.filter((l) => l.remaining > 0).reduce((s, l) => s + value(l), 0);
  const short = lines.filter((l) => l.remaining < 0).sort((a, b) => value(a) - value(b));
  return (
    <div className="card noprint">
      <h3 style={{ marginTop: 0, color: "var(--teal)" }}>Stock value calculation</h3>
      <table style={{ maxWidth: 420 }}>
        <tbody>
          <tr><td>Items with stock</td><td style={right}>{lines.filter((l) => l.remaining > 0).length}</td></tr>
          <tr><td>Pieces in stock</td><td style={right}>{fmt(lines.reduce((s, l) => s + Math.max(0, l.remaining), 0))}</td></tr>
          <tr style={{ fontWeight: 700, background: "#f1f5f9" }}><td>Stock value (pieces × purchase price)</td><td style={right}>{money(plus)}</td></tr>
        </tbody>
      </table>
      {short.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: "pointer", fontWeight: 700 }}>Not counted: items below zero ({short.length}) — enter their purchases</summary>
          <table style={{ marginTop: 8 }}>
            <thead><tr><th>SKU</th><th>Product</th><th style={right}>Purchased</th><th style={right}>Sold</th><th style={right}>Remaining</th><th style={right}>Price</th></tr></thead>
            <tbody>
              {short.map((l) => (
                <tr key={l.id}>
                  <td>{l.sku}</td><td>{l.name}{l.size ? ` (${l.size})` : ""}</td>
                  <td style={right}>{fmt(l.purchased)}</td><td style={right}>{fmt(l.sold)}</td><td style={right}>{fmt(l.remaining)}</td>
                  <td style={right}>{money(l.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}
