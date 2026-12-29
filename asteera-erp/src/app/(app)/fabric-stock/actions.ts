"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requireSession } from "@/lib/auth";
import { ensureFlowTables } from "@/lib/flow-data";
import { num, str, today } from "@/lib/util";

/** Back to the list with the filters the user had. */
function back(f: FormData, key: "ok" | "error", message: string): never {
  const q = new URLSearchParams(str(f, "back"));
  q.set(key, message);
  redirect(`/fabric-stock?${q}`);
}

function refresh() {
  for (const p of ["/fabric-stock", "/production", "/inventory/fabric"]) revalidatePath(p);
}

export async function saveWastage(f: FormData) {
  const session = await requireSession();
  const id = Number(f.get("id")) || 0, fabricId = Number(f.get("fabricId")), goj = num(f, "goj");
  const reason = str(f, "reason").slice(0, 200);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(str(f, "date")) ? str(f, "date") : today();
  if (!(fabricId > 0) || !(goj > 0)) back(f, "error", "Choose the fabric and enter the wasted quantity");
  await ensureFlowTables();
  if (id > 0) {
    await db.execute(sql`UPDATE fabric_wastage SET date = ${date}::date, fabric_id = ${fabricId}::int, goj = ${goj}::numeric, reason = ${reason} WHERE id = ${id}`);
  } else {
    await db.execute(sql`INSERT INTO fabric_wastage (date, fabric_id, goj, reason, created_by)
      VALUES (${date}::date, ${fabricId}::int, ${goj}::numeric, ${reason}, ${session.name})`);
  }
  refresh();
  back(f, "ok", id > 0 ? "Wastage updated" : "Wastage saved");
}

export async function deleteWastage(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  await ensureFlowTables();
  if (id > 0) await db.execute(sql`DELETE FROM fabric_wastage WHERE id = ${id}`);
  refresh();
  back(f, "ok", "Wastage deleted");
}
