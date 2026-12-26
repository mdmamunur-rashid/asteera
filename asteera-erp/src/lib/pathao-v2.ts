import { getBrandByName, getBrandings, getSettingsMap, setSetting } from "./settings";

/**
 * Pathao API v2 (optional). Per merchant page the owner pastes a v2 key in Settings. Two kinds are accepted:
 *  - a permanent API key (what the merchant panel shows): sent as it is;
 *  - a refresh token (Pathao's API document): the API token lasts 1 hour and every refresh returns a NEW refresh token
 *    while the old one stops working, so the new one is saved straight away.
 * Without a v2 key everything keeps using v1.
 */
export const V2_HOST_KEY = "pathao_v2_host";
export const V2_DEFAULT_HOST = "https://courier-api.pathao.com"; // live host from the Pathao v2 docs (sandbox: courier-api-sandbox.pathao.com)
const hostOf = (cfg: Record<string, string>) => (cfg[V2_HOST_KEY] || V2_DEFAULT_HOST).trim().replace(/\/+$/, "");
export const v2RefreshKey = (brandId: number) => `pathao_v2_refresh_${brandId}`;
const v2AccessKey = (brandId: number) => `pathao_v2_access_${brandId}`;

export type V2Result = { ok: boolean; status: number; json: Record<string, any>; message: string; storeId: number }; // eslint-disable-line @typescript-eslint/no-explicit-any

const inflight = new Map<number, Promise<string | { error: string }>>();

async function freshToken(brandId: number, host: string, refresh: string): Promise<string | { error: string }> {
  try {
    const res = await fetch(`${host}/v2/refresh-token`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refresh }), signal: AbortSignal.timeout(20_000),
    });
    type Tokens = { api_token?: string; refresh_token?: string; expires_in?: number; message?: string; data?: Tokens };
    const body = (await res.json().catch(() => ({}))) as Tokens;
    const j = body.data?.api_token ? body.data : body;
    // Not a refresh token: it may be a permanent API key. Try it on a read-only call (403 = valid, but no "View stores").
    if (!res.ok && (res.status === 400 || res.status === 401)) {
      const probe = await fetch(`${host}/v2/stores`, { headers: { Authorization: `Bearer ${refresh}` }, signal: AbortSignal.timeout(20_000) });
      if (probe.ok || probe.status === 403) {
        await setSetting(v2AccessKey(brandId), JSON.stringify({ t: refresh, exp: Date.now() + 24 * 3600_000 }));
        return refresh;
      }
    }
    // The length (never the token) helps spot a cut-off or wrong value.
    if (!res.ok || !j.api_token) return { error: `Pathao v2 refresh failed (${res.status}): ${body.message ?? "check the refresh token in Settings"} [${host}, sent a saved value of ${refresh.length} characters]` };
    // The old refresh token is dead now: persist the new one before anything else.
    if (j.refresh_token) await setSetting(v2RefreshKey(brandId), j.refresh_token);
    await setSetting(v2AccessKey(brandId), JSON.stringify({ t: j.api_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 }));
    return j.api_token;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Pathao v2 refresh failed" };
  }
}

async function getToken(brandId: number, host: string, cfg: Record<string, string>): Promise<string | { error: string }> {
  try {
    const a = JSON.parse(cfg[v2AccessKey(brandId)] || "null") as { t?: string; exp?: number } | null;
    if (a?.t && Number(a.exp) - 60_000 > Date.now()) return a.t;
  } catch { /* fall through to refresh */ }
  const refresh = (cfg[v2RefreshKey(brandId)] || "").trim();
  if (!refresh) return { error: "No Pathao v2 refresh token saved for this page." };
  let p = inflight.get(brandId);
  if (!p) { p = freshToken(brandId, host, refresh).finally(() => inflight.delete(brandId)); inflight.set(brandId, p); }
  return p;
}

// A rejected token must not cut the page off from Pathao: it uses v1 for a while, then v2 is tried again.
// Keyed by the token too, so pasting a new one is tried at once.
const rejected = new Map<string, { until: number; message: string }>();

/** Why this page's saved v2 token is not being used, or "" when it works or there is none. */
export async function v2Problem(pageName: string): Promise<string> {
  const cfg = await getSettingsMap();
  const brand = await getBrandByName(pageName);
  const refresh = (cfg[v2RefreshKey(brand.id)] || "").trim();
  if (!refresh) return "";
  const key = `${brand.id}|${refresh}`;
  const hit = rejected.get(key);
  if (hit && hit.until > Date.now()) return hit.message;
  const token = await getToken(brand.id, hostOf(cfg), cfg);
  if (typeof token === "string") return "";
  rejected.set(key, { until: Date.now() + 10 * 60_000, message: token.error });
  return token.error;
}

/** True when this page has a v2 refresh token that Pathao accepts. */
export async function hasV2(pageName: string): Promise<boolean> {
  const cfg = await getSettingsMap();
  const brand = await getBrandByName(pageName);
  if (!(cfg[v2RefreshKey(brand.id)] || "").trim()) return false;
  return !(await v2Problem(pageName));
}

export async function pathaoV2Request(pageName: string, method: "GET" | "POST", path: string, body?: unknown | ((storeId: number) => unknown)): Promise<V2Result> {
  const cfg = await getSettingsMap();
  const brand = await getBrandByName(pageName);
  const host = hostOf(cfg);
  const storeId = Number(brand.pathaoStoreId || cfg.pathao_store_id || process.env.PATHAO_STORE_ID || 0);
  const fail = (message: string): V2Result => ({ ok: false, status: 0, json: {}, message, storeId });
  if (!host) return fail("Pathao v2 host is not set in Settings.");
  for (let attempt = 0; attempt < 2; attempt++) {
    const cur = attempt === 0 ? cfg : await getSettingsMap();
    const token = await getToken(brand.id, host, cur);
    if (typeof token !== "string") return fail(token.error);
    try {
      const res = await fetch(`${host}${path}`, {
        method,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: body === undefined ? undefined : JSON.stringify(typeof body === "function" ? (body as (id: number) => unknown)(storeId) : body),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.status === 401 && attempt === 0) { await setSetting(v2AccessKey(brand.id), ""); continue; }
      const json = (await res.json().catch(() => ({}))) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      return { ok: res.ok, status: res.status, json, message: String(json.message ?? (res.ok ? "ok" : `Pathao v2 error (${res.status})`)), storeId };
    } catch (e) {
      return fail(e instanceof Error ? e.message : "Pathao v2 request failed");
    }
  }
  return fail("Pathao v2 rejected the token.");
}

export async function listBrandsForV2() {
  const cfg = await getSettingsMap();
  const brands = await getBrandings();
  return { host: cfg[V2_HOST_KEY] || "", brands: brands.map((b) => ({ id: b.id, name: b.name, hasToken: Boolean((cfg[v2RefreshKey(b.id)] || "").trim()) })) };
}
