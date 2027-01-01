import Link from "next/link";
import { db, schema } from "@/db";
import { FINISH, flowEdges, nextOf, pools, storeMoves } from "@/lib/flow";
import { getFlowConfig, loadFlow } from "@/lib/flow-data";
import { getFieldSettings } from "@/lib/production-fields";
import { getWorks } from "@/lib/production-works";
import { workTypes } from "@/lib/work-rows";
import { fmt } from "@/lib/util";
import WastageSection from "@/components/WastageSection";
import { createFabric, deleteFabric, updateFabric } from "../production/actions";

export const dynamic = "force-dynamic";

export default async function FabricStockPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; edit?: string; ok?: string; error?: string; from?: string; to?: string; fabric?: string; wedit?: string; sfrom?: string; sto?: string; pedit?: string }>;
}) {
  const { q = "", edit, ok, error, from = "", to = "", fabric, wedit, sfrom = "", sto = "", pedit } = await searchParams;
  const isDate = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
  const [fabrics, flow, works, settings, flowCfg, items] = await Promise.all([
    db.select().from(schema.fabrics), loadFlow(), getWorks(), getFieldSettings(), getFlowConfig(),
    db.select({ id: schema.items.id, sku: schema.items.sku, name: schema.items.name, size: schema.items.size }).from(schema.items),
  ]);
  const types = [...new Set([...workTypes(works, settings), "Embroidery"])];
  const edges = flowEdges(types, flowCfg);
  const LABELS: Record<string, string> = { Printing: "Printed pieces", Embroidery: "Embroidered pieces", Sewing: "Sewn pieces" };
  const kinds = types.map((type) => {
    const next = nextOf(edges, type);
    return { type, label: LABELS[type] ?? `${type} pieces`, fromStock: next.length === 1 && next[0] === FINISH };
  });
  const ready: Record<string, { sku: string; qty: number }[]> = {};
  for (const [key, qty] of pools(flow.works, flow.receipts, flow.pieceWaste)) {
    if (qty <= 0) continue;
    const [type, sku] = [key.slice(0, key.indexOf("|")), key.slice(key.indexOf("|") + 1)];
    (ready[type] ??= []).push({ sku, qty });
  }

  const filtered = q.trim()
    ? fabrics.filter((f) => f.name.toLowerCase().includes(q.trim().toLowerCase()))
    : fabrics;
  const start = isDate(sfrom), end = isDate(sto);
  // The day after "To", so that the whole of that day is counted.
  const until = end ? new Date(Date.parse(end) + 864e5).toISOString().slice(0, 10) : undefined;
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

      <form className="toolbar noprint" action="/fabric-stock">
        {q && <input type="hidden" name="q" value={q} />}
        <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>Stock from <input type="date" name="sfrom" defaultValue={start} key={`sf${start}`} /></label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>To <input type="date" name="sto" defaultValue={end} key={`st${end}`} /></label>
        <button className="btn secondary">Show</button>
        {(start || end) && <Link href="/fabric-stock" className="btn danger">All time</Link>}
      </form>

      <div className="card noprint">
        <table>
          <thead>
            <tr>
              <th>Fabric</th>
              <th>Unit</th>
              {start && <th>Opening</th>}
              <th>Purchased / Received</th>
              <th>Used in Production</th>
              <th>Wasted</th>
              <th>{end ? "Closing Stock" : "Remaining Stock"}</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((f) => {
              // Purchase date and production log date decide which period an entry falls in.
              const total = storeMoves(f.id, flow, until);
              const before = storeMoves(f.id, flow, start || "0000");
              const r = total.left;
              return (
                <tr key={f.id}>
                  <td><b>{f.name}</b></td>
                  <td>{f.unit}</td>
                  {start && <td>{fmt(before.left)}</td>}
                  <td>{fmt(total.bought - before.bought)}</td>
                  <td>{fmt(total.used - before.used)}</td>
                  <td>{fmt(total.wasted - before.wasted)}</td>
                  <td><span className={`badge ${r <= 50 ? "bad" : "ok"}`}>{fmt(r)} {f.unit}</span></td>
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
              <tr><td colSpan={start ? 8 : 7} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No fabrics found.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <WastageSection rows={flow.waste} pieces={flow.pieceWaste} kinds={kinds} ready={ready} editPieceId={Number(pedit) || 0}
        items={items.map((i) => ({ id: i.id, label: [i.sku, i.size, i.name].filter(Boolean).join(" · ") })).sort((a, b) => a.label.localeCompare(b.label))} fabrics={[...fabrics].sort((a, b) => a.name.localeCompare(b.name))}
        from={isDate(from)} to={isDate(to)} fabricId={Number(fabric) || 0} editId={Number(wedit) || 0} />
    </>
  );
}
