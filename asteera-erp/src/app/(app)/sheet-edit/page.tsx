import Link from "next/link";
import { asc, desc, eq, inArray, like, ne, or } from "drizzle-orm";
import { db, schema } from "@/db";
import type { DupOrder } from "@/components/DuplicatesModalClient";
import OrderSheetClient, { type OrderSheetRow, type SheetLayout, type SkuCatalogEntry } from "@/components/OrderSheetClient";
import SheetGridClient, { type SheetColumn } from "@/components/SheetGridClient";
import { detectDistrict } from "@/lib/bd-districts";
import { last10 } from "@/lib/util";
import { getCostMap } from "@/lib/order-costs";
import { getStaffNames } from "@/lib/payroll-data";
import { canSeeCost, getSession } from "@/lib/auth";
import { getCustomCells, SHEET_LAYOUT_KEY } from "@/lib/order-custom";
import { getFormulas } from "@/lib/order-formulas";
import { getCellMeta } from "@/lib/order-cell-meta";
import { cleanRules, COND_RULES_KEY, type CondRule } from "@/lib/cond-format";
import { getSettingsMap } from "@/lib/settings";
import { acceptDuplicate, bulkOrderAction, deleteOrder } from "../sales/actions";
import { generateBills, saveSheetChanges } from "./actions";

export const dynamic = "force-dynamic";

export default async function SheetEditPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string; ok?: string; error?: string }>;
}) {
  const { tab: rawTab, q, ok, error } = await searchParams;
  const tab = rawTab === "orders" || rawTab === "purchases" ? rawTab : "inventory";
  const term = q ? `%${q}%` : null;

  if (tab === "orders") {
    // Website orders (status = '') go directly to Order Sheet; unreviewed moderator entries (status = 'New') wait on brand pages until approved
    const [orders, allItems, costMap, customMap, settingsMap, initialFormulas, initialMeta] = await Promise.all([
      db.select().from(schema.orders).where(ne(schema.orders.status, "New")).orderBy(desc(schema.orders.id)),
      db.select({ sku: schema.items.sku, name: schema.items.name, size: schema.items.size, salePrice: schema.items.salePrice })
        .from(schema.items).orderBy(asc(schema.items.sku)),
      getCostMap(),
      getCustomCells(),
      getSettingsMap(),
      getFormulas(),
      getCellMeta(),
    ]);
    const staff = await getStaffNames();
    let initialLayout: SheetLayout = { order: [], hidden: [], custom: [] };
    try {
      const raw = JSON.parse(settingsMap[SHEET_LAYOUT_KEY] || "{}");
      initialLayout = { order: Array.isArray(raw.order) ? raw.order : [], hidden: Array.isArray(raw.hidden) ? raw.hidden : [], custom: Array.isArray(raw.custom) ? raw.custom : [], dropdowns: raw.dropdowns && typeof raw.dropdowns === "object" ? raw.dropdowns : {} };
    } catch { /* default layout */ }

    let initialRules: CondRule[] = [];
    try { initialRules = cleanRules(JSON.parse(settingsMap[COND_RULES_KEY] || "[]")); } catch { /* no rules */ }

    // Moderator entries still waiting for review (status New) are not sheet rows, but they ARE duplicates of sheet orders
    // (the Sales page counts them), so they take part in duplicate detection too.
    const pendingNew = await db.select().from(schema.orders).where(eq(schema.orders.status, "New")).orderBy(desc(schema.orders.id)).limit(400);
    const orderIds = [...orders, ...pendingNew].map((o) => o.id);
    const lines = orderIds.length > 0
      ? await db.select({
          orderId: schema.orderLines.orderId,
          sku: schema.items.sku,
          name: schema.items.name,
          size: schema.items.size,
          qty: schema.orderLines.qty,
          price: schema.orderLines.price,
        })
          .from(schema.orderLines)
          .innerJoin(schema.items, eq(schema.items.id, schema.orderLines.itemId))
          .where(inArray(schema.orderLines.orderId, orderIds))
      : [];

    const linesByOrder = new Map<number, typeof lines>();
    for (const l of lines) {
      const arr = linesByOrder.get(l.orderId) ?? [];
      arr.push(l);
      linesByOrder.set(l.orderId, arr);
    }

    const initialRows: OrderSheetRow[] = orders.map((o, idx) => {
      const oLines = linesByOrder.get(o.id) ?? [];
      const fallbackSkus = oLines.map((l) => l.sku).join(", ");
      const fallbackNames = oLines.map((l) => l.name).join(" / ");
      const fallbackQtys = oLines.map((l) => String(l.qty)).join(", ");
      const fallbackSizes = oLines.map((l) => l.size).filter(Boolean).join(" / ");
      return {
        id: o.id,
        queryNo: o.queryNo || String(orders.length - idx),
        websiteOrderNo: o.websiteOrderNo,
        initiateBy: o.initiateBy,
        pageName: o.pageName,
        date: o.date,
        productNameList: o.productNameList || fallbackNames,
        productSku: o.productSku || fallbackSkus,
        productQty: o.productQty || fallbackQtys,
        size: o.size || fallbackSizes,
        total: o.total,
        deliveryCharge: o.deliveryCharge,
        paid: o.paid,
        discount: o.discount,
        cod: o.status === "Cancelled" ? 0 : Math.max(0, o.total - o.paid),
        note: o.note,
        paymentMode: o.paymentMode,
        customerName: o.customerName,
        phone: o.phone,
        address: o.address,
        district: o.district || detectDistrict(o.address),
        status: o.status,
        courier: o.courier,
        invoiceNo: o.invoiceNo,
        trackingNo: o.trackingNo,
        billDate: o.billDate,
        courierFee: costMap.get(o.id)?.deliveryFee ?? 0,
        feeEst: costMap.get(o.id)?.feeEstimated ? 1 : 0,
        pathaoDiscount: costMap.get(o.id)?.discount ?? 0,
        codCharge: costMap.get(o.id)?.codCharge ?? 0,
        courierCost: costMap.get(o.id)?.courier ?? 0,
        courierPayable: 0, // worked out in the sheet
        ...(customMap.get(o.id) ?? {}),
        courierPaid: o.courierPaid,
        dupAccepted: o.dupAccepted,
      };
    });

    const dupOrdersByPhone10: Record<string, DupOrder[]> = {};
    for (const o of [...orders, ...pendingNew]) {
      const p10 = last10(o.phone);
      if (p10.length < 10) continue;
      const oLines = linesByOrder.get(o.id) ?? [];
      (dupOrdersByPhone10[p10] ??= []).push({
        id: o.id,
        invoiceNo: o.invoiceNo,
        date: o.date,
        customerName: o.customerName,
        phone: o.phone,
        address: o.address,
        pageName: o.pageName,
        status: o.status,
        paymentMode: o.paymentMode,
        total: o.total,
        paid: o.paid,
        courier: o.courier,
        trackingNo: o.trackingNo,
        note: o.note,
        dupAccepted: o.dupAccepted,
        items: oLines.map((l) => ({ sku: l.sku, name: l.name, size: l.size, qty: l.qty, price: l.price })),
      });
    }

    const skuCatalog: SkuCatalogEntry[] = allItems.map((i) => ({
      sku: i.sku, name: i.name, size: i.size, salePrice: i.salePrice,
    }));

    const readyToBillCount = orders.filter((o) => o.status === "Ready to Bill" && o.courier.trim() !== "").length;
    const missingCourierCount = orders.filter((o) => o.status === "Ready to Bill" && o.courier.trim() === "").length;

    return (
      <>
        <div className="royal-bar" style={{ marginBottom: 6, paddingTop: 6, paddingBottom: 6 }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <div id="sheet-actions" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }} />
            {missingCourierCount > 0 && (
              <span className="badge warn">{missingCourierCount} Ready to Bill missing Courier</span>
            )}
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginLeft: "auto" }}>
            <form action={generateBills} style={{ margin: 0 }}>
              <button className="btn" disabled={readyToBillCount === 0} title="Generate invoice numbers for all Ready to Bill orders with a Courier selected">
                ⚡ Generate Bill ({readyToBillCount})
              </button>
            </form>
            <Link href="/sales" className="btn secondary">Sales &amp; Orders →</Link>
            <Link href="/courier/dispatch?courier=Pathao" className="btn secondary">Courier Dispatch →</Link>
          </div>
        </div>
        {error && <div className="err">{error}</div>}
        {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}
        <OrderSheetClient
          initialRows={initialRows}
          initialLayout={initialLayout}
          initialFormulas={initialFormulas}
          initialMeta={initialMeta}
          initialRules={initialRules}
          staff={staff}
          skuCatalog={skuCatalog}
          dupOrdersByPhone10={dupOrdersByPhone10}
          saveAction={saveSheetChanges}
          bulkAction={bulkOrderAction}
          acceptAction={acceptDuplicate}
          deleteAction={deleteOrder}
        />
      </>
    );
  }

  let columns: SheetColumn[] = [];
  let initialRows: Record<string, string | number>[] = [];

  if (tab === "inventory") {
    const showCost = canSeeCost(await getSession());
    const items = await db.select().from(schema.items)
      .where(term ? or(like(schema.items.sku, term), like(schema.items.name, term), like(schema.items.type, term)) : undefined)
      .orderBy(asc(schema.items.sku)).limit(100);
    columns = [
      { key: "sku", label: "SKU", width: 110 },
      { key: "name", label: "Product Name", width: 200 },
      { key: "size", label: "Size", width: 75 },
      { key: "type", label: "Type", width: 100 },
      { key: "category", label: "Category", width: 100 },
      ...(showCost ? [{ key: "purchasePrice", label: "P.Price", type: "number" as const, width: 90 }] : []),
      { key: "salePrice", label: "S.Price", type: "number", width: 90 },
      { key: "reorderLevel", label: "Reorder", type: "number", width: 75 },
      { key: "imageUrl", label: "Image URL", width: 200 },
    ];
    initialRows = items.map((i) => ({
      id: i.id, sku: i.sku, name: i.name, size: i.size, type: i.type, category: i.category,
      ...(showCost ? { purchasePrice: i.purchasePrice } : {}), salePrice: i.salePrice, reorderLevel: i.reorderLevel, imageUrl: i.imageUrl ?? "",
    }));
  } else {
    const [pos, sups] = await Promise.all([
      db.select().from(schema.purchaseOrders)
        .where(term ? like(schema.purchaseOrders.poNo, term) : undefined)
        .orderBy(desc(schema.purchaseOrders.id)).limit(100),
      db.select().from(schema.suppliers).orderBy(asc(schema.suppliers.name)),
    ]);
    columns = [
      { key: "poNo", label: "PO No", width: 130 },
      { key: "date", label: "Date", type: "date", width: 130 },
      { key: "supplierId", label: "Supplier", type: "select", options: sups.map((s) => ({ value: String(s.id), label: `${s.name} (${s.code})` })), width: 180 },
      { key: "paid", label: "Paid", type: "number", width: 100 },
      { key: "note", label: "Note", width: 200 },
    ];
    initialRows = pos.map((p) => ({
      id: p.id, poNo: p.poNo, date: p.date, supplierId: String(p.supplierId), paid: p.paid, note: p.note,
    }));
  }

  return (
    <>
      <h2>Sheet Editor (Bulk Inline Edit)</h2>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <div className="tabs">
        <Link href="/sheet-edit?tab=inventory" className={`tab ${tab === "inventory" ? "active" : ""}`}>Inventory / SKUs</Link>
        <Link href="/sheet-edit?tab=orders" className="tab">Orders / Sales</Link>
        <Link href="/sheet-edit?tab=purchases" className={`tab ${tab === "purchases" ? "active" : ""}`}>Purchase Orders</Link>
      </div>

      <form className="toolbar">
        <input type="hidden" name="tab" value={tab} />
        <input name="q" placeholder="Search (showing up to 100 rows)..." defaultValue={q} />
        <button className="btn secondary">Search</button>
      </form>

      <SheetGridClient tab={tab} columns={columns} initialRows={initialRows} saveAction={saveSheetChanges} />
    </>
  );
}
