import Link from "next/link";
import type { OrderCost } from "@/lib/order-costs";
import { fmt } from "@/lib/util";

export type PathaoOrder = { id: number; date: string; invoiceNo: string; queryNo: string; status: string; courierPaid: number };
export type StockLine = { id: number; sku: string; name: string; size: string; purchased: number; sold: number; remaining: number; price: number };

/** Adds up Pathao charges. "Other" is whatever the recorded courier cost holds beyond delivery fee + COD charge. */
function totals(orders: PathaoOrder[], costs: Map<number, OrderCost>) {
  const t = { parcels: 0, estimated: 0, gross: 0, discount: 0, fee: 0, cod: 0, other: 0, cost: 0, paid: 0 };
  for (const o of orders) {
    const c = costs.get(o.id);
    t.paid += Number(o.courierPaid) || 0;
    const cost = c?.courier || c?.ret || 0;
    if (!c || cost <= 0) continue;
    t.parcels++;
    if (c.feeEstimated) t.estimated++;
    const discount = c.deliveryFee > 0 ? c.discount : 0;
    t.gross += c.deliveryFee + discount;
    t.discount += discount;
    t.fee += c.deliveryFee;
    t.cod += c.codCharge;
    t.other += cost - c.deliveryFee - c.codCharge;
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
            <thead><tr><th>Order</th><th>Status</th><th style={right}>Delivery fee</th><th style={right}>Discount</th><th style={right}>COD charge</th><th style={right}>Total cost</th><th style={right}>Payout</th></tr></thead>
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

export function ProfitBreakdown({ sales, cogs, courier, returns, expenses }: { sales: number; cogs: number; courier: number; returns: number; expenses: number }) {
  const net = sales - cogs - courier - returns - expenses;
  const rows: [string, number][] = [
    ["Sales", sales], ["− Product cost", cogs], ["− Courier cost", courier], ["− Extra return cost", returns], ["− Expenses", expenses],
  ];
  return (
    <table style={{ maxWidth: 420, marginBottom: 14 }}>
      <tbody>
        {rows.map(([label, value]) => <tr key={label}><td>{label}</td><td style={right}>{money(value)}</td></tr>)}
        <tr style={{ fontWeight: 700, background: "#f1f5f9" }}><td>= Net {net >= 0 ? "profit" : "loss"}</td><td style={{ ...right, color: net < 0 ? "#b91c1c" : "#15803d" }}>{money(net)}</td></tr>
      </tbody>
    </table>
  );
}

export function StockBreakdown({ lines }: { lines: StockLine[] }) {
  const value = (l: StockLine) => l.remaining * l.price;
  const plus = lines.filter((l) => l.remaining > 0).reduce((s, l) => s + value(l), 0);
  const short = lines.filter((l) => l.remaining < 0).sort((a, b) => value(a) - value(b));
  const minus = short.reduce((s, l) => s + value(l), 0);
  return (
    <div className="card noprint">
      <h3 style={{ marginTop: 0, color: "var(--teal)" }}>Stock value calculation</h3>
      <table style={{ maxWidth: 420 }}>
        <tbody>
          <tr><td>Items in stock (remaining × purchase price)</td><td style={right}>{money(plus)}</td></tr>
          <tr><td>− Items sold beyond recorded purchases ({short.length})</td><td style={right}>{money(minus)}</td></tr>
          <tr style={{ fontWeight: 700, background: "#f1f5f9" }}><td>= Stock value</td><td style={right}>{money(plus + minus)}</td></tr>
        </tbody>
      </table>
      {short.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: "pointer", fontWeight: 700 }}>Items below zero ({short.length}) — enter their purchases</summary>
          <table style={{ marginTop: 8 }}>
            <thead><tr><th>SKU</th><th>Product</th><th style={right}>Purchased</th><th style={right}>Sold</th><th style={right}>Remaining</th><th style={right}>Price</th><th style={right}>Value</th></tr></thead>
            <tbody>
              {short.map((l) => (
                <tr key={l.id}>
                  <td>{l.sku}</td><td>{l.name}{l.size ? ` (${l.size})` : ""}</td>
                  <td style={right}>{fmt(l.purchased)}</td><td style={right}>{fmt(l.sold)}</td><td style={right}>{fmt(l.remaining)}</td>
                  <td style={right}>{money(l.price)}</td><td style={right}>{money(value(l))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}
