"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { num, STAGE_STATUSES, str, today } from "@/lib/util";
import { ensureWorksTable, getWorkers, getWorks, setWorker } from "@/lib/production-works";
import { logWork } from "@/lib/production-log";
import { getFieldSettings, setFields } from "@/lib/production-fields";
import { deleteSkuWorkRates, getSkuWorkRates, setSkuWorkRate } from "@/lib/sku-work-rates";
import { requireProduction } from "@/lib/production-access";
import { fieldsFor, unitPrice, workName, workRows, workTypes, type WorkRow } from "@/lib/work-rows";
import { sql } from "drizzle-orm";
import { FINISH, STORE, averageCosts, flowEdges, poolKey, pools, sourcesOf, storeMoves, type Costs } from "@/lib/flow";
import { ensureFlowTables, getFlowConfig, loadFlow, setSkuSupplier } from "@/lib/flow-data";

/** Back to the production log with the filters the user had. */
const logUrl = (query: string) => (query ? `/production?${new URLSearchParams(query)}` : "/production");

/** The rows of one batch (sewing and printing) or of one single work, as the log shows them. */
async function rowsOf(kind: "batch" | "work", id: number): Promise<WorkRow[]> {
  const batches = kind === "batch" ? await db.select().from(schema.productionBatches).where(eq(schema.productionBatches.id, id)) : [];
  const works = kind === "work" ? (await getWorks()).filter((w) => w.id === id) : [];
  return workRows(batches, works, await getWorkers());
}

const describe = (r: WorkRow, supplier: string) =>
  `Date ${r.date} · qty ${r.qty} · rate ${r.rate} · supplier ${supplier || "—"} · worker ${r.worker || "—"} · ${r.status}`;

async function supplierName(id: number | null): Promise<string> {
  if (!id) return "";
  const [s] = await db.select({ name: schema.suppliers.name }).from(schema.suppliers).where(eq(schema.suppliers.id, id)).limit(1);
  return s?.name ?? "";
}

export async function createWork(f: FormData) {
  const session = await requireProduction("production-log");
  const type = workName(str(f, "type")).slice(0, 40), sku = str(f, "sku").slice(0, 60), qty = num(f, "qty");
  if (!type || !sku || qty <= 0) redirect("/production?error=Work%2C+SKU+and+quantity+required");
  const [item] = await db.select().from(schema.items).where(eq(schema.items.sku, sku)).limit(1);
  await ensureWorksTable();
  const use = fieldsFor(await getFieldSettings(), type);
  const supplierId = use.supplier ? Number(f.get("supplierId")) || null : null;
  const worker = use.worker ? str(f, "worker") : "";
  const source = str(f, "source");
  const fail = (message: string): never => redirect(`/production?${new URLSearchParams({ work: type, error: message })}`);
  if (type === STORE || type === FINISH) fail(`"${type}" is a reserved name`);
  if (!sourcesOf(flowEdges([type], await getFlowConfig()), type).includes(source)) fail("Choose the source fabric");
  await ensureFlowTables();
  // The rate is never taken from the form.
  const [ref] = (await db.select().from(schema.skuProductionRefs)).filter((r) => r.sku.trim().toLowerCase() === sku.trim().toLowerCase());
  const own = (await getSkuWorkRates())[sku.trim().toLowerCase()];
  const price = unitPrice(type, { sewUnitCost: ref?.sewUnitCost ?? 0, printRate: ref?.printRate ?? 0, fabricPerUnit: ref?.fabricPerUnit ?? 0, works: own }, use.rate, use.perGoj);
  // Sewing and printing are paid work: refuse rather than record a ৳0 bill.
  if ((type === "Sewing" || type === "Printing") && price.missing) redirect(`/production?${new URLSearchParams({ work: type, error: `${price.missing} (${sku}). Add it there first.` })}`);
  // Check what the source still holds and take it in one step, so two people cannot take the same cloth.
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('production-flow'))`);
    const flow = await loadFlow(tx);
    const { works, receipts, purchases } = flow;
    const key = poolKey(source, sku);
    let fabricId = ref?.fabricId ?? 0;
    let gpp = ref?.fabricPerUnit ?? 0;
    let costsIn: Costs = {};
    if (source === STORE) {
      if (!fabricId || !(gpp > 0)) return { error: `Set the fabric and goj per piece for ${sku} in SKU Fabric Need first` };
      const have = storeMoves(fabricId, flow).left;
      if (qty * gpp > have + 0.001) return { error: `Only ${have} goj in the store: enough for ${Math.max(0, Math.floor(have / gpp))} pcs` };
      const priced = purchases.filter((p) => p.fabricId === fabricId && p.unitPrice > 0);
      const goj = priced.reduce((s, p) => s + p.qty, 0);
      const perGoj = goj > 0 ? priced.reduce((s, p) => s + p.qty * p.unitPrice, 0) / goj : 0;
      costsIn = { Fabric: perGoj * gpp };
    } else {
      const have = pools(works, receipts, flow.pieceWaste).get(key) ?? 0;
      if (qty > have + 0.001) return { error: `Only ${have} pcs of ${sku} are ready from ${source}` };
      const byId = new Map(works.map((w) => [w.id, w]));
      const lots = receipts.filter((r) => !r.finished && byId.has(r.workId) && poolKey(byId.get(r.workId)!.type, byId.get(r.workId)!.sku) === key);
      costsIn = averageCosts(lots);
      const from = byId.get(lots.at(-1)?.workId ?? 0);
      fabricId = from?.fabricId ?? fabricId;
      gpp = from?.gojPerPiece ?? gpp;
    }
    const [row] = Array.from(await tx.execute(sql`INSERT INTO production_works (date, work_type, sku, item_name, supplier_id, qty, rate, fabric_per_unit)
      VALUES (${str(f, "date") || today()}, ${type}, ${sku}, ${item?.name ?? ""}, ${supplierId}, ${qty}, ${price.rate}, ${price.goj ? price.perPiece : 0}) RETURNING id`)) as Record<string, unknown>[];
    await tx.execute(sql`INSERT INTO production_flow (work_id, source, fabric_id, goj_per_piece, costs_in)
      VALUES (${Number(row.id)}, ${source}, ${fabricId}, ${gpp}, ${JSON.stringify(costsIn)})`);
    return { id: Number(row.id) };
  });
  if ("error" in result) fail(result.error ?? "Could not add the work");
  const added = { id: (result as { id: number }).id };
  if (worker) await setWorker(`w${added.id}`, worker);
  for (const r of await rowsOf("work", Number(added.id))) await logWork(session.name, "Added", r, describe(r, await supplierName(r.supplierId)));
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  redirect(logUrl(new URLSearchParams({ work: type }).toString()));
}

/** Worker's name of one row; kept apart from the status so editing it never touches received dates or bills. */
export async function saveWorker(f: FormData) {
  const session = await requireProduction("production-log");
  const key = str(f, "key");
  if (/^[spw]\d+$/.test(key)) {
    const find = async () => (await rowsOf(key.startsWith("w") ? "work" : "batch", Number(key.slice(1)))).find((r) => r.key === key);
    const before = await find();
    await setWorker(key, str(f, "worker"));
    const after = await find();
    if (before && after && before.worker !== after.worker) await logWork(session.name, "Edited", after, `Worker: ${before.worker || "—"} → ${after.worker || "—"}`);
  }
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  redirect(logUrl(str(f, "back")));
}

/** Which kinds of work use a supplier and a worker. Names already saved are only hidden, never removed. */
export async function saveFieldSettings(f: FormData) {
  const session = await requireProduction("production-log");
  const current = await getFieldSettings();
  const supplierOn = new Set(f.getAll("supplier").map(String)), workerOn = new Set(f.getAll("worker").map(String));
  const onOff = (v: boolean) => (v ? "on" : "off");
  for (const type of f.getAll("types").map((t) => workName(String(t)).slice(0, 40)).filter(Boolean)) {
    const was = fieldsFor(current, type), supplier = supplierOn.has(type), worker = workerOn.has(type);
    const rate = f.has(`rate:${type}`) ? Math.max(0, num(f, `rate:${type}`)) : was.rate;
    const perGoj = f.has(`basis:${type}`) ? str(f, `basis:${type}`) === "goj" : was.perGoj;
    if (was.supplier === supplier && was.worker === worker && was.rate === rate && was.perGoj === perGoj) continue;
    await setFields(type, supplier, worker, rate, perGoj);
    await logWork(session.name, "Edited", { key: "", type, sku: "" }, `Settings: supplier ${onOff(supplier)}, worker ${onOff(worker)}, rate ${rate} per ${perGoj ? "goj" : "qty"}`);
  }
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  redirect(logUrl(str(f, "back")));
}

/** A new kind of work, listed with its own filter button before any entry exists. */
export async function addWorkType(f: FormData) {
  const session = await requireProduction("production-log");
  const type = workName(str(f, "newWork")).slice(0, 40);
  if (!type) redirect("/production?error=Type+a+work+name");
  if (type === STORE || type === FINISH) redirect("/production?error=That+name+is+reserved");
  if (!workTypes(await getWorks(), await getFieldSettings()).includes(type)) {
    await setFields(type, f.get("useSupplier") === "1", f.get("useWorker") === "1", Math.max(0, num(f, "newRate")), str(f, "newBasis") !== "qty");
    await logWork(session.name, "Added", { key: "", type, sku: "" }, "New work");
  }
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  redirect(logUrl(new URLSearchParams({ work: type }).toString()));
}

/** Change the supplier of one row. An unpaid bill moves with it; a bill with money paid on it stays put. */
export async function saveSupplier(f: FormData) {
  const session = await requireProduction("production-log");
  const key = str(f, "key"), back = str(f, "back");
  const fail = (message: string) => `/production?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(back)), error: message })}`;
  if (!/^[spw]\d+$/.test(key)) redirect(logUrl(back));
  const id = Number(key.slice(1)), supplierId = Number(f.get("supplierId")) || null;
  const row = (await rowsOf(key.startsWith("w") ? "work" : "batch", id)).find((r) => r.key === key);
  if (!row || row.supplierId === supplierId) redirect(logUrl(back));
  if (row.stage && !supplierId) redirect(fail("Choose a supplier for this batch work"));

  const ref = `PRD-${key[0].toUpperCase()}-${id}`;
  const [bill] = await db.select().from(schema.ledgerEntries).where(eq(schema.ledgerEntries.ref, ref)).limit(1);
  if (bill && bill.amountPaid > 0) redirect(fail("Supplier not changed: this bill already has a payment. Remove the payment in Supplier Ledger first."));

  if (row.stage === "print") await db.update(schema.productionBatches).set({ printSupplierId: supplierId }).where(eq(schema.productionBatches.id, id));
  else if (row.stage === "sew") await db.update(schema.productionBatches).set({ sewSupplierId: supplierId }).where(eq(schema.productionBatches.id, id));
  else {
    await ensureWorksTable();
    await db.execute(sql`UPDATE production_works SET supplier_id = ${supplierId} WHERE id = ${id}`);
  }

  if (bill && supplierId) await db.update(schema.ledgerEntries).set({ supplierId }).where(eq(schema.ledgerEntries.ref, ref));
  else if (bill) await db.delete(schema.ledgerEntries).where(eq(schema.ledgerEntries.ref, ref));
  else if (supplierId && (row.status === "Done" || (!row.stage && row.receivedQty > 0))) {
    // A single work is billed for what has been received, in goj or pieces as its rate is.
    const qty = row.stage === "sew" ? row.receivedQty || row.qty : row.stage ? row.billQty : (row.receivedQty || row.qty) * (row.billQty / row.qty);
    const description = row.stage ? `${row.type} batch #${id}` : `${row.type} work #${id}`;
    await upsertLedger(ref, row.date, supplierId, row.sku, description, qty, row.rate, qty * row.rate);
  }

  await logWork(session.name, "Edited", row, `Supplier: ${(await supplierName(row.supplierId)) || "—"} → ${(await supplierName(supplierId)) || "—"}`);
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  revalidatePath("/ledger");
  redirect(logUrl(back));
}

async function isFlowWork(id: number): Promise<boolean> {
  await ensureFlowTables();
  return Array.from(await db.execute(sql`SELECT 1 FROM production_flow WHERE work_id = ${id}`)).length > 0;
}

/** Deletes a work with its receipts and automatic purchase orders, unless that would take away something in use. */
async function removeFromFlow(id: number): Promise<string> {
  await ensureFlowTables();
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('production-flow'))`);
    const { works, receipts, pieceWaste } = await loadFlow(tx);
    const w = works.find((x) => x.id === id);
    if (w) {
      const rest = receipts.filter((r) => r.workId !== id);
      if ((pools(works.filter((x) => x.id !== id), rest, pieceWaste).get(poolKey(w.type, w.sku)) ?? 0) < 0) {
        return "These pieces are already used by a later work or entered as wastage. Remove that first.";
      }
      const poIds = receipts.filter((r) => r.workId === id && r.poId).map((r) => r.poId!);
      for (const poId of poIds) {
        const [po] = await tx.select().from(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, poId));
        if (po && po.paid > 0) return `${po.poNo} already has a payment, so this work cannot be deleted`;
      }
      for (const poId of poIds) {
        await tx.delete(schema.purchaseLines).where(eq(schema.purchaseLines.poId, poId));
        await tx.delete(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, poId));
      }
      await tx.execute(sql`DELETE FROM production_receipts WHERE work_id = ${id}`);
      await tx.execute(sql`DELETE FROM production_flow WHERE work_id = ${id}`);
    }
    await tx.execute(sql`DELETE FROM production_works WHERE id = ${id}`);
    return "";
  });
}

/** Status of a single work; "Done" writes the supplier's bill (amount paid preserved). */
export async function updateWork(f: FormData) {
  const session = await requireProduction("production-log");
  const id = Number(f.get("id")), status = str(f, "status");
  if (!STAGE_STATUSES.includes(status)) redirect("/production?error=Invalid+status");
  await ensureWorksTable();
  if (await isFlowWork(id)) redirect("/production?error=Use+Receive+for+this+work");
  const done = status === "Done";
  const [before] = await rowsOf("work", id);
  const [w] = Array.from(await db.execute(sql`UPDATE production_works
    SET status = ${status}, received_qty = CASE WHEN ${done}::boolean THEN qty ELSE 0 END, received_date = ${done ? today() : null}::date
    WHERE id = ${id}
    RETURNING date::text AS date, work_type, sku, supplier_id, qty, rate, fabric_per_unit`)) as Record<string, unknown>[];
  if (!w) redirect("/production?error=Work+not+found");
  if (before && before.status !== status) await logWork(session.name, "Edited", before, `Status: ${before.status} → ${status}`);
  if (done && w.supplier_id) {
    const fabric = Number(w.fabric_per_unit) || 0;
    const qty = Number(w.qty) * (fabric > 0 ? fabric : 1), rate = Number(w.rate);
    await upsertLedger(`PRD-W-${id}`, String(w.date), Number(w.supplier_id), String(w.sku), `${w.work_type} work #${id}`, qty, rate, qty * rate);
  }
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  revalidatePath("/ledger");
  redirect(logUrl(str(f, "back")));
}

export async function deleteWork(f: FormData) {
  const session = await requireProduction("production-log");
  const id = Number(f.get("id"));
  if (id > 0) {
    await ensureWorksTable();
    const gone = await rowsOf("work", id);
    const problem = await removeFromFlow(id);
    if (problem) redirect(`/production?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(str(f, "back"))), error: problem })}`);
    for (const r of gone) await logWork(session.name, "Deleted", r, describe(r, await supplierName(r.supplierId)));
    await setWorker(`w${id}`, "");
    await db.delete(schema.ledgerEntries).where(eq(schema.ledgerEntries.ref, `PRD-W-${id}`));
  }
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  revalidatePath("/ledger");
  redirect(logUrl(str(f, "back")));
}

/** Update one stage; on "Done" the supplier ledger entry is created/updated idempotently (amount paid preserved). */
export async function updateStage(f: FormData) {
  const session = await requireProduction("production-log");
  const id = Number(f.get("id")), stage = str(f, "stage"), status = str(f, "status");
  if (!STAGE_STATUSES.includes(status) || !["print", "sew"].includes(stage)) redirect("/production?error=Invalid+stage+update");

  const [b] = await db.select().from(schema.productionBatches).where(eq(schema.productionBatches.id, id)).limit(1);
  if (!b) redirect("/production?error=Batch+not+found");
  const received = num(f, "receivedQty") || b.qty;
  const before = (await rowsOf("batch", id)).find((r) => r.stage === stage);

  if (stage === "print") {
    await db.update(schema.productionBatches).set({
      printStatus: status, printReceivedQty: status === "Done" ? received : 0, printReceivedDate: status === "Done" ? today() : null,
    }).where(eq(schema.productionBatches.id, id));
    if (status === "Done" && b.printSupplierId) {
      const totalFabric = b.qty * b.fabricPerUnit, due = totalFabric * b.printRate;
      await upsertLedger(`PRD-P-${id}`, b.date || today(), b.printSupplierId, b.sku, `Printing batch #${id}`, totalFabric, b.printRate, due);
    }
  } else {
    await db.update(schema.productionBatches).set({
      sewStatus: status, sewReceivedQty: status === "Done" ? received : 0, sewReceivedDate: status === "Done" ? today() : null,
    }).where(eq(schema.productionBatches.id, id));
    if (status === "Done" && b.sewSupplierId) {
      await upsertLedger(`PRD-S-${id}`, b.date || today(), b.sewSupplierId, b.sku, `Sewing batch #${id}`, received, b.sewUnitCost, received * b.sewUnitCost);
    }
  }
  if (before && before.status !== status) await logWork(session.name, "Edited", before, `Batch #${id} status: ${before.status} → ${status}`);
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  revalidatePath("/ledger");
  redirect(logUrl(str(f, "back")));
}

async function upsertLedger(ref: string, date: string, supplierId: number, sku: string, description: string, qty: number, unitCost: number, totalDue: number) {
  await db.insert(schema.ledgerEntries).values({ ref, date, supplierId, sku, description, qty, unitCost, totalDue })
    .onConflictDoUpdate({ target: schema.ledgerEntries.ref, set: { date, qty, unitCost, totalDue, supplierId, description } }); // amountPaid untouched
}

export async function createFabric(f: FormData) {
  await requireSession();
  const name = str(f, "name");
  const returnTo = str(f, "returnTo").startsWith("/") ? str(f, "returnTo") : "/fabrics";
  if (!name) redirect(`${returnTo}?error=Fabric+name+required`);
  try { await db.insert(schema.fabrics).values({ name, unit: str(f, "unit") || "goj" }); }
  catch { redirect(`${returnTo}?error=Fabric+already+exists`); }
  revalidatePath("/fabrics");
  revalidatePath("/fabric-stock");
  redirect(`${returnTo}?ok=Fabric+added`);
}

export async function buyFabric(f: FormData) {
  await requireSession();
  const fabricId = Number(f.get("fabricId")), qty = num(f, "qty");
  const supplierId = Number(f.get("supplierId")) || null;
  const unitPrice = num(f, "unitPrice");
  const date = str(f, "date") || today();
  const note = str(f, "note");
  if (!fabricId || qty <= 0) redirect("/fabrics?error=Choose+fabric+and+quantity");

  const [fab] = await db.select().from(schema.fabrics).where(eq(schema.fabrics.id, fabricId)).limit(1);
  const [inserted] = await db.insert(schema.fabricPurchases).values({
    date, fabricId, supplierId, qty, unitPrice, note,
  }).returning({ id: schema.fabricPurchases.id });

  if (supplierId && unitPrice > 0) {
    await upsertLedger(`FAB-${inserted.id}`, date, supplierId, fab?.name ?? "Fabric", `Fabric purchase: ${fab?.name ?? ""}`, qty, unitPrice, qty * unitPrice);
  }
  revalidatePath("/fabrics");
  revalidatePath("/fabric-stock");
  revalidatePath("/ledger");
  redirect("/fabrics?ok=Fabric+purchase+recorded");
}

export async function updateFabricPurchase(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const fabricId = Number(f.get("fabricId")), qty = num(f, "qty");
  const supplierId = Number(f.get("supplierId")) || null;
  const unitPrice = num(f, "unitPrice");
  const date = str(f, "date") || today();
  const note = str(f, "note");
  if (!id || !fabricId || qty <= 0) redirect("/fabrics?error=Invalid+fabric+purchase");

  const [fab] = await db.select().from(schema.fabrics).where(eq(schema.fabrics.id, fabricId)).limit(1);
  await db.update(schema.fabricPurchases).set({ date, fabricId, supplierId, qty, unitPrice, note }).where(eq(schema.fabricPurchases.id, id));
  if (supplierId && unitPrice > 0) {
    await upsertLedger(`FAB-${id}`, date, supplierId, fab?.name ?? "Fabric", `Fabric purchase: ${fab?.name ?? ""}`, qty, unitPrice, qty * unitPrice);
  }
  revalidatePath("/fabrics");
  revalidatePath("/fabric-stock");
  revalidatePath("/ledger");
  redirect("/fabrics?ok=Fabric+purchase+updated");
}

export async function deleteFabricPurchase(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (id > 0) {
    await db.delete(schema.fabricPurchases).where(eq(schema.fabricPurchases.id, id));
    await db.delete(schema.ledgerEntries).where(eq(schema.ledgerEntries.ref, `FAB-${id}`));
  }
  revalidatePath("/fabrics");
  revalidatePath("/fabric-stock");
  revalidatePath("/ledger");
  redirect("/fabrics?ok=Fabric+purchase+deleted");
}

export async function saveSkuProdRef(f: FormData) {
  await requireSession();
  const sku = str(f, "sku");
  if (!sku) redirect("/production/fabric-need?error=SKU+is+required");
  const fabricId = Number(f.get("fabricId")) || null;
  const fabricPerUnit = num(f, "fabricPerUnit");
  const printRate = num(f, "printRate");
  const sewUnitCost = num(f, "sewUnitCost");
  const notes = str(f, "notes");

  await db.insert(schema.skuProductionRefs).values({
    sku, fabricId, fabricPerUnit, printRate, sewUnitCost, notes,
  }).onConflictDoUpdate({
    target: schema.skuProductionRefs.sku,
    set: { fabricId, fabricPerUnit, printRate, sewUnitCost, notes },
  });
  if (f.has("finishedSupplierId")) await setSkuSupplier(sku, Number(f.get("finishedSupplierId")) || 0);
  for (const [name, value] of f.entries()) {
    if (name.startsWith("workRate:")) await setSkuWorkRate(sku, name.slice("workRate:".length), Number(value) || 0);
  }

  revalidatePath("/production/fabric-need");
  revalidatePath("/production");
  redirect("/production/fabric-need?ok=SKU+production+setup+saved");
}

export async function deleteSkuProdRef(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (id > 0) {
    const [gone] = await db.delete(schema.skuProductionRefs).where(eq(schema.skuProductionRefs.id, id)).returning({ sku: schema.skuProductionRefs.sku });
    if (gone) { await deleteSkuWorkRates(gone.sku); await setSkuSupplier(gone.sku, 0); }
  }
  revalidatePath("/production/fabric-need");
  revalidatePath("/production");
  redirect("/production/fabric-need?ok=Removed");
}

export async function payLedger(f: FormData) {
  await requireSession();
  const id = Number(f.get("id")), amount = num(f, "amount");
  const [e] = await db.select().from(schema.ledgerEntries).where(eq(schema.ledgerEntries.id, id)).limit(1);
  if (e && amount > 0) {
    const applied = Math.min(Math.max(0, e.totalDue - e.amountPaid), amount);
    if (applied > 0) {
      await db.update(schema.ledgerEntries).set({ amountPaid: e.amountPaid + applied }).where(eq(schema.ledgerEntries.id, id));
      await db.insert(schema.supplierPayments).values({
        date: today(),
        supplierId: e.supplierId,
        amount: applied,
        method: "Cash",
        note: `Bill ${e.ref}`,
      });
    }
  }
  revalidatePath("/ledger");
  redirect("/ledger?ok=Payment+recorded");
}

/** Lump-sum partial payment against a supplier's total balance (allocated oldest-bill-first). */
export async function paySupplierLumpSum(f: FormData) {
  await requireSession();
  const supplierId = Number(f.get("supplierId"));
  const amount = num(f, "amount");
  const date = str(f, "date") || today();
  const method = str(f, "method") || "Cash";
  const note = str(f, "note");
  if (!supplierId || amount <= 0) redirect("/ledger?error=Select+supplier+and+enter+valid+amount");

  const entries = await db.select().from(schema.ledgerEntries)
    .where(eq(schema.ledgerEntries.supplierId, supplierId))
    .orderBy(asc(schema.ledgerEntries.date), asc(schema.ledgerEntries.id));

  let remaining = amount;
  await db.transaction(async (tx) => {
    for (const e of entries) {
      if (remaining <= 0) break;
      const due = Math.max(0, e.totalDue - e.amountPaid);
      if (due <= 0) continue;
      const apply = Math.min(due, remaining);
      await tx.update(schema.ledgerEntries).set({ amountPaid: e.amountPaid + apply }).where(eq(schema.ledgerEntries.id, e.id));
      remaining -= apply;
    }
    await tx.insert(schema.supplierPayments).values({
      date, supplierId, amount, method, note,
    });
  });

  revalidatePath("/ledger");
  redirect(`/ledger?supplierId=${supplierId}&ok=${encodeURIComponent(`Recorded payment of ৳${amount}`)}`);
}

export async function updateFabric(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const name = str(f, "name"), unit = str(f, "unit") || "goj";
  if (!id || !name) redirect("/fabric-stock?error=Fabric+name+required");
  try {
    await db.update(schema.fabrics).set({ name, unit }).where(eq(schema.fabrics.id, id));
  } catch {
    redirect("/fabric-stock?error=Fabric+name+already+exists");
  }
  revalidatePath("/fabric-stock");
  revalidatePath("/fabrics");
  redirect("/fabric-stock?ok=Fabric+updated");
}

export async function deleteFabric(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (!id) redirect("/fabric-stock");
  await ensureFlowTables();
  if (Array.from(await db.execute(sql`SELECT 1 FROM fabric_wastage WHERE fabric_id = ${id} LIMIT 1`)).length > 0) {
    redirect("/fabric-stock?error=Cannot+delete+fabric+that+has+wastage+entries");
  }
  const [fp, pb] = await Promise.all([
    db.select({ id: schema.fabricPurchases.id }).from(schema.fabricPurchases).where(eq(schema.fabricPurchases.fabricId, id)).limit(1),
    db.select({ id: schema.productionBatches.id }).from(schema.productionBatches).where(eq(schema.productionBatches.fabricId, id)).limit(1),
  ]);
  if (fp.length > 0 || pb.length > 0) {
    redirect("/fabric-stock?error=Cannot+delete+fabric+that+has+purchase+or+production+history");
  }
  await db.delete(schema.fabrics).where(eq(schema.fabrics.id, id));
  revalidatePath("/fabric-stock");
  revalidatePath("/fabrics");
  redirect("/fabric-stock?ok=Fabric+deleted");
}

export async function deleteBatch(f: FormData) {
  const session = await requireProduction("production-log");
  const id = Number(f.get("id"));
  if (id > 0) {
    const gone = await rowsOf("batch", id);
    await db.delete(schema.productionBatches).where(eq(schema.productionBatches.id, id));
    for (const r of gone) await logWork(session.name, "Deleted", r, `Batch #${id} · ${describe(r, await supplierName(r.supplierId))}`);
    await setWorker(`p${id}`, "");
    await setWorker(`s${id}`, "");
    await db.delete(schema.ledgerEntries).where(eq(schema.ledgerEntries.ref, `PRD-P-${id}`));
    await db.delete(schema.ledgerEntries).where(eq(schema.ledgerEntries.ref, `PRD-S-${id}`));
  }
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  revalidatePath("/fabric-stock");
  revalidatePath("/ledger");
  redirect(str(f, "back") ? logUrl(str(f, "back")) : "/production?ok=Production+batch+deleted");
}

export async function updateLedgerEntry(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (!id) redirect("/ledger?error=Invalid+ledger+entry");
  const date = str(f, "date") || today();
  const sku = str(f, "sku");
  const description = str(f, "description");
  const qty = num(f, "qty");
  const unitCost = num(f, "unitCost");
  const totalDue = num(f, "totalDue");
  const amountPaid = num(f, "amountPaid");
  await db.update(schema.ledgerEntries).set({
    date, sku, description, qty, unitCost, totalDue, amountPaid,
  }).where(eq(schema.ledgerEntries.id, id));
  revalidatePath("/ledger");
  redirect("/ledger?ok=Ledger+entry+updated");
}

export async function deleteLedgerEntry(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (id > 0) await db.delete(schema.ledgerEntries).where(eq(schema.ledgerEntries.id, id));
  revalidatePath("/ledger");
  redirect("/ledger?ok=Ledger+entry+deleted");
}

export async function deleteSupplierPayment(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (id > 0) await db.delete(schema.supplierPayments).where(eq(schema.supplierPayments.id, id));
  revalidatePath("/ledger");
  redirect("/ledger?ok=Payment+history+record+deleted");
}
