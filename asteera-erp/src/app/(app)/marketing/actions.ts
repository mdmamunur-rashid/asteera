"use server";
import { desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { sendAsteeraSMS } from "@/lib/integrations";
import { setSetting } from "@/lib/settings";
import { last10, str, today } from "@/lib/util";

export async function saveTemplate(f: FormData) {
  await requireSession();
  const name = str(f, "name");
  const body = str(f, "body");
  const channel = str(f, "channel") === "WhatsApp" ? "WhatsApp" : "SMS";
  if (!name || !body) redirect("/marketing/templates?error=Template+name+and+body+are+required");
  await db.insert(schema.messageTemplates).values({ name, channel, body, isActive: 1 })
    .onConflictDoUpdate({ target: schema.messageTemplates.name, set: { channel, body, isActive: 1 } });
  revalidatePath("/marketing/templates");
  revalidatePath("/marketing/sms");
  revalidatePath("/marketing/automation");
  redirect("/marketing/templates?ok=Template+saved");
}

export async function deleteTemplate(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  if (id > 0) await db.delete(schema.messageTemplates).where(eq(schema.messageTemplates.id, id));
  revalidatePath("/marketing/templates");
}

export async function sendBulkSms(f: FormData) {
  const s = await requireSession();
  const audience = str(f, "audience");
  const manualPhones = str(f, "phones");
  const templateName = str(f, "templateName");
  const message = str(f, "message");
  if (!message) redirect("/marketing/sms?error=Message+text+is+required");

  let phones: string[] = [];
  if (audience === "manual") {
    phones = manualPhones.split(/[\s,;]+/).map((p) => p.trim()).filter((p) => last10(p).length >= 10);
  } else {
    const orders = await db.select({ phone: schema.orders.phone, status: schema.orders.status })
      .from(schema.orders).orderBy(desc(schema.orders.id)).limit(500);
    const seen = new Set<string>();
    for (const o of orders) {
      if (audience === "delivered" && o.status !== "Delivered") continue;
      if (audience === "pending" && o.status !== "New" && o.status !== "Hold" && o.status !== "Pickup Failed") continue;
      const p10 = last10(o.phone);
      if (p10.length === 10 && !seen.has(p10)) {
        seen.add(p10);
        phones.push(o.phone);
      }
      if (phones.length >= 200) break;
    }
  }

  if (phones.length === 0) redirect("/marketing/sms?error=No+valid+phone+numbers+found+for+selected+audience");

  let sentCount = 0;
  let lastErr = "";
  for (const p of phones) {
    const res = await sendAsteeraSMS(p, message);
    if (res.ok) sentCount++;
    else if (res.error) lastErr = res.error;
  }

  await db.insert(schema.smsLogs).values({
    date: today(),
    templateName: templateName || "Custom",
    recipientCount: phones.length,
    message,
    status: sentCount > 0 ? `Sent (${sentCount}/${phones.length})` : `Failed (${lastErr || "Check SMS settings"})`,
    createdBy: s.name,
  });

  revalidatePath("/marketing/sms");
  if (sentCount === 0) {
    redirect(`/marketing/sms?error=${encodeURIComponent(`0/${phones.length} sent: ${lastErr || "Check SMS API key in Settings"}`)}`);
  }
  redirect(`/marketing/sms?ok=${encodeURIComponent(`Sent SMS to ${sentCount}/${phones.length} recipient(s)`)}`);
}

export async function saveAutomationSettings(f: FormData) {
  await requireSession();
  const keys = [
    "auto_sms_new_order", "auto_sms_new_tpl",
    "auto_sms_courier", "auto_sms_courier_tpl",
    "auto_sms_delivered", "auto_sms_delivered_tpl",
  ];
  for (const k of keys) {
    await setSetting(k, str(f, k));
  }
  revalidatePath("/marketing/automation");
  redirect("/marketing/automation?ok=Automation+rules+saved");
}
