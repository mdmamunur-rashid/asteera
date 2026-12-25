import Link from "next/link";
import { desc, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { getSettingsMap } from "@/lib/settings";
import { fmt } from "@/lib/util";
import { CUSTOM_TYPES_KEY, DEFAULT_ISSUE_TYPES, parseCustomTypes } from "@/lib/issue-types";
import { createIssue, knockIssue, removeCustomType, reopenIssue, resolveIssue } from "./actions";

export const dynamic = "force-dynamic";

export default async function IssuesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; type?: string; ok?: string; error?: string }>;
}) {
  const { status = "Open", type = "", ok, error } = await searchParams;

  const [issues, users, cfg] = await Promise.all([
    db.select().from(schema.courierIssues).orderBy(desc(schema.courierIssues.id)).limit(500),
    db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users),
    getSettingsMap(),
  ]);
  const custom = parseCustomTypes(cfg[CUSTOM_TYPES_KEY]);
  const allTypes = [...DEFAULT_ISSUE_TYPES.filter((t) => t !== "Other"), ...custom, "Other"];

  const orderIds = Array.from(new Set(issues.map((i) => i.orderId).filter((id) => id > 0)));
  const orders = orderIds.length > 0
    ? await db.select({ id: schema.orders.id, total: schema.orders.total }).from(schema.orders).where(inArray(schema.orders.id, orderIds))
    : [];
  const totalByOrder = new Map(orders.map((o) => [o.id, o.total]));

  const byType = issues.filter((i) => !type || i.issueType === type);
  const openCount = byType.filter((i) => i.status === "Open").length;
  const resolvedCount = byType.filter((i) => i.status === "Resolved").length;
  const savedIssues = byType.filter((i) => i.savedOrder === 1);
  const savedAmount = savedIssues.reduce((s, i) => s + (totalByOrder.get(i.orderId) ?? 0), 0);
  const visible = status === "All" ? byType : byType.filter((i) => i.status === status);

  const qs = (s: string, t = type) => `/issues?status=${s}${t ? `&type=${encodeURIComponent(t)}` : ""}`;
  const typeCounts = new Map<string, number>();
  for (const i of issues) if (i.status === "Open") typeCounts.set(i.issueType, (typeCounts.get(i.issueType) ?? 0) + 1);

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ margin: 0 }}>Issues &amp; Resolution</h2>
        <div className="tabs" style={{ marginBottom: 0 }}>
          <Link href={qs("Open")} className={`tab ${status === "Open" ? "active" : ""}`}>Open ({openCount})</Link>
          <Link href={qs("Resolved")} className={`tab ${status === "Resolved" ? "active" : ""}`}>Resolved ({resolvedCount})</Link>
          <Link href={qs("All")} className={`tab ${status === "All" ? "active" : ""}`}>All ({byType.length})</Link>
        </div>
      </div>

      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <div className="kpis">
        <div className="kpi"><small>Open Issues</small><b>{openCount}</b></div>
        <div className="kpi"><small>Resolved</small><b>{resolvedCount}</b></div>
        <div className="kpi"><small>Orders Saved</small><b>{savedIssues.length} (৳{fmt(savedAmount)})</b></div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Log an Issue</h3>
        <form action={createIssue} className="form">
          <label>Invoice # <small style={{ color: "var(--muted)" }}>(optional)</small><input name="invoiceNo" placeholder="e.g. 20261217-001" /></label>
          <label>Issue Type
            <select name="issueType" defaultValue="Other">
              {allTypes.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label>…or add a new type <small style={{ color: "var(--muted)" }}>(saved for next time)</small>
            <input name="customType" maxLength={60} placeholder="e.g. Packaging complaint" />
          </label>
          <label>Customer <small style={{ color: "var(--muted)" }}>(if no invoice)</small><input name="customerName" /></label>
          <label>Phone <small style={{ color: "var(--muted)" }}>(if no invoice)</small><input name="phone" /></label>
          <label>Assign To
            <select name="assignedTo" defaultValue="">
              <option value="">Unassigned</option>
              {users.map((u) => <option key={u.id} value={u.name}>{u.name}</option>)}
            </select>
          </label>
          <label>Details<input name="note" maxLength={400} placeholder="What is the problem?" /></label>
          <button className="btn">Log Issue</button>
        </form>
      </div>

      <div className="card">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <b style={{ marginRight: 6 }}>Problem:</b>
          <Link href={qs(status, "")} className={`tab ${!type ? "active" : ""}`}>All</Link>
          {allTypes.filter((t) => typeCounts.has(t) || t === type).map((t) => (
            <Link key={t} href={qs(status, t)} className={`tab ${type === t ? "active" : ""}`}>{t} ({typeCounts.get(t) ?? 0})</Link>
          ))}
        </div>
        {custom.length > 0 && (
          <details style={{ marginTop: 10 }}>
            <summary style={{ fontSize: 13, cursor: "pointer", color: "var(--teal)", fontWeight: 600 }}>Manage custom issue types</summary>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              {custom.map((t) => (
                <form key={t} action={removeCustomType} style={{ margin: 0 }}>
                  <input type="hidden" name="name" value={t} />
                  <span className="badge info">{t} <button className="link" style={{ color: "#b91c1c", marginLeft: 4 }} title="Remove this type from the dropdown (existing issues keep it)">×</button></span>
                </form>
              ))}
            </div>
          </details>
        )}
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead>
            <tr><th>Invoice #</th><th>Customer</th><th>Problem</th><th>Details / Resolution</th><th>Assigned</th><th>Status</th><th>Resolve</th></tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr><td colSpan={7} style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>No issues in this view.</td></tr>
            )}
            {visible.map((i) => (
              <tr key={i.id}>
                <td>{i.orderId > 0 ? <Link href={`/sales/${i.orderId}`}><b>{i.invoiceNo}</b></Link> : "—"}</td>
                <td><b>{i.customerName || "—"}</b>{i.phone && <><br /><a href={`tel:${i.phone}`}>{i.phone}</a></>}</td>
                <td><span className="badge warn">{i.issueType}</span></td>
                <td style={{ maxWidth: 320 }}>{i.note || "—"}</td>
                <td>
                  {i.status === "Open" ? (
                    <form action={knockIssue} style={{ margin: 0, display: "flex", gap: 4, alignItems: "center" }}>
                      <input type="hidden" name="id" value={i.id} />
                      <select name="assignedTo" defaultValue={i.assignedTo} style={{ maxWidth: 120 }}>
                        <option value="">Unassigned</option>
                        {users.map((u) => <option key={u.id} value={u.name}>{u.name}</option>)}
                      </select>
                      <button className="btn secondary" style={{ padding: "4px 8px", fontSize: 12 }} title="Assign to this person and send them a notification">🔔 Notify</button>
                    </form>
                  ) : (i.assignedTo || "—")}
                </td>
                <td>
                  {i.status === "Resolved"
                    ? <span className="badge ok">{i.savedOrder ? "Saved ✓" : "Resolved"}</span>
                    : <span className="badge bad">Open</span>}
                </td>
                <td>
                  {i.status === "Open" ? (
                    <form action={resolveIssue} style={{ margin: 0, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      <input type="hidden" name="id" value={i.id} />
                      <input name="resolution" maxLength={200} placeholder="How was it resolved?" style={{ minWidth: 170 }} />
                      {i.orderId > 0 && (
                        <label style={{ fontSize: 12, display: "flex", gap: 4, alignItems: "center" }}>
                          <input type="checkbox" name="saved" value="1" /> order saved
                        </label>
                      )}
                      <button className="btn" style={{ padding: "4px 10px", fontSize: 12 }}>Resolve</button>
                    </form>
                  ) : (
                    <form action={reopenIssue} style={{ margin: 0 }}>
                      <input type="hidden" name="id" value={i.id} />
                      <button className="btn secondary" style={{ padding: "4px 10px", fontSize: 12 }}>Re-open</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
