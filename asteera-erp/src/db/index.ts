import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const g = globalThis as unknown as { __pgClient?: ReturnType<typeof postgres> };

// Lazy client: no connection is opened until the first query, so `next build` works without a DB.
const client =
  g.__pgClient ??
  postgres(process.env.DATABASE_URL ?? "postgresql://user:pass@localhost:5432/db", {
    max: 10,
    prepare: false,
  });
if (process.env.NODE_ENV !== "production") g.__pgClient = client;

export const db = drizzle(client, { schema });
export { schema };
