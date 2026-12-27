/** Facebook bills ad spend in dollars; revenue is in taka. ROAS needs the taka rate of a dollar. */
export const USD_RATE_KEY = "usd_rate";

export const usd = (v: number) => `$${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(v) || 0)}`;

/** Revenue (৳) over ad spend ($) turned into taka; "—" until there is both a spend and a rate. */
export const roas = (revenueTaka: number, spendUsd: number, rate: number) =>
  spendUsd > 0 && rate > 0 ? `${(revenueTaka / (spendUsd * rate)).toFixed(2)}x` : "—";
