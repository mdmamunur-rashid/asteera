import Link from "next/link";
import { and, asc, desc, eq, like, or, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { today } from "@/lib/util";
import { createTask, deleteTask, setExchangeStatus, updateTaskStatus } from "./actions";

export const dynamic = "force-dynamic";

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; assignedTo?: string; q?: string; ok?: string; error?: string }>;
}) {
  const { status, assignedTo, q, ok, error } = await searchParams;
  const now = today();
  const conds: SQL[] = [];
  if (status) conds.push(eq(schema.tasks.status, status));
  if (assignedTo) conds.push(eq(schema.tasks.assignedTo, assignedTo));
  if (q) {
    const term = `%${q}%`;
    conds.push(or(like(schema.tasks.title, term), like(schema.tasks.invoiceNo, term), like(schema.tasks.customerName, term), like(schema.tasks.phone, term))!);
  }

  const [rows, allRows, staff, exchanges] = await Promise.all([
    db.select().from(schema.tasks).where(conds.length ? and(...conds) : undefined).orderBy(desc(schema.tasks.id)).limit(300),
    db.select({ status: schema.tasks.status, dueDate: schema.tasks.dueDate }).from(schema.tasks),
    db.select({ name: schema.users.name }).from(schema.users).orderBy(asc(schema.users.name)),
    db.select().from(schema.orders).where(eq(schema.orders.status, "Exchange")).orderBy(desc(schema.orders.id)).limit(200),
  ]);

  const pendingCount = allRows.filter((r) => r.status === "Pending").length;
  const progressCount = allRows.filter((r) => r.status === "In Progress").length;
  const doneCount = allRows.filter((r) => r.status === "Done").length;
  const overdueCount = allRows.filter((r) => r.status !== "Done" && r.dueDate < now).length;

  return (
    <>
      <h2>Task &amp; Follow up</h2>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", marginBottom: 14 }}>
        <div className="stat c-teal"><b>{allRows.length}</b><span>Total Tasks</span></div>
        <div className="stat c-amber"><b>{pendingCount}</b><span>Pending</span></div>
        <div className="stat c-indigo"><b>{progressCount}</b><span>In Progress</span></div>
        <div className="stat c-green"><b>{doneCount}</b><span>Done</span></div>
        <div className="stat c-rose"><b>{overdueCount}</b><span>Overdue</span></div>
      </div>

      <details className="card">
        <summary><b>+ New Task / Customer Follow-up</b></summary>
        <form action={createTask} className="form" style={{ marginTop: 12 }}>
          <label>Task Title<input name="title" required placeholder="e.g. Confirm COD address / Call back customer" /></label>
          <label>Order / Invoice No<input name="invoiceNo" placeholder="Optional" /></label>
          <label>Customer Name<input name="customerName" /></label>
          <label>Phone<input name="phone" /></label>
          <label>
            Assigned To
            <input name="assignedTo" list="task-staff" placeholder="Staff / Moderator name" />
            <datalist id="task-staff">
              {staff.map((u) => <option key={u.name} value={u.name} />)}
            </datalist>
          </label>
          <label>Due Date<input type="date" name="dueDate" defaultValue={now} /></label>
          <label>Priority<select name="priority" defaultValue="Normal"><option>Low</option><option>Normal</option><option>High</option></select></label>
          <label>Notes<input name="notes" /></label>
          <button className="btn">Save Task</button>
        </form>
      </details>

      {/* Orders set to status "Exchange" land here until someone marks them Exchange Resolved. */}
      <div className="card" style={{ borderLeft: "4px solid #ff8c00" }}>
        <h3 style={{ marginTop: 0 }}>Exchanges to resolve <span className="badge warn">{exchanges.length}</span></h3>
        {exchanges.length === 0 ? (
          <p style={{ color: "var(--muted)", margin: 0 }}>No orders are waiting for an exchange. Set an order's status to <b>Exchange</b> and it appears here.</p>
        ) : (
          <table>
            <thead><tr><th>Invoice</th><th>Customer</th><th>Page</th><th>Courier / Tracking</th><th>Note</th><th>Exchange status</th></tr></thead>
            <tbody>
              {exchanges.map((o) => (
                <tr key={o.id}>
                  <td><Link href={`/sales/${o.id}`}><b>{o.invoiceNo}</b></Link><br /><small style={{ color: "var(--muted)" }}>{o.date}</small></td>
                  <td>{o.customerName}<br /><a href={`tel:${o.phone}`}>{o.phone}</a></td>
                  <td>{o.pageName || "—"}</td>
                  <td>{o.courier || "—"}<br /><small>{o.trackingNo || "—"}</small></td>
                  <td style={{ maxWidth: 280, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{o.note || "—"}</td>
                  <td>
                    <form action={setExchangeStatus} style={{ margin: 0 }}>
                      <input type="hidden" name="id" value={o.id} />
                      <select name="status" defaultValue="Exchange">
                        <option value="Exchange">Exchange (pending)</option>
                        <option value="Exchange Resolved">Exchange Resolved</option>
                      </select>
                      <button className="btn secondary" style={{ padding: "4px 10px", fontSize: 12, marginLeft: 6 }}>Update</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="tabs">
        <Link href="/tasks" className={`tab ${!status ? "active" : ""}`}>All ({allRows.length})</Link>
        <Link href="/tasks?status=Pending" className={`tab ${status === "Pending" ? "active" : ""}`}>Pending ({pendingCount})</Link>
        <Link href="/tasks?status=In%20Progress" className={`tab ${status === "In Progress" ? "active" : ""}`}>In Progress ({progressCount})</Link>
        <Link href="/tasks?status=Done" className={`tab ${status === "Done" ? "active" : ""}`}>Done ({doneCount})</Link>
      </div>

      <form className="toolbar">
        {status && <input type="hidden" name="status" value={status} />}
        <select name="assignedTo" defaultValue={assignedTo ?? ""}>
          <option value="">All Assignees</option>
          {staff.map((u) => <option key={u.name} value={u.name}>{u.name}</option>)}
        </select>
        <input name="q" placeholder="Search title, invoice, customer, phone..." defaultValue={q} />
        <button className="btn secondary">Filter</button>
        {(status || assignedTo || q) && <Link href="/tasks" className="btn danger">Reset</Link>}
      </form>

      <div className="card">
        <table>
          <thead><tr><th>Due Date</th><th>Task</th><th>Customer / Invoice</th><th>Assigned To</th><th>Priority</th><th>Status</th><th>Notes</th><th /></tr></thead>
          <tbody>
            {rows.map((t) => {
              const overdue = t.status !== "Done" && t.dueDate < now;
              return (
                <tr key={t.id} style={overdue ? { background: "#fef2f2" } : undefined}>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {t.dueDate}
                    {overdue && <><br /><span className="badge bad">Overdue</span></>}
                  </td>
                  <td><b>{t.title}</b></td>
                  <td>
                    {t.customerName || "—"}
                    {t.phone && <><br /><a href={`tel:${t.phone}`}>{t.phone}</a></>}
                    {t.invoiceNo && <><br /><small>Inv: {t.invoiceNo}</small></>}
                  </td>
                  <td>{t.assignedTo || "—"}</td>
                  <td><span className={`badge ${t.priority === "High" ? "bad" : t.priority === "Low" ? "" : "info"}`}>{t.priority}</span></td>
                  <td>
                    <form action={updateTaskStatus} style={{ margin: 0 }}>
                      <input type="hidden" name="id" value={t.id} />
                      <select name="status" defaultValue={t.status}>
                        <option>Pending</option>
                        <option>In Progress</option>
                        <option>Done</option>
                      </select>
                      <button className="btn secondary" style={{ padding: "4px 10px", fontSize: 12, marginLeft: 6 }}>Update</button>
                    </form>
                  </td>
                  <td><small>{t.notes}</small></td>
                  <td>
                    <form action={deleteTask} style={{ margin: 0 }}>
                      <input type="hidden" name="id" value={t.id} />
                      <button className="link" style={{ color: "#b91c1c" }}>Delete</button>
                    </form>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p style={{ color: "var(--muted)" }}>No tasks yet.</p>}
      </div>
    </>
  );
}
