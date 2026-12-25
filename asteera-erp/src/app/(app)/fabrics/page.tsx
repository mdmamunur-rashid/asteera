import Link from "next/link";
import { desc } from "drizzle-orm";
import { db, schema } from "@/db";
import { fmt, today } from "@/lib/util";
import { buyFabric, createFabric, deleteFabricPurchase, updateFabricPurchase } from "../production/actions";

export const dynamic = "force-dynamic";

export default async function FabricPurchasePage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string; ok?: string; error?: string }>;
}) {
  const { edit, ok, error } = await searchParams;
  const [fabrics, purchases, suppliers] = await Promise.all([
    db.select().from(schema.fabrics),
    db.select().from(schema.fabricPurchases).orderBy(desc(schema.fabricPurchases.date), desc(schema.fabricPurchases.id)).limit(300),
    db.select().from(schema.suppliers),
  ]);

  const fabMap = new Map(fabrics.map((f) => [f.id, f]));
  const supMap = new Map(suppliers.map((s) => [s.id, s.name]));
  const fabricSuppliers = suppliers.filter((s) => s.type === "Fabric" || s.type === "Other");
  const supList = fabricSuppliers.length > 0 ? fabricSuppliers : suppliers;

  const editId = Number(edit) || 0;
  const editing = editId > 0 ? purchases.find((p) => p.id === editId) : undefined;

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Fabric Purchase</h2>
        <Link href="/fabric-stock" className="btn secondary">View Fabric Stock →</Link>
      </div>

      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      {editing && (
        <div className="card" style={{ borderLeft: "4px solid var(--primary)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <b>Edit Fabric Purchase #{editing.id}</b>
            <Link href="/fabrics" className="btn secondary" style={{ padding: "4px 10px", fontSize: 12 }}>Cancel</Link>
          </div>
          <form action={updateFabricPurchase} className="form">
            <input type="hidden" name="id" value={editing.id} />
            <label>Date<input type="date" name="date" defaultValue={editing.date} /></label>
            <label>Fabric
              <select name="fabricId" defaultValue={editing.fabricId}>
                {fabrics.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.unit})</option>)}
              </select>
            </label>
            <label>Supplier
              <select name="supplierId" defaultValue={editing.supplierId ?? ""}>
                <option value="">— Select Supplier —</option>
                {supList.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label>Qty Purchased<input type="number" step="any" name="qty" defaultValue={editing.qty} required /></label>
            <label>Unit Price (৳)<input type="number" step="any" name="unitPrice" defaultValue={editing.unitPrice} /></label>
            <label>Note<input name="note" defaultValue={editing.note} /></label>
            <button className="btn">Save Changes</button>
          </form>
        </div>
      )}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Record Fabric Purchase</h3>
        {fabrics.length === 0 && (
          <div className="err" style={{ marginBottom: 10 }}>No fabrics yet — the Fabric list is empty. Add your fabric names first with <b>+ Add New Fabric Type</b> below.</div>
        )}
        <form action={buyFabric} className="form" style={{ marginBottom: 12 }}>
          <label>Date<input type="date" name="date" defaultValue={today()} /></label>
          <label>Fabric
            <select name="fabricId" required>
              {fabrics.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.unit})</option>)}
            </select>
          </label>
          <label>Supplier
            <select name="supplierId" defaultValue="">
              <option value="">— Select Supplier —</option>
              {supList.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label>Qty Purchased<input type="number" step="any" name="qty" required /></label>
          <label>Unit Price (৳)<input type="number" step="any" name="unitPrice" defaultValue={0} /></label>
          <label>Note<input name="note" placeholder="Bill / Challan #" /></label>
          <button className="btn">Record Purchase</button>
        </form>

        <details open={fabrics.length === 0}>
          <summary style={{ fontSize: 13, cursor: "pointer", color: "var(--teal)", fontWeight: 600 }}>+ Add New Fabric Type</summary>
          <form action={createFabric} className="form" style={{ marginTop: 10 }}>
            <input type="hidden" name="returnTo" value="/fabrics" />
            <label>Fabric Name<input name="name" required placeholder="e.g. Dubai Cherry" /></label>
            <label>Unit<input name="unit" defaultValue="goj" /></label>
            <button className="btn secondary">Add Fabric</button>
          </form>
        </details>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Fabric Purchase History</h3>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Fabric</th>
              <th>Supplier</th>
              <th>Qty</th>
              <th>Unit Price (৳)</th>
              <th>Total (৳)</th>
              <th>Note</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {purchases.map((p) => {
              const fab = fabMap.get(p.fabricId);
              return (
                <tr key={p.id}>
                  <td>{p.date}</td>
                  <td><b>{fab?.name ?? `#${p.fabricId}`}</b></td>
                  <td>{p.supplierId ? (supMap.get(p.supplierId) ?? "—") : "—"}</td>
                  <td>{fmt(p.qty)} {fab?.unit ?? ""}</td>
                  <td>৳ {fmt(p.unitPrice)}</td>
                  <td><b>৳ {fmt(p.qty * p.unitPrice)}</b></td>
                  <td>{p.note || "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <Link href={`/fabrics?edit=${p.id}`} className="btn secondary" style={{ padding: "4px 10px", fontSize: 12, marginRight: 6 }}>
                      Edit
                    </Link>
                    <form action={deleteFabricPurchase} style={{ display: "inline", margin: 0 }}>
                      <input type="hidden" name="id" value={p.id} />
                      <button className="link">Delete</button>
                    </form>
                  </td>
                </tr>
              );
            })}
            {purchases.length === 0 && (
              <tr><td colSpan={8} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No fabric purchases recorded yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
