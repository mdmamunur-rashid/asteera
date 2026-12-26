"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { dispatchMany } from "@/lib/integrations";
import { str } from "@/lib/util";

function revalidateDispatch() {
  revalidatePath("/courier/dispatch");
  revalidatePath("/sheet-edit");
  revalidatePath("/sales");
}

/** Single-order / no-JS fallback form submit (redirects back with a message). */
export async function dispatchSelectedToCourier(f: FormData) {
  await requireSession();
  if (str(f, "courier") === "Carrybee") redirect("/courier/dispatch?courier=Carrybee&error=Carrybee+is+not+connected+by+API");
  const courier = str(f, "courier") === "Steadfast" ? "Steadfast" : "Pathao";
  const ids = f.getAll("ids").map(Number).filter((n) => n > 0);
  const backTo = `/courier/dispatch?courier=${encodeURIComponent(courier)}`;

  if (ids.length === 0) {
    redirect(`${backTo}&error=Select+at+least+one+billed+order+to+send`);
  }

  const { okCount, skipped, errors } = await dispatchMany(courier, ids);
  revalidateDispatch();

  if (okCount === 0 && errors.length > 0) {
    redirect(`${backTo}&error=${encodeURIComponent(errors.slice(0, 3).join(" | "))}`);
  }
  const msg = `Sent ${okCount}/${ids.length} order(s) to ${courier} (status updated to In Courier & tracking saved in Order Sheet)${skipped ? ` — ${skipped} already sent (skipped)` : ""}${errors.length ? ` — Failed: ${errors.slice(0, 2).join("; ")}` : ""}`;
  redirect(`${backTo}&ok=${encodeURIComponent(msg)}`);
}

/**
 * Sends ONE chunk of orders and returns the result (no redirect), so the browser can send a large
 * batch as several short requests with a progress bar instead of one request that can time out.
 */
export async function dispatchChunk(
  courierRaw: string,
  rawIds: number[],
): Promise<{ okCount: number; skipped: number; errors: string[] }> {
  await requireSession();
  if (courierRaw === "Carrybee") return { okCount: 0, skipped: 0, errors: ["Carrybee is not connected by API"] };
  const courier = courierRaw === "Steadfast" ? "Steadfast" : "Pathao";
  const ids = Array.from(new Set(rawIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))).slice(0, 25);
  if (ids.length === 0) return { okCount: 0, skipped: 0, errors: [] };
  const result = await dispatchMany(courier, ids);
  revalidateDispatch();
  return result;
}
