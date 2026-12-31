import { sql } from "drizzle-orm";
import { db } from "@/db";

/** Which business an expense belongs to. Only Aroni ones are stored; every other expense is Asteera's. Own table, created on first use. */
let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ensured ??= db.execute(sql`CREATE TABLE IF NOT EXISTS expense_company (expense_id INTEGER PRIMARY KEY, company VARCHAR(20) NOT NULL)`)
    .then(() => undefined)
    .catch((e) => { ensured = null; throw e; });
  return ensured;
}

export async function getAroniExpenseIds(): Promise<number[]> {
  await ensureTable();
  return Array.from(await db.execute(sql`SELECT expense_id FROM expense_company WHERE company = 'Aroni'`)).map((r) => Number((r as Record<string, unknown>).expense_id));
}

export async function setExpenseCompany(id: number, company: string): Promise<void> {
  await ensureTable();
  if (company === "Aroni") await db.execute(sql`INSERT INTO expense_company (expense_id, company) VALUES (${id}, 'Aroni') ON CONFLICT (expense_id) DO NOTHING`);
  else await db.execute(sql`DELETE FROM expense_company WHERE expense_id = ${id}`);
}
