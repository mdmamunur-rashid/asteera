"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { FINISH, flowEdges, nextOf, poolKey, pools } from "@/lib/flow";
import { ensureFlowTables, getFlowConfig, loadFlow } from "@/lib/flow-data";
import { num, str, today } from "@/lib/util";

/** Back to the list with the filters the user had. */
function back(f: FormData, key: "ok" | "error", message: string): never {
  const q = new URLSearchParams(str(f, "back"));
  q.set(key, message);
  redirect(`/fabric-stock?${q}`);
}

function refresh() {
  for (const p of ["/fabric-stock", "/production", "/inventory/fabric", "/inventory"]) revalidatePath(p);
}

/** Pieces thrown away after a work. */
async function savePieces(f: FormData, by: string, type: string): Promise<never> {
  const id = Number(f.get("id")) || 0, qty = Math.floor(num(f, "qty"));
  const reason = str(f, "reason").slice(0, 200);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(str(f, "date")) ? str(f, "date") : today();
  if (!(qty > 0)) back(f, "error", "Enter the wasted pieces");
  await ensureFlowTables();
  const next = nextOf(flowEdges([type], await getFlowConfig()), type);
  // A work whose only next step is Finish turns out garments, so its waste comes off product stock.
  const fromStock = next.length === 1 && next[0] === FINISH;
  const [item] = fromStock ? await db.select().from(schema.items).where(eq(schema.items.id, Number(f.get("itemId")) || 0)) : [];
  const sku = (fromStock ? item?.sku ?? "" : str(f, "sku")).trim().slice(0, 60);
  if (!sku) back(f, "error", fromStock ? "Choose the product" : "Choose the SKU");
  const [ref] = (await db.select().from(schema.skuProductionRefs)).filter((r) => r.sku.trim().toLowerCase() === sku.toLowerCase());

  const error = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('production-flow'))`);
    const flow = await loadFlow(tx);
    if (!fromStock) {
      const others = flow.pieceWaste.filter((x) => x.id !== id);
      const have = pools(flow.works, flow.receipts, others).get(poolKey(type, sku)) ?? 0;
      if (qty > have + 0.001) return `Only ${have} pcs of ${sku} are ready after ${type}`;
    }
    const fabricId = flow.works.filter((w) => w.sku.trim().toLowerCase() === sku.toLowerCase() && w.fabricId).at(-1)?.fabricId ?? ref?.fabricId ?? 0;
    if (id > 0) {
      await tx.execute(sql`UPDATE piece_wastage SET date = ${date}::date, sku = ${sku}, from_stock = ${fromStock}, item_id = ${item?.id ?? null},
        fabric_id = ${fabricId}::int, qty = ${qty}::numeric, reason = ${reason} WHERE id = ${id}`);
    } else {
      await tx.execute(sql`INSERT INTO piece_wastage (date, work_type, sku, from_stock, item_id, fabric_id, qty, reason, created_by)
        VALUES (${date}::date, ${type}, ${sku}, ${fromStock}, ${item?.id ?? null}, ${fabricId}::int, ${qty}::numeric, ${reason}, ${by})`);
    }
    return "";
  });
  if (error) back(f, "error", error);
  refresh();
  back(f, "ok", id > 0 ? "Wastage updated" : "Wastage saved");
}

export async function saveWastage(f: FormData) {
  const session = await requireSession();
  const kind = str(f, "kind");
  if (kind && kind !== "Fabric") await savePieces(f, session.name, kind.slice(0, 40));
  const id = Number(f.get("id")) || 0, fabricId = Number(f.get("fabricId")), goj = num(f, "qty");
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
  if (id > 0) {
    await db.execute(str(f, "kind") === "Fabric" ? sql`DELETE FROM fabric_wastage WHERE id = ${id}` : sql`DELETE FROM piece_wastage WHERE id = ${id}`);
  }
  refresh();
  back(f, "ok", "Wastage deleted");
}
