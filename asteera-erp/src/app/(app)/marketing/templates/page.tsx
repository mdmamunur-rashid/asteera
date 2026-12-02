import { desc } from "drizzle-orm";
import { db, schema } from "@/db";
import { deleteTemplate, saveTemplate } from "../actions";

export const dynamic = "force-dynamic";

export default async function TemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { ok, error } = await searchParams;
  const templates = await db.select().from(schema.messageTemplates).orderBy(desc(schema.messageTemplates.id));

  return (
    <>
      <h2>Marketing — Message Templates</h2>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <div className="card">
        <b>+ Create / Update Template</b>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "4px 0 10px" }}>
          Available variables: <code>{"{name}"}</code>, <code>{"{invoice}"}</code>, <code>{"{amount}"}</code>, <code>{"{courier}"}</code>, <code>{"{phone}"}</code>
        </p>
        <form action={saveTemplate} className="form">
          <label>Template Name<input name="name" required placeholder="e.g. Eid Offer / Courier Shift" /></label>
          <label>
            Channel
            <select name="channel"><option>SMS</option><option>WhatsApp</option></select>
          </label>
          <label style={{ gridColumn: "1 / -1" }}>
            Message Body
            <textarea name="body" rows={3} required placeholder="Dear {name}, your order #{invoice} is confirmed..." style={{ width: "100%" }} />
          </label>
          <button className="btn">Save Template</button>
        </form>
      </div>

      <div className="card">
        <table>
          <thead><tr><th>Name</th><th>Channel</th><th>Body</th><th /></tr></thead>
          <tbody>
            {templates.map((t) => (
              <tr key={t.id}>
                <td><b>{t.name}</b></td>
                <td><span className="badge info">{t.channel}</span></td>
                <td><small style={{ whiteSpace: "pre-wrap" }}>{t.body}</small></td>
                <td>
                  <form action={deleteTemplate} style={{ margin: 0 }}>
                    <input type="hidden" name="id" value={t.id} />
                    <button className="link" style={{ color: "#b91c1c" }}>Delete</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {templates.length === 0 && <p style={{ color: "var(--muted)" }}>No templates yet.</p>}
      </div>
    </>
  );
}
