import Link from "next/link";
import HistoryRestoreButton from "@/components/HistoryRestoreButton";
import { logFilters, searchLog } from "@/lib/edit-log";

export const dynamic = "force-dynamic";

const fmtTime = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; user?: string; field?: string; from?: string; to?: string; order?: string }>;
}) {
  const { q = "", user = "", field = "", from = "", to = "", order = "" } = await searchParams;
  const [rows, filters] = await Promise.all([
    searchLog({ q, user, field, from, to, entityId: Number(order.replace(/^#/, "")) || undefined, limit: 500 }),
    logFilters(),
  ]);
  const active = Boolean(q || user || field || from || to || order);

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ margin: 0 }}>Edit History</h2>
        <span className="badge info">{rows.length} change(s){rows.length >= 500 ? " (showing the latest 500)" : ""}</span>
      </div>
      <p style={{ color: "var(--muted)", fontSize: 13, margin: "6px 0 10px" }}>
        Every edit to an order — in the Order Sheet, the order page, bulk actions, courier updates — is recorded with who made it and when.
        Search by anything: a name, phone, invoice number, a value, a column name or a person.
      </p>

      <form className="toolbar" style={{ flexWrap: "wrap" }}>
        <input name="q" defaultValue={q} placeholder="Search anything: name, phone, invoice, old/new value, column…" style={{ minWidth: 300, flex: 1 }} />
        <select name="user" defaultValue={user}>
          <option value="">All people</option>
          {filters.users.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
        <select name="field" defaultValue={field}>
          <option value="">All columns</option>
          {filters.fields.map((f) => <option key={f.field} value={f.field}>{f.label}</option>)}
        </select>
        <label style={{ fontSize: 12 }}>From <input type="date" name="from" defaultValue={from} /></label>
        <label style={{ fontSize: 12 }}>To <input type="date" name="to" defaultValue={to} /></label>
        <input name="order" defaultValue={order} placeholder="Order # (id)" style={{ width: 110 }} />
        <button className="btn">Search</button>
        {active && <Link href="/history" className="btn secondary">Reset</Link>}
      </form>

      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead>
            <tr><th>When</th><th>Who</th><th>Order</th><th>Cell</th><th>Before</th><th>After</th><th>From</th><th /></tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={8} style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>
                {active ? "No changes match this search." : "No edits recorded yet. Changes made from now on will appear here."}
              </td></tr>
            )}
            {rows.map((r) => (
              <tr key={r.id}>
                <td style={{ whiteSpace: "nowrap" }}>{fmtTime(r.at)}</td>
                <td><b>{r.user || "—"}</b></td>
                <td>{r.entityId > 0 ? <Link href={`/sales/${r.entityId}`}><b>{r.ref || `#${r.entityId}`}</b></Link> : "—"}<br /><small style={{ color: "var(--muted)" }}>#{r.entityId}</small></td>
                <td><span className="badge info">{r.label}</span></td>
                <td style={{ maxWidth: 220, wordBreak: "break-word", color: "#b91c1c" }}>{r.field === "_row" ? "" : (r.oldValue || <i style={{ color: "var(--muted)" }}>blank</i>)}</td>
                <td style={{ maxWidth: 220, wordBreak: "break-word", color: "#15803d", fontWeight: 600 }}>{r.newValue || <i style={{ color: "var(--muted)" }}>blank</i>}</td>
                <td><small>{r.source}</small></td>
                <td>{r.field !== "_row" && r.entityId > 0 && <HistoryRestoreButton id={r.id} label={`${r.label}: "${r.newValue}" → "${r.oldValue}"`} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
