import Link from "next/link";
import { fmt } from "@/lib/util";

const taka = (n: number) => `${n < 0 ? "−" : ""}৳ ${fmt(Math.abs(n))}`;

/** `accent` colours the card by what it is about; a `tone` fills it green or red (profit or loss). */
export function Kpi({ label, value, hint, tone, accent, icon }: { label: string; value: string; hint?: string; tone?: "bad" | "good"; accent?: string; icon?: string }) {
  return (
    <div className={`dash-kpi ${tone ? `hero ${tone}` : ""}`} style={accent ? ({ "--a": accent } as React.CSSProperties) : undefined}>
      {icon && <i aria-hidden="true">{icon}</i>}
      <span className="dash-kpi-label">{label}</span>
      <b>{value}</b>
      {hint && <small>{hint}</small>}
    </div>
  );
}

/** Things waiting for someone. Items with nothing waiting are left out. */
export function Attention({ items }: { items: { label: string; count: number; href: string }[] }) {
  const open = items.filter((i) => i.count > 0);
  return (
    <div className="dash-attention noprint">
      <span className="dash-kpi-label">Needs attention</span>
      {open.length === 0 ? <span style={{ color: "var(--muted)" }}>Nothing is waiting.</span> : open.map((i) => (
        <Link key={i.label} href={i.href} className="dash-chip"><b>{i.count}</b> {i.label}</Link>
      ))}
    </div>
  );
}

/** One series, so no legend; each bar is named by its tooltip and the peak and last day are labelled. */
export function SalesTrend({ days }: { days: { date: string; total: number; orders: number }[] }) {
  const max = Math.max(1, ...days.map((d) => d.total));
  const peak = days.findIndex((d) => d.total === max);
  return (
    <>
      <div className="dash-trend">
        {days.map((d, i) => (
          <Link key={d.date} href={`/?date=${d.date}`} className="dash-col" title={`${d.date}: ${taka(d.total)} · ${d.orders} order(s)`}>
            <span className="dash-col-value">{(i === peak || i === days.length - 1) && d.total > 0 ? fmt(Math.round(d.total)) : ""}</span>
            <span className="dash-col-bar" style={{ height: `${(Math.max(0, d.total) / max) * 100}%` }} />
            <span className="dash-col-date">{d.date.slice(8)}</span>
          </Link>
        ))}
      </div>
      <details className="dash-more">
        <summary>Show as table</summary>
        <table>
          <thead><tr><th>Date</th><th>Orders</th><th>Order value</th></tr></thead>
          <tbody>{days.map((d) => <tr key={d.date}><td>{d.date}</td><td>{d.orders}</td><td>{taka(d.total)}</td></tr>)}</tbody>
        </table>
      </details>
    </>
  );
}

export function BarList({ rows, empty }: { rows: { label: string; value: number; text: string; href?: string; color?: string }[]; empty: string }) {
  if (rows.length === 0) return <p style={{ color: "var(--muted)" }}>{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="dash-bars">
      {rows.map((r) => (
        <div key={r.label} className="dash-bar-row" title={`${r.label}: ${r.text}`}>
          {r.href ? <Link href={r.href}>{r.label}</Link> : <span>{r.label}</span>}
          <span className="dash-track"><span style={{ width: `${(Math.max(0, r.value) / max) * 100}%`, ...(r.color && { background: r.color }) }} /></span>
          <b>{r.text}</b>
        </div>
      ))}
    </div>
  );
}
