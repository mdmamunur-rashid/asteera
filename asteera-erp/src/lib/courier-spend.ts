import { ne, or } from "drizzle-orm";
import { schema } from "@/db";
import type { OrderCost } from "./order-costs";

/**
 * Courier (Pathao etc.) charges as a business cost in the reports. The charge recorded per order is what counts;
 * orders.returnCost only adds what exceeds it, so a returned parcel is not paid for twice. Once the payment CSV has
 * billed an order, that bill is everything the courier charged and nothing is added.
 */
export function courierSpend(cost: OrderCost | undefined, returnCost = 0): { courier: number; returnExtra: number } {
  const courier = cost?.courier || cost?.ret || 0;
  return { courier, returnExtra: cost?.billed ? 0 : Math.max(0, returnCost - courier) };
}

/** The payment CSV also books its fees as one expense; reports that count per-order courier cost leave that entry out. */
export const notCsvCourierExpense = or(ne(schema.expenses.category, "Courier Fee"), ne(schema.expenses.notes, "Auto-recorded from Courier CSV"));
