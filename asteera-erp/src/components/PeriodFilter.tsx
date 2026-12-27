import Link from "next/link";

/** One day or a date range, with the usual shortcuts. Dates are Bangladesh dates. */
export default function PeriodFilter({ base, from, to, extra = {}, children }: { base: string; from: string; to: string; extra?: Record<string, string>; children?: React.ReactNode }) {
  const day = (back: number) => new Date(Date.now() + 6 * 3600_000 - back * 86_400_000).toISOString().slice(0, 10);
  const shortcuts: [string, string, string][] = [
    ["Today", day(0), day(0)],
    ["Yesterday", day(1), day(1)],
    ["Last 7 days", day(6), day(0)],
    ["This month", `${day(0).slice(0, 7)}-01`, day(0)],
  ];
  const keep = Object.entries(extra).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join("");
  return (
    <form className="toolbar noprint" action={base} style={{ marginBottom: 0 }}>
      {Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {shortcuts.map(([label, f, t]) => (
        <Link key={label} href={`${base}?from=${f}&to=${t}${keep}`} className={`btn ${from === f && to === t ? "" : "secondary"}`}>{label}</Link>
      ))}
      <input type="date" name="from" defaultValue={from} key={`f${from}`} aria-label="From date" />
      <input type="date" name="to" defaultValue={to} key={`t${to}`} aria-label="To date" />
      <button className="btn secondary">Show</button>
      {children}
    </form>
  );
}
