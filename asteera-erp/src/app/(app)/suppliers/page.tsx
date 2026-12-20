import Link from "next/link";
import { desc } from "drizzle-orm";
import { db, schema } from "@/db";
import { cleanInvalidSuppliers, createSupplier, deleteSupplier, updateSupplier } from "./actions";

export const dynamic = "force-dynamic";

export default async function Suppliers({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string; ok?: string; error?: string }>;
}) {
  const { edit, ok, error } = await searchParams;
  const rows = await db.select().from(schema.suppliers).orderBy(desc(schema.suppliers.id));
  const editId = Number(edit) || 0;
  const editing = editId > 0 ? rows.find((r) => r.id === editId) : undefined;
  const invalidCount = rows.filter((s) => /^[\d,.\s-]+$/.test(s.name.trim())).length;

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Suppliers</h2>
        {invalidCount > 0 && (
          <form action={cleanInvalidSuppliers} style={{ margin: 0 }}>
            <button className="btn danger">Clean Invalid Numeric Rows ({invalidCount})</button>
          </form>
        )}
      </div>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      {editing && (
        <div className="card" style={{ borderLeft: "4px solid var(--primary)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <b>Edit Supplier — {editing.name} ({editing.code})</b>
            <Link href="/suppliers" className="btn secondary" style={{ padding: "5px 10px", fontSize: 12 }}>Cancel</Link>
          </div>
          <form action={updateSupplier} className="form">
            <input type="hidden" name="id" value={editing.id} />
            <label>Code<input name="code" defaultValue={editing.code} required /></label>
            <label>Name<input name="name" defaultValue={editing.name} required /></label>
            <label>
              Type
              <select name="type" defaultValue={editing.type}>
                <option>Fabric</option><option>Printing</option><option>Sewing</option><option>Other</option>
              </select>
            </label>
            <label>Phone<input name="phone" defaultValue={editing.phone} /></label>
            <label>Address<input name="address" defaultValue={editing.address} /></label>
            <button className="btn">Save Changes</button>
          </form>
        </div>
      )}

      <details className="card">
        <summary><b>+ Add supplier</b></summary>
        <form action={createSupplier} className="form" style={{ marginTop: 12 }}>
          <label>Code<input name="code" required /></label>
          <label>Name<input name="name" required /></label>
          <label>Type
            <select name="type"><option>Fabric</option><option>Printing</option><option>Sewing</option><option>Other</option></select>
          </label>
          <label>Phone<input name="phone" /></label>
          <label>Address<input name="address" /></label>
          <button className="btn">Save</button>
        </form>
      </details>

      <div className="card">
        <table>
          <thead><tr><th>Code</th><th>Name</th><th>Type</th><th>Phone</th><th>Address</th><th>Actions</th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} style={s.id === editId ? { background: "#fffbeb" } : undefined}>
                <td><b>{s.code}</b></td>
                <td>{s.name}</td>
                <td><span className="badge info">{s.type}</span></td>
                <td>{s.phone || "—"}</td>
                <td>{s.address || "—"}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <Link href={`/suppliers?edit=${s.id}`} className="btn secondary" style={{ padding: "4px 10px", fontSize: 12, marginRight: 6 }}>
                    Edit
                  </Link>
                  <form action={deleteSupplier} style={{ display: "inline", margin: 0 }}>
                    <input type="hidden" name="id" value={s.id} />
                    <button className="link" style={{ color: "#b91c1c" }}>Delete</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p style={{ color: "var(--muted)" }}>No suppliers yet.</p>}
      </div>
    </>
  );
}
