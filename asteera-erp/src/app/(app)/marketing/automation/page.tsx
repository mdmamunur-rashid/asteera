import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { getSettingsMap } from "@/lib/settings";
import { saveAutomationSettings } from "../actions";

export const dynamic = "force-dynamic";

export default async function AutomationPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { ok, error } = await searchParams;
  const [s, templates] = await Promise.all([
    getSettingsMap(),
    db.select().from(schema.messageTemplates).orderBy(asc(schema.messageTemplates.name)),
  ]);

  const rules = [
    { key: "auto_sms_new_order", tplKey: "auto_sms_new_tpl", title: "Order Created / Confirmed", desc: "Send automatic SMS when a new order is created." },
    { key: "auto_sms_courier", tplKey: "auto_sms_courier_tpl", title: "Shifted to Courier (In Courier)", desc: "Send automatic SMS with COD amount and tracking info when dispatched." },
    { key: "auto_sms_delivered", tplKey: "auto_sms_delivered_tpl", title: "Order Delivered", desc: "Send thank-you / review SMS when courier marks order Delivered." },
  ];

  return (
    <>
      <h2>Marketing — Automation</h2>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <div className="card">
        <form action={saveAutomationSettings}>
          <table>
            <thead><tr><th>Trigger Event</th><th>Status</th><th>Template</th></tr></thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.key}>
                  <td>
                    <b>{r.title}</b><br />
                    <small style={{ color: "var(--muted)" }}>{r.desc}</small>
                  </td>
                  <td>
                    <select name={r.key} defaultValue={s[r.key] || "off"}>
                      <option value="off">Disabled</option>
                      <option value="on">Enabled</option>
                    </select>
                  </td>
                  <td>
                    <select name={r.tplKey} defaultValue={s[r.tplKey] || ""}>
                      <option value="">Default System Message</option>
                      {templates.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ marginTop: 12 }}>
            <button className="btn">Save Automation Rules</button>
          </div>
        </form>
      </div>
    </>
  );
}
