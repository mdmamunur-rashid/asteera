/** Conditional formatting rules of the Order Sheet (shared by everyone, stored as one setting). */
export const COND_RULES_KEY = "order_sheet_cond_rules";

export const COND_OPS = [
  { op: "gt", label: "Greater than", inputs: 1 },
  { op: "lt", label: "Less than", inputs: 1 },
  { op: "between", label: "Between", inputs: 2 },
  { op: "eq", label: "Equal to", inputs: 1 },
  { op: "neq", label: "Not equal to", inputs: 1 },
  { op: "contains", label: "Text contains", inputs: 1 },
  { op: "empty", label: "Is empty", inputs: 0 },
  { op: "notEmpty", label: "Is not empty", inputs: 0 },
  { op: "duplicate", label: "Duplicate values", inputs: 0 },
] as const;

export type CondOp = (typeof COND_OPS)[number]["op"];
export type CondRule = {
  id: string;
  cols: string[];
  /** Only these orders; null = every row, including orders added later. */
  orderIds: number[] | null;
  op: CondOp;
  v1: string;
  v2: string;
  bg: string;
  c: string;
  b?: 1;
};

const num = (v: string) => (/^-?[\d,]*\.?\d+$/.test(v) ? Number(v.replace(/,/g, "")) : NaN);

/** `count` is how many cells in the rule's range hold this value (used by "duplicate"). */
export function condMatches(rule: CondRule, raw: unknown, count: number): boolean {
  const v = String(raw ?? "").trim();
  const a = rule.v1.trim(), b = rule.v2.trim();
  switch (rule.op) {
    case "empty": return v === "";
    case "notEmpty": return v !== "";
    case "duplicate": return v !== "" && count > 1;
    case "contains": return a !== "" && v.toLowerCase().includes(a.toLowerCase());
    case "eq":
    case "neq": {
      const same = !Number.isNaN(num(v)) && !Number.isNaN(num(a)) ? num(v) === num(a) : v.toLowerCase() === a.toLowerCase();
      return rule.op === "eq" ? same : !same;
    }
    case "gt":
    case "lt":
    case "between": {
      // Dates (yyyy-mm-dd) compare as text, everything else as numbers.
      const isDate = /^\d{4}-\d{2}-\d{2}$/.test(v);
      const x = isDate ? v : num(v), y = isDate ? a : num(a), z = isDate ? b : num(b);
      if (v === "" || a === "" || Number.isNaN(x) || Number.isNaN(y)) return false;
      if (rule.op === "gt") return x > y;
      if (rule.op === "lt") return x < y;
      if (b === "" || Number.isNaN(z)) return false;
      return x >= (y < z ? y : z) && x <= (y < z ? z : y);
    }
  }
}

const COLOR = /^#[0-9a-fA-F]{6}$/;
const KEY = /^[A-Za-z0-9_]{1,60}$/;

export function cleanRules(input: unknown): CondRule[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 100).flatMap((x): CondRule[] => {
    const r = (x ?? {}) as Record<string, unknown>;
    const op = COND_OPS.find((o) => o.op === r.op)?.op;
    const cols = Array.isArray(r.cols) ? r.cols.map(String).filter((k) => KEY.test(k)).slice(0, 100) : [];
    if (!op || cols.length === 0) return [];
    const orderIds = Array.isArray(r.orderIds) ? r.orderIds.map(Number).filter((n) => n > 0).slice(0, 5000) : null;
    return [{
      id: String(r.id ?? "").slice(0, 40),
      cols,
      orderIds,
      op,
      v1: String(r.v1 ?? "").slice(0, 200),
      v2: String(r.v2 ?? "").slice(0, 200),
      bg: COLOR.test(String(r.bg)) ? String(r.bg) : "",
      c: COLOR.test(String(r.c)) ? String(r.c) : "",
      ...(r.b ? { b: 1 as const } : {}),
    }];
  });
}
