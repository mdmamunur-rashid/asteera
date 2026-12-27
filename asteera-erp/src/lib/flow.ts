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
export function pools(works: FlowWork[], lots: FlowLot[]): Map<string, number> {
  const byId = new Map(works.map((w) => [w.id, w]));
  const out = new Map<string, number>();
  const add = (k: string, n: number) => out.set(k, Math.round(((out.get(k) ?? 0) + n) * 100) / 100);
  for (const l of lots) {
    const w = byId.get(l.workId);
    if (w && !l.finished) add(poolKey(w.type, w.sku), l.qty);
  }
  for (const w of works) if (w.source !== STORE) add(poolKey(w.source, w.sku), -w.qty);
  return out;
}

/** A counted balance: cloth bought and taken after the count moves it up and down. */
export type FabricCount = { fabricId: number; date: string; goj: number; afterPurchaseId: number; afterWorkId: number };

export function storeGoj(fabricId: number, purchases: { id: number; fabricId: number; qty: number }[], works: FlowWork[], count?: FabricCount): number {
  const bought = purchases.filter((p) => p.fabricId === fabricId && p.id > (count?.afterPurchaseId ?? 0)).reduce((s, p) => s + p.qty, 0);
  const taken = works.filter((w) => w.source === STORE && w.fabricId === fabricId && w.id > (count?.afterWorkId ?? 0)).reduce((s, w) => s + w.qty * w.gojPerPiece, 0);
  return Math.round(((count?.goj ?? 0) + bought - taken) * 1000) / 1000;
}
