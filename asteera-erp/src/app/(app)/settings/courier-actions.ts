"use server";
import { randomUUID } from "crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canAccess, requireSession } from "@/lib/auth";
import { STEADFAST_ACCOUNTS_KEY, smsKeyKey, smsSenderKey, steadfastAccounts, webKeyKey, type SteadfastAccount } from "@/lib/courier-accounts";
import { getSettingsMap, setSetting } from "@/lib/settings";
import { str } from "@/lib/util";

async function requireSettingsAccess() {
  const s = await requireSession();
  if (!canAccess(s, "settings")) redirect("/?error=Access+denied");
}

function done(message: string): never {
  revalidatePath("/settings");
  redirect(`/settings?ok=${encodeURIComponent(message)}`);
}

/** One page's Pathao login. Blank secret/password keeps what is stored. */
export async function savePathaoAccount(f: FormData) {
  await requireSettingsAccess();
  const id = Number(f.get("id"));
  if (!(id > 0)) redirect("/settings?error=Invalid+page");
  const creds: Partial<typeof schema.brandings.$inferInsert> = { pathaoStoreId: str(f, "pathaoStoreId") };
  for (const k of ["pathaoClientId", "pathaoClientSecret", "pathaoUsername", "pathaoPassword"] as const) {
    const v = str(f, k);
    if (v) creds[k] = v;
  }
  await db.update(schema.brandings).set(creds).where(eq(schema.brandings.id, id));
  done("Pathao account saved");
}

/** Values used by any page that has none of its own. Blank keeps what is stored. */
export async function saveSharedCourier(f: FormData) {
  await requireSettingsAccess();
  const keys = [
    "pathao_base_url", "pathao_store_id", "pathao_client_id", "pathao_client_secret", "pathao_username", "pathao_password",
    "pathao_webhook_secret", "steadfast_api_key", "steadfast_secret_key", "sms_api_key", "sms_sender", "sms_enabled",
  ];
  for (const k of keys) {
    const v = str(f, k);
    if (v) await setSetting(k, v);
  }
  done("Settings saved");
}

async function saveSteadfastList(list: SteadfastAccount[]) {
  await setSetting(STEADFAST_ACCOUNTS_KEY, JSON.stringify(list));
}

export async function addSteadfastAccount(f: FormData) {
  await requireSettingsAccess();
  const brandId = Number(f.get("brandId"));
  const apiKey = str(f, "apiKey"), secretKey = str(f, "secretKey");
  if (!(brandId > 0) || !apiKey || !secretKey) redirect("/settings?error=Steadfast+needs+both+API+key+and+secret+key");
  const list = steadfastAccounts(await getSettingsMap());
  const first = !list.some((a) => a.brandId === brandId);
  list.push({ id: randomUUID(), brandId, label: str(f, "label") || "Steadfast account", apiKey, secretKey, active: first });
  await saveSteadfastList(list);
  done("Steadfast account added");
}

export async function activateSteadfastAccount(f: FormData) {
  await requireSettingsAccess();
  const id = str(f, "accountId");
  const list = steadfastAccounts(await getSettingsMap());
  const picked = list.find((a) => a.id === id);
  if (!picked) redirect("/settings?error=Account+not+found");
  await saveSteadfastList(list.map((a) => (a.brandId === picked.brandId ? { ...a, active: a.id === id } : a)));
  done(`${picked.label} is now used for new Steadfast orders`);
}

export async function removeSteadfastAccount(f: FormData) {
  await requireSettingsAccess();
  const id = str(f, "accountId");
  const list = steadfastAccounts(await getSettingsMap());
  const gone = list.find((a) => a.id === id);
  const rest = list.filter((a) => a.id !== id);
  // Removing the active account hands over to another account of the same page.
  if (gone?.active) {
    const next = rest.find((a) => a.brandId === gone.brandId);
    if (next) next.active = true;
  }
  await saveSteadfastList(rest);
  done("Steadfast account removed");
}

/** A page's website-order key; saving it blank removes it. */
export async function saveWebsiteKey(f: FormData) {
  await requireSettingsAccess();
  const id = Number(f.get("id"));
  await setSetting(id > 0 ? webKeyKey(id) : "website_api_key", str(f, "key"));
  done("Website key saved");
}

/** A page's own SMS key and sender; blank key keeps the stored one, blank sender falls back to the shared one. */
export async function savePageSms(f: FormData) {
  await requireSettingsAccess();
  const id = Number(f.get("id"));
  if (!(id > 0)) redirect("/settings?error=Invalid+page");
  if (str(f, "key")) await setSetting(smsKeyKey(id), str(f, "key"));
  if (f.get("clear") === "on") await setSetting(smsKeyKey(id), "");
  await setSetting(smsSenderKey(id), str(f, "sender"));
  done("SMS settings saved");
}
