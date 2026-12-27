/** Filters the user builds in the Cards / Rows views of the order sheet. No imports, so it can be checked on its own. */

type Kind = "text" | "number" | "date";
export const FILTER_FIELDS: { key: string; label: string; kind: Kind }[] = [
  { key: "pageName", label: "Page", kind: "text" },
  { key: "courier", label: "Courier", kind: "text" },
  { key: "district", label: "District", kind: "text" },
  { key: "initiateBy", label: "Initiate by", kind: "text" },
  { key: "productSku", label: "Product SKU", kind: "text" },
  { key: "productNameList", label: "Product name", kind: "text" },
  { key: "size", label: "Size", kind: "text" },
  { key: "paymentMode", label: "Payment status", kind: "text" },
  { key: "status", label: "Order status", kind: "text" },
  { key: "customerName", label: "Customer", kind: "text" },
  { key: "phone", label: "Phone", kind: "text" },
  { key: "address", label: "Address", kind: "text" },
  { key: "note", label: "Note", kind: "text" },
  { key: "trackingNo", label: "Tracking no", kind: "text" },
  { key: "date", label: "Order date", kind: "date" },
  { key: "billDate", label: "Bill date", kind: "date" },
  { key: "total", label: "Product price", kind: "number" },
  { key: "cod", label: "COD", kind: "number" },
  { key: "deliveryCharge", label: "Delivery charge", kind: "number" },
  { key: "paid", label: "Paid", kind: "number" },
  { key: "discount", label: "Discount", kind: "number" },
  { key: "courierCost", label: "Courier cost", kind: "number" },
];

export type FilterOp = "is" | "not" | "has" | "empty" | "filled" | "eq" | "gt" | "lt" | "on" | "from" | "until";
export const OPS: Record<Kind, [FilterOp, string][]> = {
  text: [["is", "is"], ["not", "is not"], ["has", "contains"], ["empty", "is empty"], ["filled", "is not empty"]],
  number: [["eq", "equals"], ["gt", "more than"], ["lt", "less than"]],
  date: [["on", "on"], ["from", "from"], ["until", "up to"], ["empty", "is empty"], ["filled", "is not empty"]],
};

export type RowFilter = { key: string; op: FilterOp; value: string };

export const kindOf = (key: string): Kind => FILTER_FIELDS.find((f) => f.key === key)?.kind ?? "text";
export const needsValue = (op: FilterOp) => op !== "empty" && op !== "filled";

const text = (v: unknown) => String(v ?? "").trim().toLowerCase();

function test(row: Record<string, unknown>, f: RowFilter): boolean {
  const v = text(row[f.key]), want = text(f.value);
  switch (f.op) {
    case "is": return v === want;
    case "not": return v !== want;
    case "has": return v.includes(want);
    case "empty": return v === "";
    case "filled": return v !== "";
    case "eq": return (Number(row[f.key]) || 0) === Number(want);
    case "gt": return (Number(row[f.key]) || 0) > Number(want);
    case "lt": return (Number(row[f.key]) || 0) < Number(want);
    case "on": return v.slice(0, 10) === want;
    case "from": return v !== "" && v.slice(0, 10) >= want;
    case "until": return v !== "" && v.slice(0, 10) <= want;
  }
}

/** Every filter must pass, except that several "is" on one field mean any of them (page is A or B). */
export function applyRowFilters<T extends object>(rows: T[], filters: RowFilter[]): T[] {
  if (filters.length === 0) return rows;
  const anyOf = new Map<string, RowFilter[]>();
  const all: RowFilter[] = [];
  for (const f of filters) {
    if (f.op === "is") anyOf.set(f.key, [...(anyOf.get(f.key) ?? []), f]);
    else all.push(f);
  }
  return rows.filter((row) => {
    const r = row as Record<string, unknown>;
    return all.every((f) => test(r, f)) && [...anyOf.values()].every((group) => group.some((f) => test(r, f)));
  });
}
