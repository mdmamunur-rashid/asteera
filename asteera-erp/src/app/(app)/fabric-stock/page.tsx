import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { fmt } from "@/lib/util";
import { createFabric } from "../production/actions";

export const dynamic = "force-dynamic";

export default async function FabricStockPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; ok?: string; error?: string }>;
}) {
  const { q = "", ok, error } = await searchParams;
  const [fabrics, bought, used] = await Promise.all([
    db.select().from(schema.fabrics),
    db.select({ id: schema.fabricPurchases.fabricId, q: sql<number>`SUM(${schema.fabricPurchases.qty})` }).from(schema.fabricPurchases).groupBy(schema.fabricPurchases.fabricId),
    db.select({ id: schema.productionBatches.fabricId, q: sql<number>`SUM(${schema.productionBatches.qty}*${schema.productionBatches.fabricPerUnit})` }).from(schema.productionBatches).groupBy(schema.productionBatches.fabricId),
  ]);

  const get = (rows: { id: number | null; q: number }[], id: number) => Number(rows.find((r) => r.id === id)?.q ?? 0);
  const filtered = q.trim()
    ? fabrics.filter((f) => f.name.toLowerCase().includes(q.trim().toLowerCase()))
    : fabrics;

  return (
    <>
      <h2>Fabric Stock</h2>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <div className="toolbar" style={{ justifyContent: "space-between" }}>
        <form className="toolbar" style={{ marginBottom: 0 }}>
          <input name="q" defaultValue={q} placeholder="Search fabric name..." />
          <button className="btn secondary">Search</button>
        </form>
        <form action={createFabric} className="toolbar" style={{ marginBottom: 0 }}>
          <input type="hidden" name="returnTo" value="/fabric-stock" />
          <input name="name" placeholder="New fabric name..." required />
          <input name="unit" defaultValue="goj" placeholder="Unit" style={{ width: 80 }} />
          <button className="btn">+ Add Fabric Type</button>
        </form>
      </div>

      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Fabric</th>
              <th>Unit</th>
              <th>Purchased / Received</th>
              <th>Used in Production</th>
              <th>Remaining Stock</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((f) => {
              const p = get(bought, f.id);
              const u = get(used, f.id);
              const r = p - u;
              return (
                <tr key={f.id}>
                  <td><b>{f.name}</b></td>
                  <td>{f.unit}</td>
                  <td>{fmt(p)}</td>
                  <td>{fmt(u)}</td>
                  <td><span className={`badge ${r <= 50 ? "bad" : "ok"}`}>{fmt(r)} {f.unit}</span></td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr><td colSpan={5} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No fabrics found.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
