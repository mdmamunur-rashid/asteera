import FormulaParser from "fast-formula-parser";
import { stableToInternal } from "./formula-refs";

export type FormulaMap = Record<number, Record<string, string>>; // orderId -> columnKey -> stable formula

export type EvalResult = { values: Map<string, string | number | boolean>; errors: Map<string, string> };
export const cellKey = (id: number, key: string) => `${id}|${key}`;

const NUMERIC = /^-?\d+(\.\d+)?$/;
const norm = (v: unknown): unknown => {
  if (v === "" || v === null || v === undefined) return null;
  if (typeof v === "string" && NUMERIC.test(v.trim())) return Number(v);
  return v;
};

/**
 * Evaluates every formula cell. Values of plain cells come from `getValue`; formula cells are evaluated on demand
 * (memoised) so chains of formulas settle in one pass. Cycles give #CIRC!.
 */
export function evaluateFormulas(
  formulas: FormulaMap,
  rowIds: number[],
  allKeys: string[],
  getValue: (id: number, key: string) => unknown,
): EvalResult {
  const colPos = new Map(allKeys.map((k, i) => [k, i]));
  const rowPos = new Map(rowIds.map((id, i) => [id, i]));
  const values = new Map<string, string | number | boolean>();
  const errors = new Map<string, string>();
  const visiting = new Set<string>();
  const done = new Set<string>();

  const cellAt = (row: number, col: number): { id: number; key: string } | null => {
    const id = rowIds[row - 1], key = allKeys[col - 1];
    return id === undefined || key === undefined ? null : { id, key };
  };

  const valueOf = (id: number, key: string): unknown => {
    if (formulas[id]?.[key]) {
      evalCell(id, key);
      const ck = cellKey(id, key);
      if (errors.has(ck)) { const e = errors.get(ck) as string; return new FormulaParser.FormulaError(e === "#CIRC!" || e === "#ERROR!" ? "#REF!" : e); }
      return values.get(ck) ?? null;
    }
    return norm(getValue(id, key));
  };

  const parser = new FormulaParser({
    onCell: ({ row, col }: { row: number; col: number }) => {
      const c = cellAt(row, col);
      return c ? valueOf(c.id, c.key) : null;
    },
    onRange: (ref: { from: { row: number; col: number }; to: { row: number; col: number } }) => {
      const out: unknown[][] = [];
      for (let r = ref.from.row; r <= ref.to.row; r++) {
        const line: unknown[] = [];
        for (let c = ref.from.col; c <= ref.to.col; c++) {
          const cell = cellAt(r, c);
          line.push(cell ? valueOf(cell.id, cell.key) : null);
        }
        out.push(line);
      }
      return out;
    },
  });

  function evalCell(id: number, key: string): void {
    const ck = cellKey(id, key);
    if (done.has(ck)) return;
    if (visiting.has(ck)) { errors.set(ck, "#CIRC!"); return; }
    visiting.add(ck);
    try {
      const internal = stableToInternal(formulas[id][key].replace(/^=/, ""), colPos, rowPos);
      let res: unknown = parser.parse(internal, { row: (rowPos.get(id) ?? 0) + 1, col: (colPos.get(key) ?? 0) + 1, sheet: "Sheet1" });
      if (Array.isArray(res)) res = (res[0] as unknown[] | undefined)?.[0];
      if (res && typeof res === "object" && "error" in (res as object)) errors.set(ck, String((res as { error: string }).error));
      else if (res === null || res === undefined) values.set(ck, "");
      else values.set(ck, res as string | number | boolean);
    } catch (e) {
      const err = (e as { error?: string; message?: string }) ?? {};
      errors.set(ck, err.error ? String(err.error) : /not implemented/i.test(String(err.message)) ? "#NAME?" : "#ERROR!");
    } finally {
      visiting.delete(ck);
      if (errors.get(ck) === "#CIRC!") errors.set(ck, "#CIRC!");
      done.add(ck);
    }
  }

  for (const [idStr, cols] of Object.entries(formulas)) {
    for (const key of Object.keys(cols)) evalCell(Number(idStr), key);
  }
  return { values, errors };
}
