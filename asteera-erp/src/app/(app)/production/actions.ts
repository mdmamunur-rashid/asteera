"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { num, STAGE_STATUSES, str, today } from "@/lib/util";
import { ensureWorksTable, setWorker } from "@/lib/production-works";
import { workName } from "@/lib/work-rows";
import { sql } from "drizzle-orm";

/** Back to the production log, staying on the work filter the user was on. */
const logUrl = (work: string) => (work ? `/production?work=${encodeURIComponent(work)}` : "/production");

export async function createWork(f: FormData) {
  await requireSession();
  const type = workName(str(f, "type")).slice(0, 40), sku = str(f, "sku").slice(0, 60), qty = num(f, "qty");
  if (!type || !sku || qty <= 0) redirect("/production?error=Work%2C+SKU+and+quantity+required");
  const [item] = await db.select().from(schema.items).where(eq(schema.items.sku, sku)).limit(1);
  await ensureWorksTable();
  const [added] = Array.from(await db.execute(sql`INSERT INTO production_works (date, work_type, sku, item_name, supplier_id, qty, rate)
    VALUES (${str(f, "date") || today()}, ${type}, ${sku}, ${item?.name ?? ""}, ${Number(f.get("supplierId")) || null}, ${qty}, ${num(f, "rate")}) RETURNING id`)) as Record<string, unknown>[];
  if (str(f, "worker")) await setWorker(`w${added.id}`, str(f, "worker"));
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  redirect(logUrl(type));
}

/** Worker's name of one row; kept apart from the status so editing it never touches received dates or bills. */
export async function saveWorker(f: FormData) {
  await requireSession();
  const key = str(f, "key");
  if (/^[spw]\d+$/.test(key)) await setWorker(key, str(f, "worker"));
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  redirect(logUrl(str(f, "work")));
}

/** Status of a single work; "Done" writes the supplier's bill (amount paid preserved). */
export async function updateWork(f: FormData) {
  await requireSession();
  const id = Number(f.get("id")), status = str(f, "status");
  if (!STAGE_STATUSES.includes(status)) redirect("/production?error=Invalid+status");
  await ensureWorksTable();
  const done = status === "Done";
  const [w] = Array.from(await db.execute(sql`UPDATE production_works
    SET status = ${status}, received_qty = CASE WHEN ${done}::boolean THEN qty ELSE 0 END, received_date = ${done ? today() : null}::date
    WHERE id = ${id}
    RETURNING date::text AS date, work_type, sku, supplier_id, qty, rate`)) as Record<string, unknown>[];
  if (!w) redirect("/production?error=Work+not+found");
  if (done && w.supplier_id) {
    const qty = Number(w.qty), rate = Number(w.rate);
    await upsertLedger(`PRD-W-${id}`, String(w.date), Number(w.supplier_id), String(w.sku), `${w.work_type} work #${id}`, qty, rate, qty * rate);
  }
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  revalidatePath("/ledger");
  redirect(logUrl(str(f, "work")));
}

export async function deleteWork(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (id > 0) {
    await ensureWorksTable();
    await db.execute(sql`DELETE FROM production_works WHERE id = ${id}`);
    await setWorker(`w${id}`, "");
    await db.delete(schema.ledgerEntries).where(eq(schema.ledgerEntries.ref, `PRD-W-${id}`));
  }
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  revalidatePath("/ledger");
  redirect(logUrl(str(f, "work")));
}

export async function createBatch(f: FormData) {
  await requireSession();
  const sku = str(f, "sku"), qty = num(f, "qty");
  if (!sku || qty <= 0) redirect("/production?error=SKU+and+quantity+required");
  const [item] = await db.select().from(schema.items).where(eq(schema.items.sku, sku)).limit(1);
  const [batch] = await db.insert(schema.productionBatches).values({
    date: str(f, "date") || today(), sku, itemName: item?.name ?? str(f, "itemName"),
    fabricId: Number(f.get("fabricId")) || null, qty, fabricPerUnit: num(f, "fabricPerUnit"),
    printSupplierId: Number(f.get("printSupplierId")) || null, printRate: num(f, "printRate"),
    sewSupplierId: Number(f.get("sewSupplierId")) || null, sewUnitCost: num(f, "sewUnitCost"),
  }).returning({ id: schema.productionBatches.id });
  if (str(f, "printWorker")) await setWorker(`p${batch.id}`, str(f, "printWorker"));
  if (str(f, "sewWorker")) await setWorker(`s${batch.id}`, str(f, "sewWorker"));
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  revalidatePath("/fabric-stock");
  redirect("/production?ok=Batch+created");
}

/** Update one stage; on "Done" the supplier ledger entry is created/updated idempotently (amount paid preserved). */
export async function updateStage(f: FormData) {
  await requireSession();
  const id = Number(f.get("id")), stage = str(f, "stage"), status = str(f, "status");
  if (!STAGE_STATUSES.includes(status) || !["print", "sew"].includes(stage)) redirect("/production?error=Invalid+stage+update");

  const [b] = await db.select().from(schema.productionBatches).where(eq(schema.productionBatches.id, id)).limit(1);
  if (!b) redirect("/production?error=Batch+not+found");
  const received = num(f, "receivedQty") || b.qty;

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
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  revalidatePath("/ledger");
  redirect(logUrl(str(f, "work")));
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

  revalidatePath("/production/fabric-need");
  revalidatePath("/production");
  redirect("/production/fabric-need?ok=SKU+production+setup+saved");
}

export async function deleteSkuProdRef(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (id > 0) await db.delete(schema.skuProductionRefs).where(eq(schema.skuProductionRefs.id, id));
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
  await requireSession();
  const id = Number(f.get("id"));
  if (id > 0) {
    await db.delete(schema.productionBatches).where(eq(schema.productionBatches.id, id));
    await setWorker(`p${id}`, "");
    await setWorker(`s${id}`, "");
    await db.delete(schema.ledgerEntries).where(eq(schema.ledgerEntries.ref, `PRD-P-${id}`));
    await db.delete(schema.ledgerEntries).where(eq(schema.ledgerEntries.ref, `PRD-S-${id}`));
  }
  revalidatePath("/production");
  revalidatePath("/production/daily-sewing");
  revalidatePath("/fabric-stock");
  revalidatePath("/ledger");
  redirect("/production?ok=Production+batch+deleted");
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
