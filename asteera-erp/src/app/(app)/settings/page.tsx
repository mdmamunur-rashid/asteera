import { redirect } from "next/navigation";
import { canAccess, requireSession } from "@/lib/auth";
import { getBrandings, getSettingsMap } from "@/lib/settings";
import IntegrationDocsCard from "@/components/IntegrationDocsCard";
import LogoUrlInput from "@/components/LogoUrlInput";
import { PATHAO_EVENTS, SAME_AS_PATHAO, WEBHOOK_LOG_KEY, parseOffEvents, parseStatusMap, parseWebhookLog, webhookMapKey, webhookOffKey } from "@/lib/pathao-webhook";
import { ORDER_STATUSES, PATHAO_STAGE_STATUS } from "@/lib/util";
import SignatureInput from "@/components/SignatureInput";
import { V2_DEFAULT_HOST, V2_HOST_KEY, v2RefreshKey } from "@/lib/pathao-v2";
import PathaoV2Test from "@/components/PathaoV2Test";
import PathaoCheck from "@/components/PathaoCheck";
import SettingsSection from "@/components/SettingsSection";
import CourierSettings from "@/components/CourierSettings";
import SettingsNav from "@/components/SettingsNav";
import { smsKeyKey, webKeyKey } from "@/lib/courier-accounts";
import {
  deleteAllOrderData, freshStart, deleteBranding, makeStandalone, reconnectSheets, resetStockLedgerSuppliers, runSheetSync,
  saveBranding, saveSheetConfig, saveSignature, savePathaoV2, saveWebhookEvents, setDefaultBrand,
} from "./actions";

export const dynamic = "force-dynamic";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const [s, { error, ok }, brands, cfg] = await Promise.all([
    requireSession(), searchParams, getBrandings(), getSettingsMap(),
  ]);
  if (!canAccess(s, "settings")) redirect("/");

  const standalone = cfg.standalone_mode === "true";
  const webhookLog = parseWebhookLog(cfg[WEBHOOK_LOG_KEY]);

  // What is missing or looks wrong, shown as shortcuts at the top.
  const todo: { id: string; label: string }[] = [];
  const stores = brands.map((b) => String(b.pathaoStoreId ?? "").trim()).filter(Boolean);
  if (new Set(stores).size < stores.length) todo.push({ id: "pathao", label: "Two pages share a Pathao Store ID" });
  for (const b of brands) {
    if (!(b.pathaoClientId && b.pathaoClientSecret && b.pathaoUsername && b.pathaoPassword)) todo.push({ id: "pathao", label: `${b.name}: no own Pathao login` });
  }
  if (!(cfg.website_api_key || process.env.WEBSITE_API_KEY) && !brands.some((b) => cfg[webKeyKey(b.id)])) {
    todo.push({ id: "website-orders", label: "No website key: anyone can send orders" });
  }
  if (cfg.sms_enabled !== "false" && !(cfg.sms_api_key || process.env.SMS_API_KEY) && !brands.some((b) => cfg[smsKeyKey(b.id)])) {
    todo.push({ id: "sms", label: "SMS is on but has no API key" });
  }

  return (
    <>
      <h2>Settings</h2>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <SettingsNav todo={todo}>

      {/* 1. Google Sheets Sync & Standalone Disconnect */}
      <SettingsSection icon="📊" tone={standalone ? "ok" : "warn"} id="sheets" group="system" order={11} title="Google Sheets Sync & Standalone Mode" desc="Connect or disconnect Google Sheets" badge={<span className={`badge ${standalone ? "ok" : "warn"}`}>{standalone ? "Standalone" : "Sheets connected"}</span>}>
        {standalone ? (
          <>
            <p><span className="badge ok">Standalone Mode Active</span> Google Sheets are disconnected. The ERP runs 100% independently on Supabase PostgreSQL.</p>
            <form action={reconnectSheets}><button className="btn secondary">Re-enable Sheet Sync</button></form>
          </>
        ) : (
          <>
            <p>Sync existing data from your Google Sheets, then click <b>Make Standalone (Disconnect Sheets)</b> once setup is complete.</p>
            <form action={saveSheetConfig} className="form" style={{ marginBottom: 12 }}>
              <label>Inventory Sheet ID<input name="inv_sheet_id" defaultValue={cfg.inv_sheet_id ?? ""} /></label>
              <label>Order Sheet ID<input name="order_sheet_id" defaultValue={cfg.order_sheet_id ?? ""} /></label>
              <label>Production Sheet ID<input name="prod_sheet_id" defaultValue={cfg.prod_sheet_id ?? ""} /></label>
              <button className="btn secondary">Save Sheet IDs</button>
            </form>
            <div className="toolbar">
              <form action={runSheetSync}><button className="btn">Sync Now from Google Sheets</button></form>
              <form action={makeStandalone}><button className="btn danger">Make Standalone (Disconnect Sheets)</button></form>
            </div>
          </>
        )}
      </SettingsSection>

      <SettingsSection icon="⚠️" tone="danger" id="danger" group="system" order={12} title="Danger Zone" desc="Fresh start, delete all order data, or reset stock, ledger and suppliers">
        <h4 style={{ color: "#b91c1c", margin: "0 0 6px" }}>Fresh start: make every figure zero (admin only)</h4>
        <p style={{ fontSize: 13 }}>
          Permanently deletes all <b>orders and sales, product and fabric purchases, production, supplier ledger entries and payments,
          salaries, advances, attendance, expenses, campaigns and cash transactions</b>, sets cash balances to 0 and disconnects Google Sheets.
          Kept: products and prices, SKU Fabric Need, suppliers, fabric names, employees, piece rates, users, pages and all settings.
          <b> This cannot be undone. Back up the database first.</b>
        </p>
        <form action={freshStart} className="form">
          <label>Type <code>FRESH START</code> to confirm
            <input name="confirm" autoComplete="off" placeholder="FRESH START" />
          </label>
          <button className="btn danger">Delete All Entries</button>
        </form>

        <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "16px 0" }} />

        <p style={{ fontSize: 13 }}>
          Permanently deletes <b>every order</b>, order line, return record and courier issue, and disconnects Google Sheets
          (clears the Sheet IDs). Products, stock purchases, expenses and settings are kept. <b>This cannot be undone.</b>
        </p>
        <form action={deleteAllOrderData} className="form">
          <label>Type <code>DELETE ALL ORDERS</code> to confirm
            <input name="confirm" autoComplete="off" placeholder="DELETE ALL ORDERS" />
          </label>
          <button className="btn danger">Delete All Orders &amp; Disconnect Sheets</button>
        </form>

        <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "16px 0" }} />

        <h4 style={{ color: "#b91c1c", margin: "0 0 6px" }}>Reset Stock, Production, Ledger &amp; Suppliers (Fresh Start)</h4>
        <p style={{ fontSize: 13 }}>
          Permanently deletes all <b>purchase orders, stock purchase lines, fabrics &amp; fabric purchases, production batches, supplier ledgers, supplier payments, and suppliers</b>.
          Product SKUs/images, brands, Pathao credentials, users, and settings are kept. <b>This cannot be undone.</b>
        </p>
        <form action={resetStockLedgerSuppliers} className="form">
          <label>Type <code>RESET STOCK AND LEDGER</code> to confirm
            <input name="confirm" autoComplete="off" placeholder="RESET STOCK AND LEDGER" />
          </label>
          <button className="btn danger">Delete All Stock, Ledger &amp; Suppliers</button>
        </form>
      </SettingsSection>

      {/* 2. Brandings & Logo Selection */}
      <SettingsSection icon="🏷️" id="pages" group="business" order={1} title="Pages, Logos & Brandings" desc="Add pages, addresses and logos" badge={<span className="badge">{brands.length} {brands.length === 1 ? "page" : "pages"}</span>}>
        <form action={saveBranding} className="form" style={{ marginBottom: 18, paddingBottom: 14, borderBottom: "1px solid var(--line)" }}>
          <label>New Page / Brand Name<input name="name" placeholder="e.g. Asteera" required /></label>
          <label>Phone<input name="phone" placeholder="018..." /></label>
          <label>Address<input name="address" placeholder="Dhaka..." /></label>
          <label style={{ gridColumn: "1 / -1" }}>Logo (URL or Upload)
            <LogoUrlInput name="logoUrl" placeholder="https://... or click Upload Logo" />
          </label>
          <div style={{ gridColumn: "1 / -1" }}>
            <button className="btn">+ Add Page / Brand</button>
          </div>
        </form>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {brands.map((b) => (
            <div
              key={b.id}
              style={{
                border: b.isDefault === 1 ? "1.5px solid var(--primary)" : "1px solid var(--line)",
                borderRadius: 10,
                padding: 12,
                background: b.isDefault === 1 ? "var(--surface-subtle)" : "#fff",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  {b.logoUrl ? (
                    <img src={b.logoUrl} alt={b.name} style={{ maxHeight: 44, maxWidth: 130, objectFit: "contain", background: "#fff", padding: 3, borderRadius: 6, border: "1px solid var(--line)" }} />
                  ) : (
                    <span className="badge">No Logo</span>
                  )}
                  <div>
                    <b style={{ fontSize: 15 }}>{b.name}</b>
                    {b.isDefault === 1 && <span className="badge ok" style={{ marginLeft: 8 }}>Active Default</span>}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  {b.isDefault !== 1 && (
                    <form action={setDefaultBrand} style={{ margin: 0 }}>
                      <input type="hidden" name="id" value={b.id} />
                      <button className="btn secondary" style={{ padding: "4px 10px", fontSize: 12 }}>Use as Default</button>
                    </form>
                  )}
                  {b.isDefault !== 1 && (
                    <form action={deleteBranding} style={{ margin: 0 }}>
                      <input type="hidden" name="id" value={b.id} />
                      <button className="link" style={{ fontSize: 12 }}>Delete</button>
                    </form>
                  )}
                </div>
              </div>

              <form action={saveBranding} className="form" style={{ gap: 8 }}>
                <input type="hidden" name="id" value={b.id} />
                <label>Page / Brand Name
                  <input name="name" defaultValue={b.name} required />
                </label>
                <label>Phone
                  <input name="phone" defaultValue={b.phone} placeholder="018..." />
                </label>
                <label style={{ gridColumn: "1 / -1" }}>Address
                  <input name="address" defaultValue={b.address ?? ""} placeholder="Full page / invoice address" />
                </label>
                <label style={{ gridColumn: "1 / -1" }}>Logo (URL or Upload)
                  <LogoUrlInput name="logoUrl" initialUrl={b.logoUrl ?? ""} />
                </label>
                <div style={{ gridColumn: "1 / -1", display: "flex", justifyContent: "flex-end", marginTop: 2 }}>
                  <button className="btn">Save {b.name} Info &amp; Logo</button>
                </div>
              </form>
            </div>
          ))}
        </div>
      </SettingsSection>

      {/* 3. Invoice Authorized Signature */}
      <SettingsSection icon="✍️" id="signature" group="business" order={2} title="Invoice Authorized Signature" desc="Signature image printed on invoices" badge={<span className={`badge ${cfg.authorized_signature_url ? "ok" : ""}`}>{cfg.authorized_signature_url ? "Set" : "Not set"}</span>}>
        <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 0 }}>
          Upload or paste a signature image for invoices. Leave blank to keep the signature line empty for manual signing.
        </p>
        <form action={saveSignature}>
          <SignatureInput initialUrl={cfg.authorized_signature_url ?? ""} />
          <button className="btn" style={{ marginTop: 10 }}>Save Signature</button>
        </form>
      </SettingsSection>

      {/* 4. Courier, website-order and SMS accounts, per page */}
      <CourierSettings brands={brands} cfg={cfg} />

      <SettingsSection id="pathao-check" icon="🔍" group="courier" order={7} title="Check a Pathao consignment" desc="Paste a consignment ID to see what Pathao returns (read-only)">
        <PathaoCheck pages={brands.map((b) => b.name)} />
      </SettingsSection>

      {/* 4b. Pathao webhook: which events update order status, per merchant */}
      <SettingsSection icon="⚡" id="pathao-v2" group="courier" order={5} title="Pathao API v2 (optional)" desc="Faster status sync (1000 orders per call) and delivery price by address" badge={<span className={`badge ${brands.some((b) => cfg[v2RefreshKey(b.id)]) ? "ok" : ""}`}>{brands.filter((b) => cfg[v2RefreshKey(b.id)]).length} of {brands.length} pages on v2</span>}>
        <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 0 }}>
          Create a v2 key in the Pathao merchant panel for each page and paste the <b>API key</b> (or refresh token) here. The host is already filled with Pathao&apos;s live v2 host.
          Pages without a key keep using v1.
        </p>
        <form action={savePathaoV2} className="form">
          <label style={{ gridColumn: "1 / -1", maxWidth: 420 }}>v2 host<input name="v2_host" defaultValue={cfg[V2_HOST_KEY] || V2_DEFAULT_HOST} placeholder={V2_DEFAULT_HOST} /></label>
          {brands.map((b) => (
            <div key={b.id} style={{ gridColumn: "1 / -1", display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <b style={{ flex: "0 0 180px" }}>{b.name}</b>
              <input style={{ flex: "1 1 220px", minWidth: 0 }} name={`rt_${b.id}`} type="password" autoComplete="new-password" placeholder={cfg[v2RefreshKey(b.id)] ? "Saved — paste a new key to replace" : "API key or refresh token"} />
              <label style={{ fontSize: 12, flexDirection: "row", alignItems: "center" }}><input type="checkbox" name={`clear_${b.id}`} style={{ width: "auto" }} /> remove</label>
              <PathaoV2Test page={b.name} saved={Boolean(cfg[v2RefreshKey(b.id)])} />
            </div>
          ))}
          <button className="btn" style={{ gridColumn: "1 / -1", justifySelf: "start" }}>Save v2 settings</button>
        </form>
      </SettingsSection>

      <SettingsSection id="pathao-webhook" icon="🔔" tone="warn" group="courier" order={6} title="Pathao Webhook — Order Status Handling" desc="Choose which Pathao events update order status, per merchant" badge={<span className="badge">{brands.length} {brands.length === 1 ? "merchant" : "merchants"}</span>}>
        <div style={{ background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 8, padding: "10px 12px", fontSize: 13, color: "#7c2d12", marginBottom: 12, lineHeight: 1.55 }}>
          <b>How to use:</b> open a merchant below → tick <b>Use</b> for each Pathao event that should change an order → choose the
          <b> order status</b> it sets (e.g. Picked → In Courier) → click <b>Save</b>.
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            <li>Unticked events are received but ignored.</li>
            <li>Delivered, Partial Delivery, Returned and Cancelled orders are never changed back by a later event.</li>
            <li>The merchant is detected from the Pathao Store ID in the event (or the order&apos;s page).</li>
            <li>Register the webhook in Pathao with every event except &quot;Payment Invoice&quot;.</li>
          </ul>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {brands.map((b) => {
            const off = parseOffEvents(cfg[webhookOffKey(b.id)]);
            const map = parseStatusMap(cfg[webhookMapKey(b.id)]);
            const onCount = PATHAO_EVENTS.filter((e) => !off.has(e.event)).length;
            const customCount = PATHAO_EVENTS.filter((e) => map[e.event]).length;
            const sid = String(b.pathaoStoreId ?? "").trim();
            const dupStore = Boolean(sid) && brands.some((o) => o.id !== b.id && String(o.pathaoStoreId ?? "").trim() === sid);
            return (
              /* name= makes the <details> exclusive: opening one closes the others */
              <details key={b.id} name="wh-merchant" style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px" }}>
                <summary style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <b>{b.name}</b>
                  <span className="badge">Store {sid || "—"}</span>
                  {dupStore && <span className="badge bad" title="Another merchant has the same Pathao Store ID, so webhook events cannot tell them apart">Duplicate Store ID</span>}
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>
                    {onCount} of {PATHAO_EVENTS.length} events on{customCount > 0 ? ` · ${customCount} custom status` : " · default statuses"}
                  </span>
                </summary>
              <form action={saveWebhookEvents} style={{ marginTop: 10 }}>
                <input type="hidden" name="id" value={b.id} />
                <table style={{ margin: "0 0 10px", fontSize: 13, width: "100%" }}>
                  <thead>
                    <tr><th>Use</th><th>When Pathao reports…</th><th>Set order status to</th></tr>
                  </thead>
                  <tbody>
                    {PATHAO_EVENTS.map((e) => (
                      <tr key={e.event}>
                        <td><input type="checkbox" name={`ev_${e.event}`} defaultChecked={!off.has(e.event)} aria-label={`Use ${e.label}`} /></td>
                        <td>{e.label}</td>
                        <td>
                          <select name={`st_${e.event}`} defaultValue={map[e.event] ?? e.status} style={{ padding: "3px 6px", width: "100%", minWidth: 0, maxWidth: 320 }}>
                            {ORDER_STATUSES.map((st) => (
                              <option key={st} value={st}>{st}{st === e.status ? " (default)" : ""}</option>
                            ))}
                            <option value={SAME_AS_PATHAO}>Same as Pathao status ({PATHAO_STAGE_STATUS[e.event]})</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button className="btn">Save {b.name}</button>
              </form>
              </details>
            );
          })}
        </div>

        <h4 style={{ margin: "16px 0 6px" }}>Last webhook events received</h4>
        {webhookLog.length === 0 ? (
          <p style={{ fontSize: 13, color: "var(--muted)", margin: 0 }}>Nothing received yet.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead><tr><th>Time</th><th>Event</th><th>Consignment</th><th>Invoice</th><th>Merchant</th><th>Result</th></tr></thead>
              <tbody>
                {webhookLog.map((l, i) => (
                  <tr key={i}>
                    <td>{new Date(l.t).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })}</td>
                    <td>{l.event}</td><td>{l.consignment}</td><td>{l.invoice}</td><td>{l.merchant}</td><td>{l.result}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SettingsSection>

      {/* 5. API & Integration Documentation */}
      <SettingsSection icon="📘" id="api-docs" group="web" order={10} title="API & Integration Documentation" desc="Website orders API and webhook payload examples">
          <IntegrationDocsCard hasApiKey={Boolean((cfg.website_api_key || process.env.WEBSITE_API_KEY || "").trim()) || brands.some((b) => cfg[webKeyKey(b.id)])} />
      </SettingsSection>
      </SettingsNav>
    </>
  );
}
