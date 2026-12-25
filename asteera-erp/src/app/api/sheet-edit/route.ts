import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getSession } from "@/lib/auth";
import { detectDistrict } from "@/lib/bd-districts";
import { ALL_STATUSES, today } from "@/lib/util";
import { saveOrderCosts } from "@/lib/order-costs";
import { autoCharges, chargeIds, getCharges } from "@/lib/auto-charges";
import { saveCustomCellsFromRows } from "@/lib/order-custom";
import { saveFormulasFromRows } from "@/lib/order-formulas";
import { logDiff, logRowEvent, snapshotOrders } from "@/lib/edit-log";

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

function parseFlexibleDate(raw: unknown, fallback: string): string {
  const s = String(raw ?? "").trim();
  if (!s) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[-/\s]([A-Za-z]{3,})[-/\s](\d{2,4})$/);
  if (m) {
    const dd = m[1].padStart(2, "0");
    const mm = MONTHS[m[2].slice(0, 3).toLowerCase()];
    const yyyy = m[3].length === 2 ? `20${m[3]}` : m[3];
    if (mm) return `${yyyy}-${mm}-${dd}`;
  }
  const m2 = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m2) return `${m2[3]}-${m2[2].padStart(2, "0")}-${m2[1].padStart(2, "0")}`;
  return fallback;
}

function normBdPhone(raw: unknown): string {
  const s = String(raw ?? "").trim();
  const digits = s.replace(/\D/g, "");
  if (digits.length === 10 && digits.startsWith("1")) return "0" + digits;
  if (digits.startsWith("880") && digits.length >= 13) return "0" + digits.slice(3, 13);
  return s.slice(0, 30);
}

function parseNum(raw: unknown): number {
  const n = Number(String(raw ?? "").replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: { changes?: Record<string, unknown>[]; append?: Record<string, unknown>[] };
  try {
    body = (await req.json()) as { changes?: Record<string, unknown>[]; append?: Record<string, unknown>[] };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  // 1. Append new pasted rows to Order Sheet
  const toAppend = Array.isArray(body?.append) ? body.append : [];
  if (toAppend.length > 0) {
    const allItems = await db.select().from(schema.items);
    const itemBySku = new Map(allItems.map((i) => [i.sku.trim().toLowerCase(), i]));
    const createdRows: Record<string, unknown>[] = [];
    const costsToSave: { id: number; courier?: number; deliveryFee?: number; codCharge?: number }[] = [];
    const customToSave: { id: number; row: Record<string, unknown> }[] = [];
    const fallbackDate = today();

    await db.transaction(async (tx) => {
      for (const r of toAppend) {
        const address = String(r.address ?? "").trim().slice(0, 400);
        const district = (String(r.district ?? "").trim() || detectDistrict(address)).slice(0, 80);
        const total = Math.max(0, parseNum(r.total));
        const paid = Math.max(0, parseNum(r.paid));
        const rawDel = String(r.deliveryCharge ?? "").trim();
        const deliveryCharge = rawDel !== ""
          ? Math.max(0, parseNum(rawDel))
          : (district ? (district.toLowerCase().includes("dhaka") ? 70 : 130) : 0);
        const discount = Math.max(0, parseNum(r.discount));
        const rawStatus = String(r.status ?? "").trim();
        const status = ALL_STATUSES.includes(rawStatus) || rawStatus === "" ? rawStatus : "";
        const rawPay = String(r.paymentMode ?? "").trim().toLowerCase();
        const paymentMode = rawPay === "paid" || (total > 0 && paid >= total) ? "Paid" : "COD";
        const productSku = String(r.productSku ?? "").trim().slice(0, 160);
        const productQty = String(r.productQty ?? "").trim().slice(0, 80);
        const productNameList = String(r.productNameList ?? "").trim().slice(0, 400);
        const size = String(r.size ?? "").trim().slice(0, 80);
        const date = parseFlexibleDate(r.date, fallbackDate);
        const billDate = String(r.billDate ?? "").trim() ? parseFlexibleDate(r.billDate, "") : "";
        const phone = normBdPhone(r.phone);
        const customerName = (String(r.customerName ?? "").trim() || "Customer").slice(0, 160);
        const queryNo = String(r.queryNo ?? "").trim().slice(0, 40);
        const websiteOrderNo = String(r.websiteOrderNo ?? "").trim().slice(0, 60);
        const initiateBy = (String(r.initiateBy ?? "").trim() || s.name).slice(0, 80);
        const pageName = String(r.pageName ?? "").trim().slice(0, 120);
        const note = String(r.note ?? "").trim().slice(0, 400);
        const courier = String(r.courier ?? "").trim().slice(0, 30);
        const invoiceNo = String(r.invoiceNo ?? "").trim().slice(0, 30);
        const trackingNo = String(r.trackingNo ?? "").trim().slice(0, 80);
        const courierPaid = Math.max(0, parseNum(r.courierPaid));
        const courierCost = Math.max(0, parseNum(r.courierCost));
        const courierFee = Math.max(0, parseNum(r.courierFee));
        const codCharge = Math.max(0, parseNum(r.codCharge));

        const [inserted] = await tx.insert(schema.orders).values({
          invoiceNo, date, customerName, phone, address, pageName, status, paymentMode,
          deliveryCharge, discount, returnCost: 0, total, paid, courier, trackingNo, note,
          queryNo, websiteOrderNo, initiateBy, productNameList, productSku, productQty,
          size, district, billDate, courierPaid,
        }).returning({ id: schema.orders.id });
        if (courierCost > 0 || courierFee > 0 || codCharge > 0) costsToSave.push({ id: inserted.id, courier: courierCost, deliveryFee: courierFee, codCharge });
        customToSave.push({ id: inserted.id, row: r });

        if (productSku) {
          const skus = productSku.split(/[,/]+/).map((x) => x.trim()).filter(Boolean);
          const qtys = productQty.split(/[,/]+/).map((x) => Math.max(1, Number(x.trim()) || 1));
          const linesToInsert: { orderId: number; itemId: number; qty: number; price: number }[] = [];
          skus.forEach((sk, idx) => {
            const it = itemBySku.get(sk.toLowerCase());
            if (!it) return;
            const q = skus.length === 1 ? (qtys[0] || 1) : (qtys.length === skus.length ? qtys[idx] : 1);
            const unitPrice = it.salePrice > 0 ? it.salePrice : (skus.length === 1 ? Number((total / q).toFixed(2)) : 0);
            linesToInsert.push({ orderId: inserted.id, itemId: it.id, qty: q, price: unitPrice });
          });
          if (linesToInsert.length > 0) {
            await tx.insert(schema.orderLines).values(linesToInsert);
          }
        }

        createdRows.push({
          id: inserted.id,
          queryNo: queryNo || String(inserted.id),
          websiteOrderNo,
          initiateBy,
          pageName,
          date,
          productNameList,
          productSku,
          productQty,
          size,
          total,
          deliveryCharge,
          paid,
          discount,
          cod: status === "Cancelled" ? 0 : Math.max(0, total - paid),
          note,
          paymentMode,
          customerName,
          phone,
          address,
          district,
          status,
          courier,
          invoiceNo,
          trackingNo,
          billDate,
          courierFee,
          codCharge,
          courierCost,
          courierPayable: 0,
          collectedAmount: 0,
          courierPaid,
          dupAccepted: 0,
        });
      }
    });

    await saveOrderCosts(costsToSave).catch(() => {});
    await saveCustomCellsFromRows(customToSave).catch(() => {});
    const createdIds = createdRows.map((x) => Number(x.id)).filter((n) => n > 0);
    await logRowEvent(s.name, "order sheet (paste)", await snapshotOrders(createdIds), "row created");
    for (const c of await autoCharges(createdIds)) {
      const row = createdRows.find((x) => Number(x.id) === c.id);
      if (row) Object.assign(row, { codCharge: c.codCharge, courierFee: c.courierFee, courierCost: c.courierCost, collectedAmount: c.collectedAmount, feeEst: c.feeEst });
    }
    revalidatePath("/sales");
    revalidatePath("/wholesale");
    revalidatePath("/sheet-edit");
    revalidatePath("/p-demand");
    return NextResponse.json({ ok: true, createdRows });
  }

  // 2. Update existing edited rows
  const rows = Array.isArray(body?.changes) ? body.changes : [];
  if (rows.length === 0) {
    return NextResponse.json({ ok: true, savedIds: [] });
  }

  const savedIds: number[] = [];
  const beforeSnap = await snapshotOrders(rows.map((x) => Number(x.id)).filter((n) => n > 0));
  const costUpdates: { id: number; courier?: number; deliveryFee?: number; codCharge?: number }[] = [];
  const customUpdates: { id: number; row: Record<string, unknown> }[] = [];
  await db.transaction(async (tx) => {
    for (const r of rows) {
      const id = Number(r.id);
      if (!id) continue;
      const st = String(r.status ?? "Billed");
      await tx.update(schema.orders).set({
        queryNo: String(r.queryNo ?? "").trim(),
        websiteOrderNo: String(r.websiteOrderNo ?? "").trim(),
        initiateBy: String(r.initiateBy ?? "").trim(),
        pageName: String(r.pageName ?? "").trim(),
        date: String(r.date ?? "").slice(0, 10),
        productNameList: String(r.productNameList ?? "").trim(),
        productSku: String(r.productSku ?? "").trim(),
        productQty: String(r.productQty ?? "").trim(),
        size: String(r.size ?? "").trim(),
        total: Number(r.total) || 0,
        deliveryCharge: Number(r.deliveryCharge) || 0,
        paid: Number(r.paid) || 0,
        discount: Number(r.discount) || 0,
        note: String(r.note ?? "").trim(),
        paymentMode: String(r.paymentMode) === "Paid" ? "Paid" : "COD",
        customerName: String(r.customerName ?? "").trim(),
        phone: String(r.phone ?? "").trim(),
        address: String(r.address ?? "").trim(),
        district: String(r.district ?? "").trim() || detectDistrict(String(r.address ?? "")),
        status: ALL_STATUSES.includes(st) || st === "" ? st : "Billed",
        courier: String(r.courier ?? "").trim(),
        invoiceNo: String(r.invoiceNo ?? "").trim(),
        trackingNo: String(r.trackingNo ?? "").trim(),
        billDate: String(r.billDate ?? "").slice(0, 10),
        courierPaid: Number(r.courierPaid) || 0,
      }).where(eq(schema.orders.id, id));
      savedIds.push(id);
      costUpdates.push({
        id,
        ...(r.courierCost !== undefined ? { courier: Number(r.courierCost) || 0 } : {}),
        ...(r.collectedAmount !== undefined ? { collected: Number(r.collectedAmount) || 0 } : {}),
        ...(r.courierFee !== undefined ? { deliveryFee: Number(r.courierFee) || 0 } : {}),
        ...(r.codCharge !== undefined ? { codCharge: Number(r.codCharge) || 0 } : {}),
      });
      customUpdates.push({ id, row: r });
    }
  });
  await saveOrderCosts(costUpdates).catch(() => {});
  await saveCustomCellsFromRows(customUpdates).catch(() => {});
  await saveFormulasFromRows(customUpdates).catch(() => {});
  const afterSnap = await snapshotOrders(savedIds);
  await logDiff(s.name, "order sheet", beforeSnap, afterSnap);
  await autoCharges(chargeIds(beforeSnap, afterSnap));
  const charges = await getCharges(savedIds); // includes the courier cost worked out from fee + COD charge

  revalidatePath("/sales");
  revalidatePath("/wholesale");
  revalidatePath("/sheet-edit");

  return NextResponse.json({ ok: true, savedIds, charges });
}
