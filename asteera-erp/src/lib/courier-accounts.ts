/** Per-page courier, website and SMS credentials, kept in the settings table (no schema change). */
export const STEADFAST_ACCOUNTS_KEY = "steadfast_accounts";
export const webKeyKey = (brandId: number) => `website_key_${brandId}`;
export const smsKeyKey = (brandId: number) => `sms_key_${brandId}`;
export const smsSenderKey = (brandId: number) => `sms_sender_${brandId}`;

export type SteadfastAccount = { id: string; brandId: number; label: string; apiKey: string; secretKey: string; active: boolean };

export function steadfastAccounts(cfg: Record<string, string>): SteadfastAccount[] {
  try {
    const list = JSON.parse(cfg[STEADFAST_ACCOUNTS_KEY] || "[]");
    return Array.isArray(list) ? (list as SteadfastAccount[]) : [];
  } catch {
    return [];
  }
}

/** The account a page sends with; undefined means "use the default keys". */
export const activeSteadfast = (cfg: Record<string, string>, brandId: number) =>
  steadfastAccounts(cfg).find((a) => a.brandId === brandId && a.active);
