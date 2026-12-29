export const fmt = (n: number | null | undefined) =>
  new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(Number(n ?? 0));

export const today = () => new Date().toISOString().slice(0, 10);

export const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export const num = (f: FormData, k: string) => {
  const v = Number(String(f.get(k) ?? "").replace(/,/g, ""));
  return Number.isFinite(v) ? v : 0;
};

export type Line = { itemId: number; qty: number; price: number };
export function parseLines(raw: string): Line[] {
  let arr: unknown;
  try { arr = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(arr)) return [];
  return arr
    .map((r) => ({ itemId: Number(r?.itemId), qty: Number(r?.qty), price: Number(r?.price) }))
    .filter((l) => l.itemId > 0 && l.qty > 0 && Number.isFinite(l.price) && l.price >= 0);
}

// Numeric (chest) size -> letter size shown on invoices (letter only), e.g. "38" -> "M". Letters and unknown sizes stay as they are.
const NUMERIC_SIZE_LETTERS: Record<string, string> = {
  "38": "M", "40": "M", "42": "L", "44": "L", "46": "XL", "48": "XL",
  "50": "S", "52": "M", "54": "L", "56": "XL", "58": "XXL",
};
export function sizeWithLetter(size: string | null | undefined): string {
  return (size ?? "").split(/([,/])/).map((part) => NUMERIC_SIZE_LETTERS[part.trim()] ?? part).join("").trim();
}

export const ORDER_STATUSES = ["New", "Confirmed", "Ready to Bill", "Billed", "In Courier", "Delivered", "Partial Delivery", "Returned", "Exchange", "Exchange Resolved", "Hold", "Pickup Failed", "Cancelled"];
/**
 * Order status written by the Pathao webhook when a merchant picks "Same as Pathao status" for an event.
 * Labels are kept <= 20 chars (orders.status is varchar(20)).
 */
export const PATHAO_STAGE_STATUS: Record<string, string> = {
  "order.created": "Order Created",
  "order.pickup-requested": "Pickup Requested",
  "order.assigned-for-pickup": "Assigned for Pickup",
  "order.picked": "Picked",
  "order.at-the-sorting-hub": "At Sorting Hub",
  "order.in-transit": "In Transit",
  "order.received-at-last-mile-hub": "At Last Mile Hub",
  "order.assigned-for-delivery": "Out for Delivery",
  "order.pickup-failed": "Pickup Failed",
  "order.pickup-cancelled": "Pickup Cancelled",
  "order.delivery-failed": "Delivery Failed",
  "order.on-hold": "Hold",
  "order.delivered": "Delivered",
  "order.partial-delivery": "Partial Delivery",
  "order.returned": "Returned",
  "order.paid-return": "Paid Return",
};
/** Statuses that exist only as mirrored Pathao stages (not in the standard list). */
export const PATHAO_ONLY_STATUSES = Array.from(new Set(Object.values(PATHAO_STAGE_STATUS))).filter((s) => !ORDER_STATUSES.includes(s));
/** Standard + mirrored Pathao statuses: use for validating / displaying a status an order may already have. */
export const ALL_STATUSES = [...ORDER_STATUSES, ...PATHAO_ONLY_STATUSES];
/** Statuses meaning "already sent to a courier" (used to stop duplicate dispatch). */
export const IN_COURIER_STATUSES = ["In Courier", ...PATHAO_ONLY_STATUSES];
/** Statuses that do NOT reduce stock. */
export const NON_STOCK_STATUSES = ["", "New", "Cancelled", "Returned"];
export const STAGE_STATUSES = ["Not Started", "In Progress", "Done", "On Hold"];

export const last10 = (phone: string | null | undefined): string => {
  const digits = String(phone ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

export function amountToWords(amount: number | null | undefined): string {
  const n = Math.round(Math.max(0, Number(amount ?? 0)));
  if (n === 0) return "Taka Zero Only";
  const ones = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
    "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
  ];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const below100 = (num: number): string =>
    num < 20 ? ones[num] : `${tens[Math.floor(num / 10)]}${num % 10 ? " " + ones[num % 10] : ""}`;
  const below1000 = (num: number): string =>
    num < 100 ? below100(num) : `${ones[Math.floor(num / 100)]} Hundred${num % 100 ? " " + below100(num % 100) : ""}`;

  const parts: string[] = [];
  let rem = n;
  const crore = Math.floor(rem / 10_000_000);
  if (crore) { parts.push(`${below1000(crore)} Crore`); rem %= 10_000_000; }
  const lakh = Math.floor(rem / 100_000);
  if (lakh) { parts.push(`${below100(lakh)} Lakh`); rem %= 100_000; }
  const thousand = Math.floor(rem / 1_000);
  if (thousand) { parts.push(`${below100(thousand)} Thousand`); rem %= 1_000; }
  if (rem) parts.push(below1000(rem));
  return `Taka ${parts.join(" ")} Only`;
}

/** A paid return: the customer paid only the delivery charge (70 or 130) and nothing for the product. */
export const PAID_RETURN_MAX = 150;
export const isPaidReturn = (collected: number, orderValue: number) => collected > 0 && collected <= PAID_RETURN_MAX && collected < orderValue;
