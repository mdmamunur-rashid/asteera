import Link from "next/link";
import { getFabricStock } from "@/lib/fabric-stock-data";
import { fmt } from "@/lib/util";

export const dynamic = "force-dynamic";

const n = (v: number) => fmt(Math.round(v * 100) / 100);
const num = { textAlign: "right" as const, whiteSpace: "nowrap" as const };
const cell = (v: number) => (Math.abs(v) < 0.005 ? <span style={{ color: "var(--muted)" }}>—</span> : n(v));

export default async function FabricCalculation({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; q?: string }> }) {
  const params = await searchParams;
  const isDate = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
  const from = isDate(params.from), to = isDate(params.to), q = (params.q ?? "").trim();
  const data = await getFabricStock(from, to);
  const period = from || to;
  const shown = data.fabrics.filter((f) => !q || f.name.toLowerCase().includes(q.toLowerCase()) || f.skus.some((s) => s.sku.toLowerCase().includes(q.toLowerCase())));
  const sum = (pick: (f: (typeof shown)[number]) => number) => shown.reduce((s, f) => s + pick(f), 0);
  const inWorks = data.works.reduce((s, w) => s + sum((f) => f.at[w] ?? 0), 0);

  const cards: [string, number, string, string][] = [
    ["Purchased", sum((f) => f.purchased), "c-indigo", ""],
    ["Wasted", sum((f) => f.wasted), "c-rose", ""],
    ["In store", sum((f) => f.store), "c-teal", ""],
    ["At work now", inWorks, "c-amber", "print, sewing, embroidery…"],
    ["Made into garments", sum((f) => f.made), "c-violet", ""],
    ["Sold (by bill date)", sum((f) => f.sold), "c-green", ""],
    ["Back from returns", sum((f) => f.returned), "c-rose", ""],
  ];

  return (
    <>
      <h2>Fabric calculation</h2>
      <div className="tabs">
        <Link href="/inventory" className="tab">All items</Link>
        <Link href="/inventory/fabric" className="tab active">🧵 Fabric calculation</Link>
      </div>

      <form className="toolbar" action="/inventory/fabric">
        <input name="q" defaultValue={q} key={`q${q}`} placeholder="Fabric or SKU..." />
        <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>Sold from <input type="date" name="from" defaultValue={from} key={`f${from}`} /></label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>To <input type="date" name="to" defaultValue={to} key={`t${to}`} /></label>
        <button className="btn secondary">Show</button>
        {(q || period) && <Link href="/inventory/fabric" className="btn danger">Reset</Link>}
      </form>

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
        {cards.map(([label, value, tone, hint]) => (
          <div key={label} className={`stat ${tone}`}><b>{n(value)}</b><span>{label}</span>{hint && <small style={{ display: "block", color: "var(--muted)", fontSize: 11 }}>{hint}</small>}</div>
        ))}
      </div>

      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Fabric</th><th style={num}>Purchased</th><th style={num}>Wasted</th><th style={num}>In store</th>
              {data.works.map((w) => <th key={w} style={num}>In {w.toLowerCase()}</th>)}
              <th style={num}>Between works</th><th style={num}>Made</th><th style={num}>Sold</th><th style={num}>Returned</th><th style={num}>Ready garments</th>
              {period && <th style={num}>Sold in period</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((f) => (
              <tr key={f.fabricId}>
                <td><b>{f.name}</b> <small style={{ color: "var(--muted)" }}>{f.unit}</small></td>
                <td style={num}>{cell(f.purchased)}</td>
                <td style={num}>{cell(f.wasted)}</td>
                <td style={num}><span className={`badge ${f.store < 0 ? "bad" : "ok"}`}>{n(f.store)}</span></td>
                {data.works.map((w) => <td key={w} style={num}>{cell(f.at[w] ?? 0)}</td>)}
                <td style={num}>{cell(f.between)}</td>
                <td style={num}>{cell(f.made)}</td>
                <td style={num}>{cell(f.sold)}</td>
                <td style={num}>{cell(f.returned)}</td>
                <td style={num}><span className={`badge ${f.ready < 0 ? "bad" : "info"}`}>{n(f.ready)}</span></td>
                {period && <td style={num}>{cell(f.soldInPeriod)}</td>}
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={10 + data.works.length} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No fabrics found. Add them in Fabric Stock.</td></tr>}
          </tbody>
        </table>
        <p style={{ fontSize: 12, color: "var(--muted)", marginBottom: 0 }}>
          Purchased = Wasted + In store + at each work + Between works + Made. Each piece is counted once, where it is now.
          Ready garments = Made − Sold + Returned. A red figure means entries are missing: more was used than bought, or more sold than made.
        </p>
      </div>

      {shown.filter((f) => f.skus.length > 0).map((f) => (
        <details key={f.fabricId} className="card">
          <summary style={{ cursor: "pointer", fontWeight: 700 }}>{f.name} — by product, in pieces ({f.skus.length})</summary>
          <table style={{ marginTop: 10 }}>
            <thead>
              <tr>
                <th>SKU</th><th style={num}>{f.unit} / piece</th><th style={num}>Started</th>
                {data.works.map((w) => <th key={w} style={num}>In {w.toLowerCase()}</th>)}
                <th style={num}>Between</th><th style={num}>Made</th><th style={num}>Sold</th><th style={num}>Returned</th><th style={num}>Ready</th>
                {period && <th style={num}>Sold in period</th>}
              </tr>
            </thead>
            <tbody>
              {f.skus.map((s) => (
                <tr key={s.sku}>
                  <td><b>{s.sku}</b></td><td style={num}>{n(s.gpp)}</td><td style={num}>{cell(s.issued)}</td>
                  {data.works.map((w) => <td key={w} style={num}>{cell(s.at[w] ?? 0)}</td>)}
                  <td style={num}>{cell(s.between)}</td><td style={num}>{cell(s.made)}</td><td style={num}>{cell(s.sold)}</td><td style={num}>{cell(s.returned)}</td>
                  <td style={num}><b>{n(s.made - s.sold + s.returned)}</b></td>
                  {period && <td style={num}>{cell(s.soldInPeriod)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}

      {data.missing.length > 0 && (
        <details className="card">
          <summary style={{ cursor: "pointer", fontWeight: 700, color: "#b91c1c" }}>Not counted: {data.missing.length} SKU(s) without a fabric or goj per piece</summary>
          <p style={{ fontSize: 13 }}>Set them up in <Link href="/production/fabric-need">SKU Fabric Need</Link>.</p>
          <p style={{ fontSize: 12.5 }}>{data.missing.map(([sku, qty]) => `${sku} (${n(qty)} pcs)`).join(" · ")}</p>
        </details>
      )}
    </>
  );
}
