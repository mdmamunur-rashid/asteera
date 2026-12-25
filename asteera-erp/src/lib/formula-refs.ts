/**
 * Cell references for sheet formulas.
 * Users type A1 addresses (letters = visible columns, numbers = row position in the base order). Stored formulas use stable
 * tokens {columnKey@orderId} so hiding/reordering columns or adding rows never changes what a formula points to.
 */
export const colLetter = (i: number): string => {
  let s = "";
  for (let x = i + 1; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};

export const letterIndex = (s: string): number => {
  let n = 0;
  for (const ch of s.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

const A1 = /(?<![A-Za-z0-9_.{@#])(\$?)([A-Za-z]{1,3})(\$?)(\d{1,6})(?![A-Za-z0-9_(@}])/g;
const STABLE = /\{([A-Za-z0-9_]+)@(\d+)([cr]*)\}/g; // flags: c = column is $absolute, r = row is $absolute

/** Applies `fn` to the parts of a formula that are not inside "string literals". */
function outsideStrings(formula: string, fn: (part: string) => string): string {
  return formula.split(/("(?:[^"]|"")*")/g).map((part, i) => (i % 2 === 1 ? part : fn(part))).join("");
}

/** Typed A1 text -> stable tokens. Unknown cells become #REF!. */
export function a1ToStable(formula: string, visibleKeys: string[], rowIds: number[]): string {
  return outsideStrings(formula, (p) => p.replace(A1, (_m, d1: string, letters: string, d2: string, num: string) => {
    const key = visibleKeys[letterIndex(letters)];
    const id = rowIds[Number(num) - 1];
    return key !== undefined && id !== undefined ? `{${key}@${id}${d1 ? "c" : ""}${d2 ? "r" : ""}}` : "#REF!";
  }));
}

/** Stable tokens -> A1 text for the formula bar (columns that are hidden stay as tokens). */
export function stableToA1(formula: string, colPos: Map<string, number>, rowPos: Map<number, number>): string {
  return outsideStrings(formula, (p) => p.replace(STABLE, (m, key: string, id: string, flags: string) => {
    const c = colPos.get(key), r = rowPos.get(Number(id));
    return c === undefined || r === undefined ? m : `${flags.includes("c") ? "$" : ""}${colLetter(c)}${flags.includes("r") ? "$" : ""}${r + 1}`;
  }));
}

/** Stable tokens -> fixed internal coordinates (all columns, base row order) for the parser. */
export function stableToInternal(formula: string, colPos: Map<string, number>, rowPos: Map<number, number>): string {
  return outsideStrings(formula, (p) => p.replace(STABLE, (_m, key: string, id: string) => {
    const c = colPos.get(key), r = rowPos.get(Number(id));
    return c === undefined || r === undefined ? "#REF!" : `${colLetter(c)}${r + 1}`;
  }));
}

/** Moves the relative references of a copied formula by `dr` rows and `dc` visible columns, like Excel. $ parts stay. */
export function shiftStable(formula: string, dr: number, dc: number, visibleKeys: string[], rowIds: number[]): string {
  const rowPos = new Map(rowIds.map((id, i) => [id, i]));
  return outsideStrings(formula, (p) => p.replace(STABLE, (m, key: string, id: string, flags: string) => {
    const c = visibleKeys.indexOf(key), r = rowPos.get(Number(id));
    if (c < 0 || r === undefined) return m;
    const nextKey = visibleKeys[flags.includes("c") ? c : c + dc];
    const nextId = rowIds[flags.includes("r") ? r : r + dr];
    return nextKey === undefined || nextId === undefined ? "#REF!" : `{${nextKey}@${nextId}${flags}}`;
  }));
}
