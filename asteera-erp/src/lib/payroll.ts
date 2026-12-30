/** Salary rules only (no imports), so they can be checked on their own. */
export const COMPANIES = ["Asteera", "Aroni"] as const;
export const COMPANY_LABEL: Record<string, string> = { Asteera: "Asteera online", Aroni: "Aroni Garments" };
export type Cycle = "monthly" | "weekly";
export type PayrollSettings = { commissionBasis: "sale" | "percent"; advanceMode: "full" | "instalment"; instalment: number };

export type PayRates = { salary: number; cycle: Cycle; absenceRate: number; otHourRate: number; otDayRate: number };

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** The month, or the Saturday-to-Friday week, that holds `date`. */
export function periodOf(cycle: Cycle, date: string): { from: string; to: string } {
  const t = Date.parse(date);
  if (cycle === "weekly") {
    const from = t - ((new Date(t).getUTCDay() + 1) % 7) * DAY;
    return { from: iso(from), to: iso(from + 6 * DAY) };
  }
  const d = new Date(t);
  return { from: `${date.slice(0, 7)}-01`, to: iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)) };
}

const money = (n: number) => Math.round(n * 100) / 100;

/** A day's absence costs the set rate, or else one day's share of the salary (month = 30 days, week = 7). */
export const absenceRate = (e: PayRates) => e.absenceRate > 0 ? e.absenceRate : e.salary / (e.cycle === "weekly" ? 7 : 30);

export function earnings(e: PayRates, x: { commission: number; production: number; absentDays: number; otHours: number; otDays: number }) {
  const fixed = money(e.salary);
  const commission = money(x.commission), production = money(x.production);
  const overtime = money(x.otHours * e.otHourRate + x.otDays * e.otDayRate);
  const absence = money(Math.min(x.absentDays * absenceRate(e), fixed));
  return { fixed, commission, production, overtime, absence, gross: money(Math.max(0, fixed + commission + production + overtime - absence)) };
}

/** How much of the outstanding advance this salary takes back by default. */
export function advanceCut(s: PayrollSettings, outstanding: number, gross: number) {
  const want = s.advanceMode === "instalment" ? Math.min(s.instalment, outstanding) : outstanding;
  return money(Math.max(0, Math.min(want, gross)));
}

/** Commission of one order: a fixed amount per sale, or a percent of the product price (delivery charge left out). */
export const orderCommission = (s: PayrollSettings, rate: number, order: { total: number; deliveryCharge: number }) =>
  s.commissionBasis === "percent" ? (Math.max(0, order.total - order.deliveryCharge) * rate) / 100 : rate;
