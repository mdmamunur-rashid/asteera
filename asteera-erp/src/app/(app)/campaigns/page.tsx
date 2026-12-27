import Link from "next/link";
import { and, desc, eq, gte, ilike, lte, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { fmt, today } from "@/lib/util";
import CampaignByPage from "@/components/CampaignByPage";
import { createCampaign, deleteCampaign, saveUsdRate, updateCampaign } from "./actions";
import { getSettingsMap } from "@/lib/settings";
import { getCampaignRates } from "@/lib/campaign-rates";
import { USD_RATE_KEY, roas, usd } from "@/lib/ad-money";

export const dynamic = "force-dynamic";

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string; edit?: string; from?: string; to?: string; brand?: string; q?: string }> }) {
  const params = await searchParams;
  const { error, ok, edit } = params;
  const editId = Number(edit) || 0;
  const isDate = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
  const from = isDate(params.from), to = isDate(params.to), brand = params.brand ?? "", q = (params.q ?? "").trim();
  const filtered = Boolean(from || to || brand || q);
  // Kept in the address while editing, so saving returns to the same filtered list.
  const query = new URLSearchParams(Object.entries({ from, to, brand, q }).filter(([, v]) => v)).toString();
  const listHref = query ? `/campaigns?${query}` : "/campaigns";
  const where: SQL[] = [];
  if (from) where.push(gte(schema.campaigns.date, from));
  if (to) where.push(lte(schema.campaigns.date, to));
  if (brand) where.push(eq(schema.campaigns.brand, brand));
  if (q) where.push(ilike(schema.campaigns.name, `%${q}%`));
  const [found, brandRows, settings, rates] = await Promise.all([
    db.select().from(schema.campaigns).where(where.length ? and(...where) : undefined).orderBy(desc(schema.campaigns.date), desc(schema.campaigns.id)).limit(500),
    db.selectDistinct({ brand: schema.campaigns.brand }).from(schema.campaigns),
    getSettingsMap(),
    getCampaignRates(),
  ]);
  const rate = Number(settings[USD_RATE_KEY]) || 0;
  // Entries made before rates were kept per entry follow the default.
  const rows = found.map((c) => ({ ...c, rate: rates.get(c.id) ?? rate }));
  const brands = brandRows.map((b) => b.brand).filter(Boolean).sort();

  return (
    <>
      <h2>Facebook Campaign Tracker</h2>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <details className="card camp-add" open>
        <summary><b>+ Add Campaign Entry</b></summary>
        <form action={createCampaign} className="form" style={{ marginTop: 12 }}>
          <label>Date<input type="date" name="date" defaultValue={today()} /></label>
          <label>Campaign Name<input name="name" required /></label>
          <label>Brand / Page<input name="brand" placeholder="Asteera / Hayabin" /></label>
          <label>Ad Spend ($)<input type="number" step="any" name="spend" defaultValue={0} /></label>
          <label>$1 = ৳<input type="number" step="any" min="0" name="rate" defaultValue={rate || ""} key={rate} required /></label>
          <label>Orders<input type="number" name="ordersCount" defaultValue={0} /></label>
          <label>Revenue (৳)<input type="number" step="any" name="revenue" defaultValue={0} /></label>
          <label>Notes<input name="notes" /></label>
          <button className="btn">Save</button>
        </form>
      </details>

      <form className="toolbar" action="/campaigns">
        <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>From <input type="date" name="from" defaultValue={from} key={`f${from}`} /></label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>To <input type="date" name="to" defaultValue={to} key={`t${to}`} /></label>
        <select name="brand" defaultValue={brand} key={`b${brand}`} aria-label="Brand / page">
          <option value="">All pages</option>
          {brands.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
        <input name="q" placeholder="Search campaign name..." defaultValue={q} key={`q${q}`} />
        <button className="btn secondary">Filter</button>
        {filtered && <Link href="/campaigns" className="btn danger">Reset</Link>}
      </form>

      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <h3 style={{ margin: 0 }}>By page{filtered ? " (filtered)" : ""}</h3>
          <form action={saveUsdRate} style={{ display: "inline-flex", alignItems: "center", gap: 6, margin: 0, fontSize: 13 }}>
            Default $1 = ৳ <input type="number" step="any" min="0" name="rate" defaultValue={rate || ""} key={rate} required aria-label="Taka per dollar" style={{ width: 90, margin: 0 }} />
            <button className="btn secondary">Save default</button>
          </form>
        </div>
        {rows.some((c) => c.spend > 0 && !c.rate) && <p style={{ color: "#b91c1c", fontSize: 12.5 }}>Some entries have no dollar rate, so their ROAS is not shown. Set the default rate, or edit them.</p>}
        <CampaignByPage rows={rows} pageHref={(page) => `/campaigns?${new URLSearchParams({ ...(from && { from }), ...(to && { to }), ...(q && { q }), brand: page })}`} />
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Date</th><th>Campaign</th><th>Brand</th><th>Spend ($)</th><th>৳ per $</th><th>Orders</th><th>Revenue</th><th>ROAS</th><th /></tr></thead>
          <tbody>
            {rows.map((c) => c.id === editId ? (
              <tr key={c.id} style={{ background: "#fffbeb", verticalAlign: "top" }}>
                <td><input form="campaign-edit" type="date" name="date" defaultValue={c.date} aria-label="Date" /></td>
                <td>
                  <input form="campaign-edit" name="name" defaultValue={c.name} required aria-label="Campaign name" placeholder="Campaign name" />
                  <input form="campaign-edit" name="notes" defaultValue={c.notes} aria-label="Notes" placeholder="Notes" />
                </td>
                <td><input form="campaign-edit" name="brand" defaultValue={c.brand} aria-label="Brand" style={{ width: 110 }} /></td>
                <td><input form="campaign-edit" type="number" step="any" name="spend" defaultValue={c.spend} aria-label="Ad spend" style={{ width: 100 }} /></td>
                <td><input form="campaign-edit" type="number" step="any" min="0" name="rate" defaultValue={c.rate || ""} aria-label="Taka per dollar" style={{ width: 80 }} /></td>
                <td><input form="campaign-edit" type="number" name="ordersCount" defaultValue={c.ordersCount} aria-label="Orders" style={{ width: 70 }} /></td>
                <td><input form="campaign-edit" type="number" step="any" name="revenue" defaultValue={c.revenue} aria-label="Revenue" style={{ width: 100 }} /></td>
                <td>—</td>
                <td>
                  <form id="campaign-edit" action={updateCampaign} style={{ display: "inline-flex", gap: 6, alignItems: "center", margin: 0 }}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="returnTo" value={listHref} />
                    <button className="btn">Save</button>
                    <Link href={listHref} scroll={false}>Cancel</Link>
                  </form>
                </td>
              </tr>
            ) : (
              <tr key={c.id}>
                <td>{c.date}</td><td><b>{c.name}</b><br /><small>{c.notes}</small></td><td>{c.brand || "—"}</td>
                <td>{usd(c.spend)}</td><td>{c.rate || "—"}</td><td>{c.ordersCount}</td><td>৳ {fmt(c.revenue)}</td>
                <td><b>{roas(c.revenue, c.spend * c.rate)}</b></td>
                <td>
                  <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                    <Link href={`/campaigns?${query ? `${query}&` : ""}edit=${c.id}`} scroll={false}>✏️ Edit</Link>
                    <form action={deleteCampaign} style={{ margin: 0 }}><input type="hidden" name="id" value={c.id} /><button className="link">Delete</button></form>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p>{filtered ? "No campaigns match this filter." : "No campaigns logged yet."}</p>}
      </div>
    </>
  );
}
