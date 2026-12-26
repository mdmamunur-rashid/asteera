/** One row per piece of work (sewing, printing, or any work added later), from production batches and standalone work entries. */
export const STAGE_WORKS = ["Sewing", "Printing"];

export type Work = {
  id: number; date: string; type: string; sku: string; itemName: string; supplierId: number | null;
  qty: number; rate: number; status: string; receivedQty: number; receivedDate: string | null;
  /** Goj of fabric per piece: work is billed per goj. 0 = billed per piece (older entries, or a SKU without a fabric figure). */
  fabricPerUnit?: number;
};

type Batch = {
  id: number; date: string; sku: string; itemName: string; qty: number; fabricPerUnit: number;
  printSupplierId: number | null; printRate: number; printStatus: string; printReceivedQty: number; printReceivedDate: string | null;
  sewSupplierId: number | null; sewUnitCost: number; sewStatus: string; sewReceivedQty: number; sewReceivedDate: string | null;
};

export type WorkRow = {
  key: string; type: string; date: string; batchId: number | null; workId: number | null; stage: "print" | "sew" | null;
  sku: string; itemName: string; supplierId: number | null; qty: number; worker: string;
  /** What the rate is multiplied by: pieces, except printing of a batch, which is billed per fabric unit. */
  billQty: number; perGoj: boolean; rate: number; amount: number; status: string; receivedQty: number; receivedDate: string | null;
};

/** "print", " SEWING " -> "Printing", "Sewing"; custom names keep one spelling. */
export function workName(raw: string): string {
  const t = raw.trim().replace(/\s+/g, " ").toLowerCase();
  if (!t) return "";
  if (t === "painting" || t === "paint" || t === "print") return "Printing";
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Sewing, printing, works added on their own, and any work that has an entry. */
export function workTypes(works: Work[], settings: Record<string, unknown> = {}): string[] {
  return [...new Set([...STAGE_WORKS, ...Object.keys(settings), ...works.map((w) => w.type)])];
}

export function workRows(batches: Batch[], works: Work[], workers: Map<string, string>): WorkRow[] {
  const rows: Omit<WorkRow, "worker">[] = [];
  for (const b of batches) {
    const sew = Boolean(b.sewSupplierId) || b.sewStatus !== "Not Started";
    const print = Boolean(b.printSupplierId) || b.printStatus !== "Not Started";
    const neither = !sew && !print; // nothing assigned yet: list both so the batch never disappears
    const base = { date: b.date, batchId: b.id, workId: null, sku: b.sku, itemName: b.itemName, qty: b.qty };
    if (sew || neither) {
      rows.push({ ...base, key: `s${b.id}`, type: "Sewing", stage: "sew", supplierId: b.sewSupplierId, billQty: b.qty, perGoj: false, rate: b.sewUnitCost,
        amount: b.qty * b.sewUnitCost, status: b.sewStatus, receivedQty: b.sewReceivedQty, receivedDate: b.sewReceivedDate });
    }
    if (print || neither) {
      const fabric = b.qty * b.fabricPerUnit;
      rows.push({ ...base, key: `p${b.id}`, type: "Printing", stage: "print", supplierId: b.printSupplierId, billQty: fabric, perGoj: true, rate: b.printRate,
        amount: fabric * b.printRate, status: b.printStatus, receivedQty: b.printReceivedQty, receivedDate: b.printReceivedDate });
    }
  }
  for (const w of works) {
    const perGoj = (w.fabricPerUnit ?? 0) > 0;
    const billQty = perGoj ? w.qty * w.fabricPerUnit! : w.qty;
    rows.push({ key: `w${w.id}`, type: w.type, date: w.date, batchId: null, workId: w.id, stage: null, sku: w.sku, itemName: w.itemName,
      supplierId: w.supplierId, qty: w.qty, billQty, perGoj, rate: w.rate, amount: billQty * w.rate, status: w.status,
      receivedQty: w.receivedQty, receivedDate: w.receivedDate });
  }
  return rows.map((r) => ({ ...r, worker: workers.get(r.key) ?? "" })).sort((a, b) => b.date.localeCompare(a.date) || (b.batchId ?? b.workId ?? 0) - (a.batchId ?? a.workId ?? 0));
}

export type WorkFilter = { work: string; supplierId: string; worker: string; from: string; to: string };

export function readFilter(p: Partial<WorkFilter>): WorkFilter {
  return { work: workName(p.work ?? ""), supplierId: p.supplierId ?? "", worker: p.worker ?? "", from: p.from ?? "", to: p.to ?? "" };
}

export function filterRows(rows: WorkRow[], f: WorkFilter): WorkRow[] {
  const supplier = Number(f.supplierId) || 0;
  return rows.filter((r) => (!f.work || r.type === f.work) && (!supplier || r.supplierId === supplier) && (!f.worker || r.worker === f.worker)
    && (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to));
}

/** Per kind of work: which name fields it uses, and the fixed rate of works that are not priced by SKU. */
export type FieldSettings = Record<string, { supplier: boolean; worker: boolean; rate: number; perGoj: boolean }>;
export const fieldsFor = (settings: FieldSettings, type: string) => settings[type] ?? { supplier: true, worker: true, rate: 0, perGoj: true };

/** A SKU's figures from "SKU Fabric Need". */
export type SkuRate = { sewUnitCost: number; printRate: number; fabricPerUnit: number; works?: Record<string, number> };

/**
 * The automatic price of new work. A rate is either per goj of fabric (total = pieces × the SKU's goj per piece × rate)
 * or per piece (total = pieces × rate).
 * Sewing and Printing take the rate from the SKU; other works take the SKU's own rate, else the work's general rate, and
 * fall back to pieces × rate when the SKU has no fabric figure.
 * `missing` says what still has to be set up.
 */
export function unitPrice(type: string, sku: SkuRate | undefined, workRate: number, perGoj = true): { rate: number; perPiece: number; goj: boolean; missing: string } {
  const fabric = perGoj ? sku?.fabricPerUnit ?? 0 : 0;
  if (type === "Sewing" || type === "Printing") {
    const rate = (type === "Sewing" ? sku?.sewUnitCost : sku?.printRate) ?? 0;
    const what = type === "Sewing" ? "sewing rate" : "print rate";
    if (!perGoj) return { rate, perPiece: 1, goj: false, missing: rate > 0 ? "" : `No ${what} for this SKU in SKU Fabric Need` };
    return { rate, perPiece: fabric, goj: true, missing: rate > 0 && fabric > 0 ? "" : `No ${what} or goj for this SKU in SKU Fabric Need` };
  }
  const rate = sku?.works?.[type] || workRate;
  return { rate, perPiece: fabric > 0 ? fabric : 1, goj: fabric > 0, missing: rate > 0 ? "" : "No rate for this work in SKU Fabric Need or ⚙ Works" };
}
