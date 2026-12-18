import Link from "next/link";
import { desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { fmt } from "@/lib/util";
import { createCourierIssue, resolveCourierIssue } from "./actions";

export const dynamic = "force-dynamic";

const ISSUE_TYPES = [
  "Not answering",
  "Will take later",
  "Wrong address/phone",
  "Doesn't want it",
  "Return request",
  "Delayed in transit",
  "Other",
];

export default async function CourierIssuesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; ok?: string; error?: string }>;
}) {
  const { status = "Open", ok, error } = await searchParams;

  const [issues, users] = await Promise.all([
    db.select().from(schema.courierIssues).orderBy(desc(schema.courierIssues.id)).limit(300),
    db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users),
  ]);

  const orderIds = Array.from(new Set(issues.map((i) => i.orderId)));
  const orders = orderIds.length > 0
    ? await db.select({ id: schema.orders.id, total: schema.orders.total }).from(schema.orders).where(inArray(schema.orders.id, orderIds))
    : [];
  const totalByOrder = new Map(orders.map((o) => [o.id, o.total]));

  const openCount = issues.filter((i) => i.status === "Open").length;
  const resolvedCount = issues.filter((i) => i.status === "Resolved").length;
  const savedIssues = issues.filter((i) => i.savedOrder === 1);
  const savedAmount = savedIssues.reduce((s, i) => s + (totalByOrder.get(i.orderId) ?? 0), 0);

  const visible = status === "All" ? issues : issues.filter((i) => i.status === status);

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ margin: 0 }}>Courier Issues &amp; SLA Monitor</h2>
        <div className="tabs" style={{ marginBottom: 0 }}>
          <Link href="/courier/issues?status=Open" className={`tab ${status === "Open" ? "active" : ""}`}>Open ({openCount})</Link>
          <Link href="/courier/issues?status=Resolved" className={`tab ${status === "Resolved" ? "active" : ""}`}>Resolved ({resolvedCount})</Link>
          <Link href="/courier/issues?status=All" className={`tab ${status === "All" ? "active" : ""}`}>All ({issues.length})</Link>
        </div>
      </div>

      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <div className="kpis">
        <div className="kpi"><small>Open Issues</small><b>{openCount}</b></div>
        <div className="kpi"><small>Resolved</small><b>{resolvedCount}</b></div>
        <div className="kpi"><small>Orders Saved by Calling</small><b>{savedIssues.length} (৳{fmt(savedAmount)})</b></div>
      </div>

      <div className="card">
        <h3>Log Courier / Rider Issue</h3>
        <form action={createCourierIssue} className="form">
          <label>Invoice #<input name="invoiceNo" placeholder="e.g. 20261217-001" required /></label>
          <label>Issue Type
            <select name="issueType">
              {ISSUE_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label>Assign Moderator
            <select name="assignedTo" defaultValue="">
              <option value="">Unassigned</option>
              {users.map((u) => <option key={u.id} value={u.name}>{u.name}</option>)}
            </select>
          </label>
          <label>Rider / Issue Note<input name="note" placeholder="Details..." /></label>
          <button className="btn">Log Issue</button>
        </form>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead>
            <tr>
              <th>Invoice #</th>
              <th>Customer</th>
              <th>Issue Type</th>
              <th>Note</th>
              <th>Assigned</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr><td colSpan={7} style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>No courier issues in this view.</td></tr>
            )}
            {visible.map((i) => (
              <tr key={i.id}>
                <td><Link href={`/sales/${i.orderId}`}><b>{i.invoiceNo}</b></Link></td>
                <td>
                  <b>{i.customerName}</b><br />
                  {i.phone && <a href={`tel:${i.phone}`}>{i.phone}</a>}
                </td>
                <td><span className="badge warn">{i.issueType}</span></td>
                <td>{i.note || "—"}</td>
                <td>{i.assignedTo || "—"}</td>
                <td>
                  {i.status === "Resolved" ? (
                    <span className="badge ok">{i.savedOrder ? "Saved ✓" : "Resolved"}</span>
                  ) : (
                    <span className="badge bad">Open</span>
                  )}
                </td>
                <td>
                  {i.status === "Open" && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <form action={resolveCourierIssue} style={{ margin: 0 }}>
                        <input type="hidden" name="id" value={i.id} />
                        <input type="hidden" name="saved" value="1" />
                        <button className="btn" style={{ padding: "4px 8px", fontSize: 12 }}>Saved Order ✓</button>
                      </form>
                      <form action={resolveCourierIssue} style={{ margin: 0 }}>
                        <input type="hidden" name="id" value={i.id} />
                        <input type="hidden" name="saved" value="0" />
                        <button className="btn secondary" style={{ padding: "4px 8px", fontSize: 12 }}>Close</button>
                      </form>
                    </div>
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
