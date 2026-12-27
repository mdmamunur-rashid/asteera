import Link from "next/link";
import { fmt } from "@/lib/util";
import { roas, usd } from "@/lib/ad-money";

/** `rate` is the taka rate of a dollar for that entry (0 = not known). */
type Row = { brand: string; date: string; spend: number; ordersCount: number; revenue: number; rate: number };

const taka = (v: number) => `৳ ${fmt(Math.round(v))}`;
const num = { textAlign: "right" as const, whiteSpace: "nowrap" as const };

const add = (list: Row[]) => list.reduce((t, c) => ({
  spend: t.spend + Number(c.spend), orders: t.orders + Number(c.ordersCount), revenue: t.revenue + Number(c.revenue),
  spendTaka: t.spendTaka + Number(c.spend) * c.rate, unrated: t.unrated || (Number(c.spend) > 0 && !c.rate),
}), { spend: 0, orders: 0, revenue: 0, spendTaka: 0, unrated: false });

/**
 * One line per page and a total. `period` adds the spend of a shorter span next to the main figures;
 * `pageHref` makes the page name a link.
 */
export default function CampaignByPage({ rows, period, pageHref }: {
  rows: Row[]; period?: { label: string; rows: Row[] }; pageHref?: (page: string) => string;
}) {
  const name = (c: Row) => c.brand.trim() || "—";
  const pages = new Map<string, { label: string; rows: Row[]; period: Row[] }>();
  const of = (c: Row) => {
    const k = name(c).toLowerCase();
    let p = pages.get(k);
    if (!p) pages.set(k, (p = { label: name(c), rows: [], period: [] }));
    return p;
  };
  for (const c of rows) of(c).rows.push(c);
  for (const c of period?.rows ?? []) of(c).period.push(c);
  const list = [...pages.values()].map((p) => ({ ...p, sum: add(p.rows) })).sort((a, b) => b.sum.spend - a.sum.spend);
  const line = (label: React.ReactNode, t: ReturnType<typeof add>, periodRows: Row[], key: string, total = false) => (
    <tr key={key} className={total ? "camp-total" : undefined}>
      <td><b>{label}</b></td>
      {period && <td style={num}>{usd(add(periodRows).spend)}</td>}
      <td style={num}>{usd(t.spend)}</td><td style={num}>{t.orders}</td><td style={num}>{taka(t.revenue)}</td>
      <td style={num}><b>{t.unrated ? "—" : roas(t.revenue, t.spendTaka)}</b></td><td style={num}>{t.orders > 0 ? usd(t.spend / t.orders) : "—"}</td>
    </tr>
  );
  return (
    <table className="camp-table">
      <thead>
        <tr><th>Page</th>{period && <th style={num}>Spend · {period.label}</th>}<th style={num}>Ad spend</th><th style={num}>Orders</th><th style={num}>Revenue</th><th style={num}>ROAS</th><th style={num}>Per order</th></tr>
      </thead>
      <tbody>
        {list.map((p) => line(pageHref && p.label !== "—" ? <Link href={pageHref(p.rows[0]?.brand ?? p.label)}>{p.label}</Link> : p.label, p.sum, p.period, p.label))}
        {line("Total", add(rows), period?.rows ?? [], "total", true)}
      </tbody>
    </table>
  );
}
