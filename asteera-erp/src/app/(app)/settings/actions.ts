"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { ensureFlowTables } from "@/lib/flow-data";
import { ensureWorkersTable, ensureWorksTable } from "@/lib/production-works";
import { canAccess, requireSession } from "@/lib/auth";
import { normalizeLogoUrl, setSetting } from "@/lib/settings";
import { syncFromGoogleSheets } from "@/lib/sheets-sync";
import { ORDER_STATUSES, str } from "@/lib/util";
import { V2_DEFAULT_HOST, V2_HOST_KEY, v2RefreshKey } from "@/lib/pathao-v2";
import { PATHAO_EVENTS, SAME_AS_PATHAO, webhookMapKey, webhookOffKey } from "@/lib/pathao-webhook";

async function requireSettingsAccess() {
  const s = await requireSession();
  if (!canAccess(s, "settings")) redirect("/?error=Access+denied");
}

export async function saveBranding(f: FormData) {
  await requireSettingsAccess();
  const id = Number(f.get("id"));
  const name = str(f, "name"), address = str(f, "address"), logoUrl = normalizeLogoUrl(str(f, "logoUrl")), phone = str(f, "phone");
  if (!name) redirect("/settings?error=Brand+name+required");

  if (id > 0) {
    await db.update(schema.brandings).set({ name, address, logoUrl, phone }).where(eq(schema.brandings.id, id));
  } else {
    try {
      await db.insert(schema.brandings).values({ name, address, logoUrl, phone, isDefault: 0 });
    } catch {
      redirect("/settings?error=Brand+name+already+exists");
    }
  }
  revalidatePath("/", "layout");
  redirect("/settings?ok=Brand+saved");
}

export async function setDefaultBrand(f: FormData) {
  await requireSettingsAccess();
  const id = Number(f.get("id"));
  await db.update(schema.brandings).set({ isDefault: 0 });
  await db.update(schema.brandings).set({ isDefault: 1 }).where(eq(schema.brandings.id, id));
  revalidatePath("/", "layout");
  redirect("/settings?ok=Default+logo+and+brand+updated");
}

export async function deleteBranding(f: FormData) {
  await requireSettingsAccess();
  const id = Number(f.get("id"));
  await db.delete(schema.brandings).where(eq(schema.brandings.id, id));
  revalidatePath("/settings");
  redirect("/settings?ok=Brand+removed");
}

export async function saveSheetConfig(f: FormData) {
  await requireSettingsAccess();
  await setSetting("inv_sheet_id", str(f, "inv_sheet_id"));
  await setSetting("order_sheet_id", str(f, "order_sheet_id"));
  await setSetting("prod_sheet_id", str(f, "prod_sheet_id"));
  revalidatePath("/settings");
  redirect("/settings?ok=Sheet+IDs+saved");
}

export async function runSheetSync() {
  await requireSettingsAccess();
  const res = await syncFromGoogleSheets();
  revalidatePath("/", "layout");
  if (!res.ok) redirect(`/settings?error=${encodeURIComponent(res.message)}`);
  redirect(`/settings?ok=${encodeURIComponent(res.message)}`);
}

export async function makeStandalone() {
  await requireSettingsAccess();
  await setSetting("standalone_mode", "true");
  await setSetting("inv_sheet_id", "");
  await setSetting("order_sheet_id", "");
  await setSetting("prod_sheet_id", "");
  revalidatePath("/", "layout");
  redirect("/settings?ok=System+is+now+Standalone.+Google+Sheets+disconnected.");
}

/** Irreversible: removes every order and its dependent rows. Requires typing DELETE ALL ORDERS. */
export async function deleteAllOrderData(f: FormData) {
  await requireSettingsAccess();
  if (str(f, "confirm") !== "DELETE ALL ORDERS") {
    redirect("/settings?error=Confirmation+text+did+not+match.+No+data+was+deleted.");
  }
  await db.transaction(async (tx) => {
    await tx.delete(schema.orderLines);
    await tx.delete(schema.orderReturns);
    await tx.delete(schema.courierIssues);
    await tx.delete(schema.orders);
  });
  await setSetting("standalone_mode", "true");
  await setSetting("inv_sheet_id", "");
  await setSetting("order_sheet_id", "");
  await setSetting("prod_sheet_id", "");
  revalidatePath("/", "layout");
  redirect("/settings?ok=All+order+data+deleted+and+Google+Sheets+disconnected.");
}

/** Irreversible: deletes all stock purchases, fabrics, production batches, supplier ledgers, supplier payments, and suppliers (keeps product SKU catalog, brands, users & settings). */
export async function resetStockLedgerSuppliers(f: FormData) {
  await requireSettingsAccess();
  if (str(f, "confirm") !== "RESET STOCK AND LEDGER") {
    redirect("/settings?error=Confirmation+text+did+not+match.+No+data+was+deleted.");
  }
  await ensureWorksTable();
  await ensureWorkersTable();
  await ensureFlowTables();
  await db.transaction(async (tx) => {
    await tx.execute(sql`DELETE FROM production_flow`);
    await tx.execute(sql`DELETE FROM production_receipts`);
    await tx.execute(sql`DELETE FROM fabric_wastage`);
    await tx.execute(sql`DELETE FROM piece_wastage`);
    await tx.execute(sql`DELETE FROM sku_suppliers`);
    await tx.execute(sql`DELETE FROM production_works`);
    await tx.execute(sql`DELETE FROM production_workers`);
    await tx.delete(schema.purchaseLines);
    await tx.delete(schema.purchaseOrders);
    await tx.delete(schema.fabricPurchases);
    await tx.delete(schema.productionBatches);
    await tx.delete(schema.fabrics);
    await tx.delete(schema.supplierPayments);
    await tx.delete(schema.ledgerEntries);
    await tx.delete(schema.suppliers);
  });
  revalidatePath("/", "layout");
  redirect("/settings?ok=All+stock,+production,+ledger+and+supplier+data+deleted+for+a+fresh+start.");
}

/** Every table that holds day-to-day entries. Lists of people, products, suppliers, fabrics, rates and setup are not here. */
const ENTRY_TABLES = [
  // orders and what hangs off them
  "order_lines", "order_returns", "courier_issues", "issue_pings", "order_costs", "order_custom_cells", "order_cell_meta",
  "order_cell_formulas", "order_pathao_loc", "courier_settlements", "edit_log", "orders",
  // purchases, fabric, production and supplier ledger
  "purchase_lines", "purchase_orders", "fabric_purchases", "fabric_wastage", "piece_wastage", "fabric_counts", "production_flow", "production_receipts",
  "production_works", "production_workers", "production_batches", "production_log", "ledger_entries", "supplier_payments",
  // HRM
  "hr_advances", "hr_attendance", "hr_salaries", "hr_payments", "hr_commission_orders",
  // money
  "expense_company", "expenses", "campaign_rates", "campaigns", "cash_transactions",
];

/** Irreversible: empties every entry so all figures start from zero. Admin only; requires typing FRESH START. */
export async function freshStart(f: FormData) {
  const s = await requireSession();
  if (s.role !== "admin") redirect("/settings?error=Only+an+admin+can+do+this");
  if (str(f, "confirm") !== "FRESH START") redirect("/settings?error=Confirmation+text+did+not+match.+No+data+was+deleted.");
  await db.transaction(async (tx) => {
    for (const table of ENTRY_TABLES) {
      // Some tables are only created when their page is first used.
      const [found] = Array.from(await tx.execute(sql`SELECT to_regclass(${table}) IS NOT NULL AS yes`)) as { yes: boolean }[];
      if (found.yes) await tx.execute(sql.raw(`DELETE FROM ${table}`));
    }
    await tx.update(schema.cashAccounts).set({ balance: 0 });
  });
  // Sheet sync would bring the old rows straight back.
  await setSetting("standalone_mode", "true");
  await setSetting("inv_sheet_id", "");
  await setSetting("order_sheet_id", "");
  await setSetting("prod_sheet_id", "");
  revalidatePath("/", "layout");
  redirect("/settings?ok=Fresh+start+done:+all+entries+are+cleared.");
}

export async function reconnectSheets() {
  await requireSettingsAccess();
  await setSetting("standalone_mode", "false");
  revalidatePath("/", "layout");
  redirect("/settings?ok=Sheet+sync+re-enabled.");
}

/** Per-merchant Pathao webhook: store the events that are switched OFF (unticked). */
export async function saveWebhookEvents(f: FormData) {
  await requireSettingsAccess();
  const id = Number(f.get("id"));
  if (!(id > 0)) redirect("/settings?error=Invalid+merchant");
  const off = PATHAO_EVENTS.filter((e) => f.get(`ev_${e.event}`) !== "on").map((e) => e.event);
  const map: Record<string, string> = {};
  for (const e of PATHAO_EVENTS) {
    const st = String(f.get(`st_${e.event}`) ?? "");
    if (st && st !== e.status && (ORDER_STATUSES.includes(st) || st === SAME_AS_PATHAO)) map[e.event] = st; // store only changes from the default
  }
  await setSetting(webhookOffKey(id), JSON.stringify(off));
  await setSetting(webhookMapKey(id), JSON.stringify(map));
  revalidatePath("/settings");
  redirect("/settings?ok=Webhook+status+handling+saved");
}

export async function savePathaoV2(f: FormData) {
  await requireSettingsAccess();
  await setSetting(V2_HOST_KEY, str(f, "v2_host").replace(/\/+$/, "") || V2_DEFAULT_HOST);
  for (const [k, v] of f.entries()) {
    const m = /^rt_(\d+)$/.exec(k);
    const val = String(v ?? "").replace(/[\s"']/g, ""); // a copied token may carry line breaks or quotes
    if (m && val) { await setSetting(v2RefreshKey(Number(m[1])), val); await setSetting(`pathao_v2_access_${m[1]}`, ""); }
    const c = /^clear_(\d+)$/.exec(k);
    if (c && v === "on") { await setSetting(v2RefreshKey(Number(c[1])), ""); await setSetting(`pathao_v2_access_${c[1]}`, ""); }
  }
  revalidatePath("/settings");
  redirect("/settings?ok=Pathao+v2+settings+saved");
}

export async function saveSignature(f: FormData) {
  await requireSettingsAccess();
  await setSetting("authorized_signature_url", str(f, "authorized_signature_url"));
  revalidatePath("/settings");
  revalidatePath("/sales");
  redirect("/settings?ok=Invoice+signature+updated");
}
