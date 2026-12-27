import { sql } from "drizzle-orm";
import { schema } from "@/db";
import { IN_COURIER_STATUSES } from "./util";

/** Statuses that mean the parcel really went out, so an old order without a bill date still counts. */
const SHIPPED = [...IN_COURIER_STATUSES, "Delivered", "Partial Delivery", "Returned", "Exchange", "Exchange Resolved"];

/**
 * The day an order counts in reports (YYYY-MM-DD): its bill date. Not billed yet = NULL, which no date filter matches,
 * except parcels already shipped without one, which keep their order date.
 */
export const billDay = sql<string>`(CASE
  WHEN ${schema.orders.billDate} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN LEFT(${schema.orders.billDate}, 10)
  WHEN ${schema.orders.status} IN (${sql.join(SHIPPED.map((s) => sql`${s}`), sql`, `)}) THEN ${schema.orders.date}::text
END)`;

/** Reports can count an order on its bill date (the default) or on the day it was ordered. */
export type DateBasis = "bill" | "order";
export const dayOf = (basis: DateBasis) => (basis === "order" ? sql<string>`LEFT(${schema.orders.date}::text, 10)` : billDay);
