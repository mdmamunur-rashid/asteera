/** One row per piece of work (sewing, printing, or any work added later), from production batches and standalone work entries. */
export const STAGE_WORKS = ["Sewing", "Printing"];

export type Work = {
  id: number; date: string; type: string; sku: string; itemName: string; supplierId: number | null;
  qty: number; rate: number; status: string; receivedQty: number; receivedDate: string | null;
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
  billQty: number; rate: number; amount: number; status: string; receivedQty: number; receivedDate: string | null;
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
      rows.push({ ...base, key: `s${b.id}`, type: "Sewing", stage: "sew", supplierId: b.sewSupplierId, billQty: b.qty, rate: b.sewUnitCost,
        amount: b.qty * b.sewUnitCost, status: b.sewStatus, receivedQty: b.sewReceivedQty, receivedDate: b.sewReceivedDate });
    }
    if (print || neither) {
      const fabric = b.qty * b.fabricPerUnit;
      rows.push({ ...base, key: `p${b.id}`, type: "Printing", stage: "print", supplierId: b.printSupplierId, billQty: fabric, rate: b.printRate,
        amount: fabric * b.printRate, status: b.printStatus, receivedQty: b.printReceivedQty, receivedDate: b.printReceivedDate });
    }
  }
  for (const w of works) {
    rows.push({ key: `w${w.id}`, type: w.type, date: w.date, batchId: null, workId: w.id, stage: null, sku: w.sku, itemName: w.itemName,
      supplierId: w.supplierId, qty: w.qty, billQty: w.qty, rate: w.rate, amount: w.qty * w.rate, status: w.status,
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

/** Which of the two name fields a kind of work uses; both unless switched off. */
export type FieldSettings = Record<string, { supplier: boolean; worker: boolean }>;
export const fieldsFor = (settings: FieldSettings, type: string) => settings[type] ?? { supplier: true, worker: true };
