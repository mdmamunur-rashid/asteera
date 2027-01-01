/**
 * Fabric flow: cloth goes from the store through works (printing, embroidery, sewing…) to finished garments.
 * Pure rules only (no imports), so they can be checked on their own.
 */
export const STORE = "Store";
export const FINISH = "Finish";

export type Edge = [from: string, to: string];
export type FlowConfig = { edges: Edge[]; configured: string[] };

/** Per-piece cost so far, by what it was spent on: { Fabric: 70, Printing: 35, … }. */
export type Costs = Record<string, number>;

const DEFAULTS: Record<string, { from: string[]; to: string[] }> = {
  Printing: { from: [STORE, "Embroidery"], to: ["Embroidery", "Sewing"] },
  Embroidery: { from: [STORE, "Printing"], to: ["Printing", "Sewing"] },
  Sewing: { from: [STORE, "Printing", "Embroidery"], to: [FINISH] },
};

/** Saved ticks, plus the defaults for works nobody has set up yet. */
export function flowEdges(types: string[], cfg: FlowConfig): Edge[] {
  const done = new Set(cfg.configured);
  const out = new Map<string, Edge>();
  const add = (a: string, b: string) => out.set(`${a}>${b}`, [a, b]);
  for (const [a, b] of cfg.edges) add(a, b);
  for (const t of types) {
    if (done.has(t)) continue;
    const d = DEFAULTS[t] ?? { from: [STORE], to: [FINISH] };
    // A default link never overrides a work whose own ticks were saved.
    for (const a of d.from) if (!done.has(a)) add(a, t);
    for (const b of d.to) if (!done.has(b)) add(t, b);
  }
  return [...out.values()];
}

export const sourcesOf = (edges: Edge[], type: string) => edges.filter(([, b]) => b === type).map(([a]) => a);
export const nextOf = (edges: Edge[], type: string) => edges.filter(([a]) => a === type).map(([, b]) => b);

/** Weighted average cost per piece of several lots. */
export function averageCosts(lots: { qty: number; costs: Costs }[]): Costs {
  const total = lots.reduce((s, l) => s + l.qty, 0);
  const out: Costs = {};
  if (total <= 0) return out;
  for (const l of lots) for (const [k, v] of Object.entries(l.costs)) out[k] = (out[k] ?? 0) + (v * l.qty) / total;
  return out;
}

export const addCost = (costs: Costs, name: string, amount: number): Costs => ({ ...costs, [name]: (costs[name] ?? 0) + amount });
export const costTotal = (costs: Costs) => Object.values(costs).reduce((a, b) => a + b, 0);

/** One work on the flow. */
export type FlowWork = { id: number; type: string; sku: string; source: string; fabricId: number; gojPerPiece: number; qty: number };
/** Pieces that came back from a work. `finished` ones left the flow as garments. */
export type FlowLot = { workId: number; qty: number; finished: boolean };

export const poolKey = (node: string, sku: string) => `${node}|${sku.trim().toLowerCase()}`;

/** Pieces ready after each work and not yet taken by another, keyed by poolKey(work, sku). */
export function pools(works: FlowWork[], lots: FlowLot[], wasted: { type: string; sku: string; qty: number; fromStock: boolean }[]): Map<string, number> {
  const byId = new Map(works.map((w) => [w.id, w]));
  const out = new Map<string, number>();
  const add = (k: string, n: number) => out.set(k, Math.round(((out.get(k) ?? 0) + n) * 100) / 100);
  for (const l of lots) {
    const w = byId.get(l.workId);
    if (w && !l.finished) add(poolKey(w.type, w.sku), l.qty);
  }
  for (const w of works) if (w.source !== STORE) add(poolKey(w.source, w.sku), -w.qty);
  for (const x of wasted) if (!x.fromStock) add(poolKey(x.type, x.sku), -x.qty);
  return out;
}

/** Cloth taken by one production entry made before the flow: old batches and single works. */
export type LegacyUse = { fabricId: number; sku: string; type: string; goj: number; date: string };

/** Printing and sewing of the same pieces use the cloth once: per SKU the work that saw the most counts. */
export function legacyByFabric(uses: LegacyUse[]): Map<number, number> {
  const perType = new Map<string, number>();
  for (const u of uses) {
    const k = `${u.fabricId}|${u.sku.trim().toLowerCase()}|${u.type}`;
    perType.set(k, (perType.get(k) ?? 0) + u.goj);
  }
  const perSku = new Map<string, number>();
  for (const [k, goj] of perType) {
    const sku = k.slice(0, k.lastIndexOf("|"));
    perSku.set(sku, Math.max(perSku.get(sku) ?? 0, goj));
  }
  const out = new Map<number, number>();
  for (const [k, goj] of perSku) {
    const id = Number(k.split("|")[0]);
    out.set(id, (out.get(id) ?? 0) + goj);
  }
  return out;
}

/** What one fabric has in the store, from dated entries only. `until` keeps the entries dated before it. */
export function storeMoves(
  fabricId: number,
  data: {
    purchases: { fabricId: number; qty: number; date: string }[];
    works: (FlowWork & { date: string })[];
    legacyUses: LegacyUse[];
    waste: { fabricId: number; goj: number; date: string }[];
  },
  until = "9999-99-99",
): { bought: number; used: number; wasted: number; left: number } {
  const mine = (x: { fabricId: number; date: string }) => x.fabricId === fabricId && x.date < until;
  const r = (n: number) => Math.round(n * 1000) / 1000;
  const bought = data.purchases.filter(mine).reduce((s, p) => s + p.qty, 0);
  const wasted = data.waste.filter(mine).reduce((s, w) => s + w.goj, 0);
  const flow = data.works.filter((w) => w.source === STORE && mine(w)).reduce((s, w) => s + w.qty * w.gojPerPiece, 0);
  const used = flow + (legacyByFabric(data.legacyUses.filter(mine)).get(fabricId) ?? 0);
  return { bought: r(bought), used: r(used), wasted: r(wasted), left: r(bought - used - wasted) };
}
