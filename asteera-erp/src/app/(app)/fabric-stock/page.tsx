import Link from "next/link";
import { db, schema } from "@/db";
import { STORE, storeGoj } from "@/lib/flow";
import { loadFlow } from "@/lib/flow-data";
import { fmt } from "@/lib/util";
import WastageSection from "@/components/WastageSection";
import { createFabric, deleteFabric, updateFabric } from "../production/actions";

export const dynamic = "force-dynamic";

export default async function FabricStockPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; edit?: string; ok?: string; error?: string; from?: string; to?: string; fabric?: string; wedit?: string }>;
}) {
  const { q = "", edit, ok, error, from = "", to = "", fabric, wedit } = await searchParams;
  const isDate = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
  const [fabrics, flow] = await Promise.all([db.select().from(schema.fabrics), loadFlow()]);

  const filtered = q.trim()
    ? fabrics.filter((f) => f.name.toLowerCase().includes(q.trim().toLowerCase()))
    : fabrics;
  const editId = Number(edit) || 0;
  const editing = editId > 0 ? fabrics.find((f) => f.id === editId) : undefined;

  return (
    <>
      <h2 className="noprint">Fabric Stock</h2>
      {error && <div className="err noprint">{error}</div>}
      {ok && <div className="card noprint" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      {editing && (
        <div className="card" style={{ borderLeft: "4px solid var(--primary)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <b>Edit Fabric — {editing.name}</b>
            <Link href="/fabric-stock" className="btn secondary" style={{ padding: "4px 10px", fontSize: 12 }}>Cancel</Link>
          </div>
          <form action={updateFabric} className="form">
            <input type="hidden" name="id" value={editing.id} />
            <label>Fabric Name<input name="name" defaultValue={editing.name} required /></label>
            <label>Unit<input name="unit" defaultValue={editing.unit} required /></label>
            <button className="btn">Save Changes</button>
          </form>
        </div>
      )}

      <div className="toolbar noprint" style={{ justifyContent: "space-between" }}>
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

      <div className="card noprint">
        <table>
          <thead>
            <tr>
              <th>Fabric</th>
              <th>Unit</th>
              <th>Purchased / Received</th>
              <th>Used in Production</th>
              <th>Wasted</th>
              <th>Remaining Stock</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((f) => {
              const p = flow.purchases.filter((x) => x.fabricId === f.id).reduce((s, x) => s + x.qty, 0);
              const u = (flow.legacy.get(f.id) ?? 0) + flow.works.filter((w) => w.source === STORE && w.fabricId === f.id).reduce((s, w) => s + w.qty * w.gojPerPiece, 0);
              const count = flow.counts.get(f.id);
              const wasted = flow.waste.filter((w) => w.fabricId === f.id).reduce((s, w) => s + w.goj, 0);
              const r = storeGoj(f.id, flow.purchases, flow.works, count, flow.legacy.get(f.id), flow.waste);
              return (
                <tr key={f.id}>
                  <td><b>{f.name}</b></td>
                  <td>{f.unit}</td>
                  <td>{fmt(p)}</td>
                  <td>{fmt(u)}</td>
                  <td>{fmt(wasted)}</td>
                  <td><span className={`badge ${r <= 50 ? "bad" : "ok"}`}>{fmt(r)} {f.unit}</span>
                    {count && <small style={{ display: "block", color: "var(--muted)" }}>from the count of {fmt(count.goj)} on {count.date}</small>}
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <Link href={`/fabric-stock?edit=${f.id}`} className="btn secondary" style={{ padding: "4px 10px", fontSize: 12, marginRight: 6 }}>
                      Edit
                    </Link>
                    <form action={deleteFabric} style={{ display: "inline", margin: 0 }}>
                      <input type="hidden" name="id" value={f.id} />
                      <button className="link">Delete</button>
                    </form>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr><td colSpan={7} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No fabrics found.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <WastageSection rows={flow.waste} fabrics={[...fabrics].sort((a, b) => a.name.localeCompare(b.name))}
        from={isDate(from)} to={isDate(to)} fabricId={Number(fabric) || 0} editId={Number(wedit) || 0} />
    </>
  );
}
