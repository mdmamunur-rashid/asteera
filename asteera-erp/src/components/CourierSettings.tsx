import ApiKeyField from "@/components/ApiKeyField";
import SettingsSection from "@/components/SettingsSection";
import {
  activateSteadfastAccount, addSteadfastAccount, removeSteadfastAccount, savePageSms, savePathaoAccount, saveSharedCourier, saveWebsiteKey,
} from "@/app/(app)/settings/courier-actions";
import { smsKeyKey, smsSenderKey, steadfastAccounts, webKeyKey } from "@/lib/courier-accounts";
import type { getBrandings } from "@/lib/settings";

type Brand = Awaited<ReturnType<typeof getBrandings>>[number];

const card = { border: "1px solid var(--line)", borderRadius: 10, padding: 12, marginBottom: 12 } as const;
const head = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 } as const;
const secretHint = (saved: unknown) => (saved ? "Saved — leave blank to keep" : "Not set");
const Badge = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => <span className={`badge ${ok ? "ok" : "warn"}`}>{children}</span>;

/** Courier, website-order and SMS settings, one section each, set up per page. */
export default function CourierSettings({ brands, cfg }: { brands: Brand[]; cfg: Record<string, string> }) {
  const hasLogin = (b: Brand) => Boolean(b.pathaoClientId && b.pathaoClientSecret && b.pathaoUsername && b.pathaoPassword);
  const accounts = steadfastAccounts(cfg);

  return (
    <>
      <SettingsSection icon="🚚" id="pathao" group="courier" order={3} title="Pathao accounts" desc="Store ID and login for each page" badge={<span className="badge">{brands.filter(hasLogin).length} of {brands.length} pages</span>}>
        {brands.map((b) => {
          const store = String(b.pathaoStoreId ?? "").trim();
          const dup = Boolean(store) && brands.some((o) => o.id !== b.id && String(o.pathaoStoreId ?? "").trim() === store);
          return (
            <details key={b.id} id={`pathao-${b.id}`} style={card}>
              <summary style={{ cursor: "pointer" }}>
                <b>{b.name}</b> <span className="badge">Store {store || "—"}</span>{" "}
                {dup && <span className="badge bad">Same Store ID as another page</span>}{" "}
                <Badge ok={hasLogin(b)}>{hasLogin(b) ? "Own login" : "Uses shared login"}</Badge>
              </summary>
            <form action={savePathaoAccount} className="form" style={{ marginTop: 10 }}>
              <input type="hidden" name="id" value={b.id} />
              <label>Store ID<input name="pathaoStoreId" defaultValue={b.pathaoStoreId ?? ""} /></label>
              <label>Client ID<input name="pathaoClientId" defaultValue={b.pathaoClientId ?? ""} autoComplete="off" /></label>
              <label>Client Secret<input name="pathaoClientSecret" type="password" autoComplete="new-password" placeholder={secretHint(b.pathaoClientSecret)} /></label>
              <label>Login Email<input name="pathaoUsername" defaultValue={b.pathaoUsername ?? ""} autoComplete="off" /></label>
              <label>Password<input name="pathaoPassword" type="password" autoComplete="new-password" placeholder={secretHint(b.pathaoPassword)} /></label>
              <button className="btn" style={{ gridColumn: "1 / -1", justifySelf: "start" }}>Save {b.name}</button>
            </form>
            </details>
          );
        })}
        <h4 style={{ margin: "16px 0 6px" }}>Shared by all pages</h4>
        <form action={saveSharedCourier} className="form">
          <label>Pathao Base URL<input name="pathao_base_url" defaultValue={cfg.pathao_base_url || "https://api-hermes.pathao.com"} /></label>
          <label>Webhook Secret<input name="pathao_webhook_secret" type="password" autoComplete="new-password" placeholder={secretHint(cfg.pathao_webhook_secret)} /></label>
          <label>Fallback Store ID<input name="pathao_store_id" defaultValue={cfg.pathao_store_id ?? ""} /></label>
          <label>Fallback Client ID<input name="pathao_client_id" defaultValue={cfg.pathao_client_id ?? ""} autoComplete="off" /></label>
          <label>Fallback Client Secret<input name="pathao_client_secret" type="password" autoComplete="new-password" placeholder={secretHint(cfg.pathao_client_secret)} /></label>
          <label>Fallback Login Email<input name="pathao_username" defaultValue={cfg.pathao_username ?? ""} autoComplete="off" /></label>
          <label>Fallback Password<input name="pathao_password" type="password" autoComplete="new-password" placeholder={secretHint(cfg.pathao_password)} /></label>
          <button className="btn" style={{ gridColumn: "1 / -1", justifySelf: "start" }}>Save shared Pathao settings</button>
        </form>
        <p style={{ fontSize: 12, color: "var(--muted)" }}>Webhook URL for Pathao &amp; Steadfast: <code>https://asteeraerp.com/api/webhooks/courier</code></p>
      </SettingsSection>

      <SettingsSection icon="📦" id="steadfast" group="courier" order={4} title="Steadfast accounts" desc="Several accounts per page; the active one sends the orders" badge={<span className="badge">{accounts.length} added</span>}>
        {brands.map((b) => (
          <details key={b.id} id={`steadfast-${b.id}`} style={card}>
            <summary style={{ cursor: "pointer", marginBottom: 6 }}>
              <b>{b.name}</b> <span className="badge">{accounts.filter((a) => a.brandId === b.id).length} account(s)</span>
            </summary>
            {accounts.filter((a) => a.brandId === b.id).map((a) => (
              <div key={a.id} style={{ ...head, borderTop: "1px solid var(--line)", paddingTop: 8 }}>
                <span>{a.label} <small style={{ color: "var(--muted)" }}>key …{a.apiKey.slice(-4)}</small> {a.active && <span className="badge ok">Active</span>}</span>
                <span style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  {!a.active && (
                    <form action={activateSteadfastAccount} style={{ margin: 0 }}>
                      <input type="hidden" name="accountId" value={a.id} />
                      <button className="btn secondary" style={{ padding: "4px 10px", fontSize: 12 }}>Use this</button>
                    </form>
                  )}
                  <form action={removeSteadfastAccount} style={{ margin: 0 }}>
                    <input type="hidden" name="accountId" value={a.id} />
                    <button className="link" style={{ fontSize: 12 }}>Remove</button>
                  </form>
                </span>
              </div>
            ))}
            <form action={addSteadfastAccount} className="form">
              <input type="hidden" name="brandId" value={b.id} />
              <label>Account name<input name="label" placeholder="e.g. Main" /></label>
              <label>API Key<input name="apiKey" type="password" autoComplete="new-password" required /></label>
              <label>Secret Key<input name="secretKey" type="password" autoComplete="new-password" required /></label>
              <button className="btn secondary" style={{ gridColumn: "1 / -1", justifySelf: "start" }}>+ Add account</button>
            </form>
          </details>
        ))}
        <h4 style={{ margin: "16px 0 6px" }}>Fallback account</h4>
        <form action={saveSharedCourier} className="form">
          <label>API Key<input name="steadfast_api_key" type="password" autoComplete="new-password" placeholder={secretHint(cfg.steadfast_api_key)} /></label>
          <label>Secret Key<input name="steadfast_secret_key" type="password" autoComplete="new-password" placeholder={secretHint(cfg.steadfast_secret_key)} /></label>
          <button className="btn" style={{ gridColumn: "1 / -1", justifySelf: "start" }}>Save fallback</button>
        </form>
      </SettingsSection>

      <SettingsSection icon="🌐" id="website-orders" group="web" order={8} title="Website orders" desc="One API key for each page's website">
        <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 0 }}>
          Press <b>Generate</b>, then <b>Save</b>, then <b>Copy</b> the key into that website as <code>ASTEERA_ERP_API_KEY</code>.
          Orders sent with a page&apos;s key are filed under that page. Once any key is saved, a website without a valid key is rejected.
          Address: <code>https://asteeraerp.com/api/orders/website</code>
        </p>
        {[...brands.map((b) => ({ id: b.id, name: b.name, value: cfg[webKeyKey(b.id)] ?? "" })), { id: 0, name: "Shared key (any page)", value: cfg.website_api_key ?? "" }].map((p) => (
          <form key={p.id} action={saveWebsiteKey} style={card}>
            <input type="hidden" name="id" value={p.id} />
            <div style={head}><b>{p.name}</b><Badge ok={Boolean(p.value)}>{p.value ? "Key set" : "No key"}</Badge></div>
            <ApiKeyField key={p.value} name="key" initial={p.value} />
            <button className="btn" style={{ marginTop: 8 }}>Save</button>
          </form>
        ))}
      </SettingsSection>

      <SettingsSection icon="💬" id="sms" group="web" order={9} title="SMS" desc="Shipping message sent on courier dispatch" badge={<Badge ok={cfg.sms_enabled !== "false"}>{cfg.sms_enabled === "false" ? "Off" : "On"}</Badge>}>
        <form action={saveSharedCourier} className="form" style={card}>
          <label>Send SMS on dispatch
            <select name="sms_enabled" defaultValue={cfg.sms_enabled ?? "true"}>
              <option value="true">Enabled</option>
              <option value="false">Disabled</option>
            </select>
          </label>
          <label>Shared Automas API Key<input name="sms_api_key" type="password" autoComplete="new-password" placeholder={secretHint(cfg.sms_api_key)} /></label>
          <label>Shared Sender ID<input name="sms_sender" defaultValue={cfg.sms_sender ?? "8809617171817"} /></label>
          <button className="btn" style={{ gridColumn: "1 / -1", justifySelf: "start" }}>Save shared SMS settings</button>
        </form>
        {brands.map((b) => (
          <details key={b.id} id={`sms-${b.id}`} style={card}>
            <summary style={{ cursor: "pointer" }}><b>{b.name}</b> <Badge ok={Boolean(cfg[smsKeyKey(b.id)])}>{cfg[smsKeyKey(b.id)] ? "Own key" : "Uses shared key"}</Badge></summary>
          <form action={savePageSms} className="form" style={{ marginTop: 10 }}>
            <input type="hidden" name="id" value={b.id} />
            <label>Own API Key<input name="key" type="password" autoComplete="new-password" placeholder={secretHint(cfg[smsKeyKey(b.id)])} /></label>
            <label>Own Sender ID<input name="sender" defaultValue={cfg[smsSenderKey(b.id)] ?? ""} placeholder="Blank = shared sender" /></label>
            {cfg[smsKeyKey(b.id)] && <label><span><input type="checkbox" name="clear" /> Remove own key</span></label>}
            <button className="btn" style={{ gridColumn: "1 / -1", justifySelf: "start" }}>Save {b.name}</button>
          </form>
          </details>
        ))}
      </SettingsSection>
    </>
  );
}
