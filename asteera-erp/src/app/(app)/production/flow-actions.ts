"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { FINISH, STORE, addCost, flowEdges, nextOf, poolKey, pools, type Edge } from "@/lib/flow";
import { FLOW_KEY, ensureFlowTables, getFlowConfig, getSkuSuppliers, loadFlow } from "@/lib/flow-data";
import { getFieldSettings } from "@/lib/production-fields";
import { requireProduction } from "@/lib/production-access";
import { logWork } from "@/lib/production-log";
import { getWorks } from "@/lib/production-works";
import { nextPoNo } from "@/lib/queries";
import { setSetting } from "@/lib/settings";
import { num, str, today } from "@/lib/util";
import { workName, workTypes } from "@/lib/work-rows";

const url = (back: string, key: "ok" | "error", message: string) =>
  `/production?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(back)), [key]: message })}`;

function refresh() {
  for (const p of ["/fabric-stock", "/production", "/production/daily-sewing", "/production/garments", "/purchases", "/inventory", "/ledger"]) revalidatePath(p);
}

/** Creates or updates a work's bill in the Supplier Ledger; the amount already paid is left alone. */
async function writeBill(
  tx: Pick<typeof db, "insert">, w: { id: number; type: string; sku: string }, supplierId: number, date: string, qty: number, rate: number,
) {
  const set = { date, supplierId, qty, unitCost: rate, totalDue: qty * rate, description: `${w.type} work #${w.id}` };
  await tx.insert(schema.ledgerEntries).values({ ref: `PRD-W-${w.id}`, sku: w.sku, ...set })
    .onConflictDoUpdate({ target: schema.ledgerEntries.ref, set });
}

/** One work's "Source fabric" and "Follows to" ticks. */
export async function saveFlow(f: FormData) {
  await requireProduction("production-log");
  const type = workName(str(f, "type"));
  if (!type) redirect("/production?error=Work+not+found");
  const cfg = await getFlowConfig();
  const types = [...new Set([...workTypes(await getWorks(), await getFieldSettings()), "Embroidery", type])];
  const from = f.getAll("from").map(String), to = f.getAll("to").map(String);
  const edges: Edge[] = [
    ...flowEdges(types, cfg).filter(([a, b]) => a !== type && b !== type),
    ...from.map((a): Edge => [a, type]),
    ...to.map((b): Edge => [type, b]),
  ];
  // Every known work is now spelled out, so a removed link cannot come back from the defaults.
  await setSetting(FLOW_KEY, JSON.stringify({ edges, configured: types }));
  refresh();
  redirect(url("", "ok", `${type} flow saved`));
}

/** The counted goj of one fabric in the store, as of now. */
export async function saveFabricCount(f: FormData) {
  const session = await requireProduction("production-log");
  const fabricId = Number(f.get("fabricId")), goj = num(f, "goj");
  if (!(fabricId > 0) || str(f, "goj") === "" || goj < 0) redirect("/production?error=Enter+the+counted+goj");
  await ensureFlowTables();
  await db.execute(sql`INSERT INTO fabric_counts (fabric_id, date, goj, after_purchase_id, after_work_id, after_waste_id)
    SELECT ${fabricId}::int, ${today()}::date, ${goj}::numeric, COALESCE((SELECT MAX(id) FROM fabric_purchases), 0), COALESCE((SELECT MAX(id) FROM production_works), 0), COALESCE((SELECT MAX(id) FROM fabric_wastage), 0)
    ON CONFLICT (fabric_id) DO UPDATE SET date = EXCLUDED.date, goj = EXCLUDED.goj,
      after_purchase_id = EXCLUDED.after_purchase_id, after_work_id = EXCLUDED.after_work_id, after_waste_id = EXCLUDED.after_waste_id`);
  await logWork(session.name, "Edited", { key: "", type: "Fabric count", sku: "" }, `Fabric #${fabricId} counted: ${goj} goj`);
  refresh();
  redirect("/production?ok=Fabric+count+saved");
}

/**
 * Pieces coming back from a work, all or part. They become available to the works that follow; finished pieces
 * get an automatic purchase order to the SKU's supplier at P.Price.
 */
export async function receiveWork(f: FormData) {
  const session = await requireProduction("production-log");
  const id = Number(f.get("id")), qty = num(f, "qty"), back = str(f, "back");
  if (!(id > 0) || !(qty > 0)) redirect(url(back, "error", "Enter the received quantity"));
  await ensureFlowTables();
  const cfg = await getFlowConfig();
  const suppliers = await getSkuSuppliers();
  const poNo = await nextPoNo();

  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('production-flow'))`);
    const { works, receipts } = await loadFlow(tx);
    const w = works.find((x) => x.id === id);
    if (!w) return { error: "Work not found" };
    const [row] = Array.from(await tx.execute(sql`SELECT rate, fabric_per_unit, supplier_id, date::text AS date FROM production_works WHERE id = ${id}`)) as Record<string, unknown>[];
    const got = receipts.filter((r) => r.workId === id).reduce((s, r) => s + r.qty, 0);
    if (got + qty > w.qty + 0.001) return { error: `Only ${w.qty - got} left to receive` };

    const next = nextOf(flowEdges([w.type], cfg), w.type);
    // Finish is automatic when it is the only step left; otherwise the tick on the form decides.
    const finished = next.includes(FINISH) && (next.length === 1 || f.get("finish") === "on");
    const fabric = Number(row.fabric_per_unit) || 0;
    const costs = addCost(w.costsIn, w.type, Number(row.rate) * (fabric > 0 ? fabric : 1));

    let price = 0, supplierId: number | null = null, poId: number | null = null;
    if (finished) {
      const sku = w.sku.trim().toLowerCase();
      const items = await tx.select().from(schema.items).where(sql`lower(trim(${schema.items.sku})) = ${sku}`);
      const item = items.find((i) => i.purchasePrice > 0);
      supplierId = suppliers[sku] ?? null;
      if (!supplierId) return { error: `Choose the finished-goods supplier for ${w.sku} in SKU Fabric Need first` };
      if (!item) return { error: `${w.sku} has no P.Price on its product` };
      price = item.purchasePrice;
      const [po] = await tx.insert(schema.purchaseOrders).values({
        poNo, supplierId, date: today(), paid: 0, note: `Auto: ${w.type} work #${id} finished`,
      }).returning({ id: schema.purchaseOrders.id });
      await tx.insert(schema.purchaseLines).values({ poId: po.id, itemId: item.id, qty, unitCost: price });
      poId = po.id;
    }

    await tx.execute(sql`INSERT INTO production_receipts (work_id, date, qty, finished, costs, price, supplier_id, po_id)
      VALUES (${id}, ${today()}, ${qty}, ${finished}, ${JSON.stringify(costs)}, ${price}, ${supplierId}, ${poId})`);
    const all = got + qty >= w.qty - 0.001;
    await tx.execute(sql`UPDATE production_works SET received_qty = ${got + qty}, received_date = ${today()}::date,
      status = ${all ? "Done" : "In Progress"} WHERE id = ${id}`);
    // The work's supplier bill covers everything received so far.
    if (row.supplier_id) {
      await writeBill(tx, w, Number(row.supplier_id), String(row.date), (got + qty) * (fabric > 0 ? fabric : 1), Number(row.rate));
    }
    return { w, finished, poId };
  });

  if ("error" in result) redirect(url(back, "error", result.error ?? "Could not receive"));
  const { w, finished, poId } = result;
  await logWork(session.name, "Edited", { key: `w${id}`, type: w.type, sku: w.sku }, `Received ${qty}${finished ? ` · finished, ${poNo} created` : ""}`);
  refresh();
  redirect(url(back, "ok", finished && poId ? `Received ${qty} and created ${poNo}` : `Received ${qty}`));
}

/** Takes back the latest receipt of a work, with its purchase order, if nothing has used it. */
export async function undoReceive(f: FormData) {
  const session = await requireProduction("production-log");
  const id = Number(f.get("id")), back = str(f, "back");
  await ensureFlowTables();

  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('production-flow'))`);
    const { works, receipts } = await loadFlow(tx);
    const w = works.find((x) => x.id === id);
    const last = receipts.filter((r) => r.workId === id).at(-1);
    if (!w || !last) return { error: "Nothing to undo" };
    const rest = receipts.filter((r) => r.id !== last.id);
    if (!last.finished && (pools(works, rest).get(poolKey(w.type, w.sku)) ?? 0) < 0) {
      return { error: "These pieces are already used by a later work. Delete that work first." };
    }
    // Bring the supplier bill down to what is still received; money already paid on it blocks that.
    const ref = `PRD-W-${id}`;
    const [bill] = await tx.select().from(schema.ledgerEntries).where(eq(schema.ledgerEntries.ref, ref));
    const left = rest.filter((r) => r.workId === id).reduce((s, r) => s + r.qty, 0);
    const [own] = Array.from(await tx.execute(sql`SELECT fabric_per_unit FROM production_works WHERE id = ${id}`)) as Record<string, unknown>[];
    const billQty = left * (Number(own?.fabric_per_unit) || 1);
    if (bill && bill.amountPaid > billQty * bill.unitCost + 0.001) return { error: "This work's supplier bill is already paid for these pieces. Remove the payment first." };
    if (last.poId) {
      const [po] = await tx.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, last.poId));
      if (po && po.paid > 0) return { error: `${po.poNo} already has a payment, so it cannot be removed` };
      await tx.delete(schema.purchaseLines).where(eq(schema.purchaseLines.poId, last.poId));
      await tx.delete(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, last.poId));
    }
    if (bill && left <= 0) await tx.delete(schema.ledgerEntries).where(eq(schema.ledgerEntries.ref, ref));
    else if (bill) await tx.update(schema.ledgerEntries).set({ qty: billQty, totalDue: billQty * bill.unitCost }).where(eq(schema.ledgerEntries.ref, ref));
    await tx.execute(sql`DELETE FROM production_receipts WHERE id = ${last.id}`);
    const got = rest.filter((r) => r.workId === id).reduce((s, r) => s + r.qty, 0);
    await tx.execute(sql`UPDATE production_works SET received_qty = ${got}, received_date = ${got > 0 ? last.date : null}::date,
      status = ${got > 0 ? "In Progress" : "Not Started"} WHERE id = ${id}`);
    return { w, qty: last.qty };
  });

  if ("error" in result) redirect(url(back, "error", result.error ?? "Could not undo"));
  await logWork(session.name, "Edited", { key: `w${id}`, type: result.w.type, sku: result.w.sku }, `Undid receipt of ${result.qty}`);
  refresh();
  redirect(url(back, "ok", `Undid receipt of ${result.qty}`));
}
