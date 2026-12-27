import Link from "next/link";
import { desc } from "drizzle-orm";
import { db, schema } from "@/db";
import { fmt, today } from "@/lib/util";
import { createCampaign, deleteCampaign, updateCampaign } from "./actions";

export const dynamic = "force-dynamic";

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string; edit?: string }> }) {
  const { error, ok, edit } = await searchParams;
  const editId = Number(edit) || 0;
  const rows = await db.select().from(schema.campaigns).orderBy(desc(schema.campaigns.date), desc(schema.campaigns.id)).limit(200);
  const totalSpend = rows.reduce((s, r) => s + r.spend, 0);
  const totalRev = rows.reduce((s, r) => s + r.revenue, 0);

  return (
    <>
      <h2>Facebook Campaign Tracker</h2>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        <div className="stat c-rose"><b>৳ {fmt(totalSpend)}</b><span>Total Ad Spend</span></div>
        <div className="stat c-green"><b>৳ {fmt(totalRev)}</b><span>Total Revenue</span></div>
        <div className="stat c-amber"><b>{totalSpend > 0 ? (totalRev / totalSpend).toFixed(2) : "0.00"}x</b><span>Overall ROAS</span></div>
      </div>

      <details className="card">
        <summary><b>+ Add Campaign Entry</b></summary>
        <form action={createCampaign} className="form" style={{ marginTop: 12 }}>
          <label>Date<input type="date" name="date" defaultValue={today()} /></label>
          <label>Campaign Name<input name="name" required /></label>
          <label>Brand / Page<input name="brand" placeholder="Asteera / Hayabin" /></label>
          <label>Ad Spend (৳)<input type="number" step="any" name="spend" defaultValue={0} /></label>
          <label>Orders<input type="number" name="ordersCount" defaultValue={0} /></label>
          <label>Revenue (৳)<input type="number" step="any" name="revenue" defaultValue={0} /></label>
          <label>Notes<input name="notes" /></label>
          <button className="btn">Save</button>
        </form>
      </details>

      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Date</th><th>Campaign</th><th>Brand</th><th>Spend</th><th>Orders</th><th>Revenue</th><th>ROAS</th><th /></tr></thead>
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
                <td><input form="campaign-edit" type="number" name="ordersCount" defaultValue={c.ordersCount} aria-label="Orders" style={{ width: 70 }} /></td>
                <td><input form="campaign-edit" type="number" step="any" name="revenue" defaultValue={c.revenue} aria-label="Revenue" style={{ width: 100 }} /></td>
                <td>—</td>
                <td>
                  <form id="campaign-edit" action={updateCampaign} style={{ display: "inline-flex", gap: 6, alignItems: "center", margin: 0 }}>
                    <input type="hidden" name="id" value={c.id} />
                    <button className="btn">Save</button>
                    <Link href="/campaigns">Cancel</Link>
                  </form>
                </td>
              </tr>
            ) : (
              <tr key={c.id}>
                <td>{c.date}</td><td><b>{c.name}</b><br /><small>{c.notes}</small></td><td>{c.brand || "—"}</td>
                <td>৳ {fmt(c.spend)}</td><td>{c.ordersCount}</td><td>৳ {fmt(c.revenue)}</td>
                <td><b>{c.spend > 0 ? `${(c.revenue / c.spend).toFixed(2)}x` : "—"}</b></td>
                <td>
                  <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                    <Link href={`/campaigns?edit=${c.id}`} scroll={false}>✏️ Edit</Link>
                    <form action={deleteCampaign} style={{ margin: 0 }}><input type="hidden" name="id" value={c.id} /><button className="link">Delete</button></form>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p>No campaigns logged yet.</p>}
      </div>
    </>
  );
}
