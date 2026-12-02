import { asc, desc } from "drizzle-orm";
import { db, schema } from "@/db";
import { sendBulkSms } from "../actions";

export const dynamic = "force-dynamic";

export default async function SmsMarketingPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; tpl?: string }>;
}) {
  const { ok, error, tpl } = await searchParams;
  const [templates, logs] = await Promise.all([
    db.select().from(schema.messageTemplates).orderBy(asc(schema.messageTemplates.name)),
    db.select().from(schema.smsLogs).orderBy(desc(schema.smsLogs.id)).limit(50),
  ]);
  const selectedTpl = templates.find((t) => String(t.id) === tpl);

  return (
    <>
      <h2>Marketing — SMS Marketing</h2>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <div className="card">
        <b>Send SMS Campaign</b>
        <form action={sendBulkSms} className="form" style={{ marginTop: 12 }}>
          <label>
            Audience
            <select name="audience" defaultValue="manual">
              <option value="manual">Manual Phone Numbers</option>
              <option value="delivered">Delivered Customers (up to 200)</option>
              <option value="pending">New / Hold Orders (up to 200)</option>
              <option value="all">All Recent Customers (up to 200)</option>
            </select>
          </label>
          <label>
            Template Label (optional)
            <input name="templateName" defaultValue={selectedTpl?.name ?? ""} placeholder="Campaign / Template name" />
          </label>
          <label style={{ gridColumn: "1 / -1" }}>
            Phone Numbers (for Manual audience, comma or newline separated)
            <textarea name="phones" rows={2} placeholder="017XXXXXXXX, 018XXXXXXXX" style={{ width: "100%" }} />
          </label>
          <label style={{ gridColumn: "1 / -1" }}>
            SMS Message
            <textarea name="message" rows={3} required defaultValue={selectedTpl?.body ?? ""} placeholder="Write your SMS campaign message..." style={{ width: "100%" }} />
          </label>
          <button className="btn">Send SMS Now</button>
        </form>
        {templates.length > 0 && (
          <div style={{ marginTop: 10 }}>
            <small style={{ color: "var(--muted)" }}>Load template: </small>
            {templates.map((t) => (
              <a key={t.id} href={`/marketing/sms?tpl=${t.id}`} className="badge info" style={{ marginRight: 6, textDecoration: "none" }}>
                {t.name}
              </a>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <b>SMS Campaign History ({logs.length})</b>
        <table style={{ marginTop: 10 }}>
          <thead><tr><th>Date</th><th>Template / Campaign</th><th>Recipients</th><th>Status</th><th>Message</th><th>By</th></tr></thead>
          <tbody>
            {logs.map((l) => (
              <tr key={l.id}>
                <td>{l.date}</td>
                <td><b>{l.templateName}</b></td>
                <td>{l.recipientCount}</td>
                <td><span className={`badge ${l.status.startsWith("Sent") ? "ok" : "bad"}`}>{l.status}</span></td>
                <td><small>{l.message}</small></td>
                <td><small>{l.createdBy}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
        {logs.length === 0 && <p style={{ color: "var(--muted)" }}>No SMS campaigns sent yet.</p>}
      </div>
    </>
  );
}
