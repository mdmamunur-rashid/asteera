"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { estimateDeliveryFees, syncAllPathao, syncPathaoOrder } from "@/lib/pathao-sync";
import { fillCourierCosts } from "@/lib/order-costs";
import { backfillCodCharges } from "@/lib/pathao-cost";
import { clearCancelledCharges, getCharges, type Charge } from "@/lib/auto-charges";
import { clearOrderLoc, saveOrderLoc, type OrderLoc } from "@/lib/pathao-loc";

const back = (f: FormData, fallback: string) => {
  const r = String(f.get("returnTo") ?? "");
  return r.startsWith("/") ? r : fallback;
};
const withMsg = (path: string, kind: "ok" | "error", msg: string) =>
  `${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(msg)}`;

/** Pulls the current Pathao status for one order. */
export async function syncOrderPathaoStatus(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const res = await syncPathaoOrder(id);
  revalidatePath("/sales");
  revalidatePath(`/sales/${id}`);
  redirect(withMsg(back(f, `/sales/${id}`), res.ok ? "ok" : "error", res.message));
}

/** Pulls the current Pathao status for every open Pathao order (up to 60 per click). */
export async function syncAllPathaoStatuses(f: FormData) {
  await requireSession();
  const r = await syncAllPathao(400);
  revalidatePath("/sales");
  const msg = r.checked === 0
    ? "No open Pathao orders to sync."
    : `Pathao sync: checked ${r.checked}, updated ${r.changed}${r.failed ? `, ${r.failed} could not be checked (${r.samples.join(" | ")})` : ""}.`;
  redirect(withMsg(back(f, "/sales"), r.failed && r.failed === r.checked ? "error" : "ok", msg));
}

/** Syncs open Pathao orders and returns the result (used by the order sheet button, no redirect). */
export async function syncAllPathaoInline(): Promise<{ ok: boolean; message: string }> {
  await requireSession();
  try {
    const r = await syncAllPathao(400);
    revalidatePath("/sales");
    return r.checked === 0
      ? { ok: true, message: "No open Pathao orders to sync." }
      : { ok: !(r.failed && r.failed === r.checked), message: `Pathao sync: checked ${r.checked}, updated ${r.changed}${r.failed ? `, ${r.failed} could not be checked (${r.samples.join(" | ")})` : ""}.` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Sync failed" };
  }
}

/** Fills charges still missing on Pathao orders (e.g. created by import or website). Runs quietly when the order sheet opens. */
export async function fillMissingCharges(): Promise<Charge[]> {
  await requireSession();
  try {
    await clearCancelledCharges();
    await backfillCodCharges(20000);
    await estimateDeliveryFees(20);
    await fillCourierCosts();
    return await getCharges();
  } catch {
    return [];
  }
}

/** Saves (or clears, when loc is null) the Pathao city/zone/area chosen for an order. Used when the order is dispatched. */
export async function saveOrderPathaoLocation(orderId: number, loc: OrderLoc | null): Promise<{ ok: boolean; message: string }> {
  await requireSession();
  if (!Number.isInteger(orderId) || orderId <= 0) return { ok: false, message: "Invalid order." };
  try {
    if (!loc) {
      await clearOrderLoc(orderId);
      return { ok: true, message: "Location cleared. Pathao will detect the area from the address." };
    }
    if (!Number.isInteger(loc.cityId) || !Number.isInteger(loc.zoneId) || loc.cityId <= 0 || loc.zoneId <= 0) {
      return { ok: false, message: "Choose a city and a zone." };
    }
    await saveOrderLoc(orderId, {
      cityId: loc.cityId, zoneId: loc.zoneId, areaId: loc.areaId && loc.areaId > 0 ? loc.areaId : null,
      cityName: String(loc.cityName ?? "").slice(0, 120), zoneName: String(loc.zoneName ?? "").slice(0, 160), areaName: String(loc.areaName ?? "").slice(0, 160),
    });
    return { ok: true, message: "Location saved. It will be sent to Pathao when you dispatch." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Could not save." };
  }
}
