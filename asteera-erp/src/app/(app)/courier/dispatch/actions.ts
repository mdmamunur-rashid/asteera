"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { dispatchPathao, dispatchSteadfast } from "@/lib/integrations";
import { str } from "@/lib/util";

export async function dispatchSelectedToCourier(f: FormData) {
  await requireSession();
  const courier = str(f, "courier") === "Steadfast" ? "Steadfast" : "Pathao";
  const ids = f.getAll("ids").map(Number).filter((n) => n > 0);
  const backTo = `/courier/dispatch?courier=${encodeURIComponent(courier)}`;

  if (ids.length === 0) {
    redirect(`${backTo}&error=Select+at+least+one+billed+order+to+send`);
  }

  let okCount = 0;
  const errors: string[] = [];
  for (const id of ids) {
    const res = courier === "Steadfast" ? await dispatchSteadfast(id) : await dispatchPathao(id);
    if (res.ok) okCount++;
    else errors.push(`#${id}: ${res.message}`);
  }

  revalidatePath("/courier/dispatch");
  revalidatePath("/sheet-edit");
  revalidatePath("/sales");

  if (okCount === 0 && errors.length > 0) {
    redirect(`${backTo}&error=${encodeURIComponent(errors.slice(0, 3).join(" | "))}`);
  }
  const msg = `Sent ${okCount}/${ids.length} order(s) to ${courier} (status updated to In Courier & tracking saved in Order Sheet)${errors.length ? ` — Failed: ${errors.slice(0, 2).join("; ")}` : ""}`;
  redirect(`${backTo}&ok=${encodeURIComponent(msg)}`);
}
