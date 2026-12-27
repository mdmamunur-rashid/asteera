/**
 * Where the purchased fabric is now. The same cloth passes through printing, sewing, embroidery…, so work entries are
 * never just added up: each piece is counted once, at the place it is now, and
 *   purchased = in store + at each work + between works + made into garments.
 * No imports, so it can be checked on its own.
 */

/** One production entry. A batch covers printing and sewing of the same pieces; a single work covers one work. */
export type Entry = {
  sku: string; fabricId: number; goj: number; qty: number;
  /** The works whose running total this entry belongs to. */
  types: string[];
  /** Where the pieces are still being worked on, "" when nothing is open. */
  openAt: string;
  /** Sewing of these pieces is finished. */
  sewn: boolean;
};

export type Moved = { sku: string; fabricId: number; goj: number; qty: number };

export type SkuBalance = {
  sku: string; gpp: number; issued: number; at: Record<string, number>; between: number; made: number; sold: number; returned: number; soldInPeriod: number;
};

export type FabricBalance = {
  fabricId: number; purchased: number; store: number; at: Record<string, number>; between: number; made: number;
  sold: number; returned: number; soldInPeriod: number; ready: number; skus: SkuBalance[];
};

export function fabricBalance(
  fabricIds: number[],
  purchased: Map<number, number>,
  entries: Entry[],
  sold: Moved[],
  returned: Moved[],
  soldInPeriod: Moved[],
  workOrder: string[],
): FabricBalance[] {
  type Group = { sku: string; fabricId: number; totals: Map<string, number>; gojTotals: Map<string, number>; open: Map<string, number>; sewn: number; sews: boolean };
  const groups = new Map<string, Group>();
  const keyOf = (fabricId: number, sku: string) => `${fabricId}|${sku.toLowerCase()}`;
  const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);
  const groupOf = (fabricId: number, sku: string) => {
    const k = keyOf(fabricId, sku);
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { sku, fabricId, totals: new Map(), gojTotals: new Map(), open: new Map(), sewn: 0, sews: false }));
    return g;
  };

  for (const e of entries) {
    const g = groupOf(e.fabricId, e.sku);
    for (const t of e.types) { add(g.totals, t, e.qty); add(g.gojTotals, t, e.qty * e.goj); }
    if (e.types.includes("Sewing")) g.sews = true;
    if (e.openAt) add(g.open, e.openAt, e.qty);
    else if (e.sewn) g.sewn += e.qty;
  }

  const moved = (list: Moved[]) => {
    const m = new Map<string, { qty: number; goj: number }>();
    for (const x of list) {
      groupOf(x.fabricId, x.sku);
      const k = keyOf(x.fabricId, x.sku), cur = m.get(k) ?? { qty: 0, goj: 0 };
      m.set(k, { qty: cur.qty + x.qty, goj: cur.goj + x.qty * x.goj });
    }
    return m;
  };
  const soldMap = moved(sold), returnedMap = moved(returned), periodMap = moved(soldInPeriod);

  const out: FabricBalance[] = fabricIds.map((fabricId) => ({
    fabricId, purchased: purchased.get(fabricId) ?? 0, store: 0, at: {}, between: 0, made: 0, sold: 0, returned: 0, soldInPeriod: 0, ready: 0, skus: [],
  }));
  const byFabric = new Map(out.map((f) => [f.fabricId, f]));

  for (const [k, g] of groups) {
    const f = byFabric.get(g.fabricId);
    if (!f) continue;
    // Pieces that left the store: the work that saw the most of them.
    let issued = 0, issuedGoj = 0;
    for (const [t, n] of g.totals) if (n > issued) { issued = n; issuedGoj = g.gojTotals.get(t) ?? 0; }
    const s = soldMap.get(k), r = returnedMap.get(k), p = periodMap.get(k);
    const gpp = issued > 0 ? issuedGoj / issued : (s?.qty ? s.goj / s.qty : r?.qty ? r.goj / r.qty : p?.qty ? p.goj / p.qty : 0);

    let left = issued;
    const take = (n: number) => { const x = Math.max(0, Math.min(n, left)); left -= x; return x; };
    const at: Record<string, number> = {};
    for (const t of [...new Set([...workOrder, ...g.open.keys()])]) {
      const n = take(g.open.get(t) ?? 0);
      if (n > 0) at[t] = n;
    }
    // A product that is never sewn is finished once its works are done.
    const made = take(g.sews ? g.sewn : left);
    const between = left;

    f.skus.push({ sku: g.sku, gpp, issued, at, between, made, sold: s?.qty ?? 0, returned: r?.qty ?? 0, soldInPeriod: p?.qty ?? 0 });
    for (const [t, n] of Object.entries(at)) f.at[t] = (f.at[t] ?? 0) + n * gpp;
    f.between += between * gpp;
    f.made += made * gpp;
    f.sold += s?.goj ?? 0;
    f.returned += r?.goj ?? 0;
    f.soldInPeriod += p?.goj ?? 0;
  }

  for (const f of out) {
    f.store = f.purchased - f.made - f.between - Object.values(f.at).reduce((a, b) => a + b, 0);
    f.ready = f.made - f.sold + f.returned;
    f.skus.sort((a, b) => a.sku.localeCompare(b.sku));
  }
  return out;
}
