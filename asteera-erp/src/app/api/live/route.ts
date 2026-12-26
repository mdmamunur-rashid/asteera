import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

// One database question serves every open tab for a couple of seconds.
let cached = { at: 0, version: "" };

/** A number that moves whenever any row anywhere is added, changed or deleted (PostgreSQL counts them itself). */
export async function GET() {
  if (!(await getSession())) return NextResponse.json({ ok: false }, { status: 401 });
  if (Date.now() - cached.at > 2000) {
    const [row] = Array.from(await db.execute(sql`SELECT COALESCE(SUM(n_tup_ins + n_tup_upd + n_tup_del), 0)::text AS v FROM pg_stat_user_tables`)) as Record<string, unknown>[];
    cached = { at: Date.now(), version: String(row?.v ?? "") };
  }
  return NextResponse.json({ ok: true, version: cached.version }, { headers: { "Cache-Control": "no-store" } });
}
