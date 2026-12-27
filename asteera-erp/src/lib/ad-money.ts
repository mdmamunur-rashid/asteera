/** Facebook bills ad spend in dollars; revenue is in taka. ROAS needs the taka rate of a dollar. */
export const USD_RATE_KEY = "usd_rate";

export const usd = (v: number) => `$${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(v) || 0)}`;

/** Revenue over ad spend, both in taka; "—" when there is no spend in taka (no spend, or no rate). */
export const roas = (revenueTaka: number, spendTaka: number) => (spendTaka > 0 ? `${(revenueTaka / spendTaka).toFixed(2)}x` : "—");
