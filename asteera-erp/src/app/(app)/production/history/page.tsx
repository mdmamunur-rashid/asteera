import Link from "next/link";
import { requireProduction } from "@/lib/production-access";
import { LOG_ACTIONS, searchProductionLog } from "@/lib/production-log";

export const dynamic = "force-dynamic";

const fmtTime = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });

export default async function ProductionHistoryPage({ searchParams }: { searchParams: Promise<{ q?: string; action?: string; from?: string; to?: string; key?: string }> }) {
  await requireProduction("production-log");
  const { q = "", action = "", from = "", to = "", key = "" } = await searchParams;
  const rows = await searchProductionLog({ q, action, from, to, key });
  const active = Boolean(q || action || from || to || key);

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>Production History</h2>
        <Link href="/production" className="btn secondary">← Production Log</Link>
      </div>

      <form className="toolbar" key={`${q}|${action}|${from}|${to}|${key}`}>
        {key && <input type="hidden" name="key" value={key} />}
        <input name="q" defaultValue={q} placeholder="Search person, work, SKU, details…" style={{ minWidth: 240, flex: 1 }} />
        <select name="action" defaultValue={action}>
          <option value="">Add / edit / delete</option>
          {LOG_ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <label style={{ fontSize: 12 }}>From <input type="date" name="from" defaultValue={from} /></label>
        <label style={{ fontSize: 12 }}>To <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn">Search</button>
        {active && <Link href="/production/history" className="btn danger">Reset</Link>}
      </form>

      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Work</th><th>SKU</th><th>Details</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td style={{ whiteSpace: "nowrap" }}>{fmtTime(r.at)}</td>
                <td><b>{r.user || "—"}</b></td>
                <td><span className={`badge ${r.action === "Added" ? "ok" : r.action === "Deleted" ? "warn" : "info"}`}>{r.action}</span></td>
                <td><Link href={`/production/history?key=${r.key}`}>{r.type}</Link></td>
                <td>{r.sku}</td>
                <td style={{ wordBreak: "break-word" }}>{r.details}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p>{active ? "Nothing matches." : "No history yet. Changes made from now on appear here."}</p>}
        {rows.length >= 500 && <p>Showing the latest 500.</p>}
      </div>
    </>
  );
}
