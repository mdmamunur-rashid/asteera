import { desc } from "drizzle-orm";
import { db, schema } from "@/db";

export async function getSettingsMap(): Promise<Record<string, string>> {
  try {
    const rows = await db.select().from(schema.settings);
    const map: Record<string, string> = {};
    for (const r of rows) map[r.k] = r.v;
    return map;
  } catch {
    return {};
  }
}

export async function setSetting(k: string, v: string) {
  await db.insert(schema.settings).values({ k, v }).onConflictDoUpdate({ target: schema.settings.k, set: { v } });
}

export function normalizeLogoUrl(raw?: string | null): string {
  const url = String(raw ?? "").trim();
  if (!url) return "";
  const m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=view&)?id=)([a-zA-Z0-9_-]+)/);
  return m ? `https://lh3.googleusercontent.com/d/${m[1]}` : url;
}

export async function getBrandings() {
  try {
    const rows = await db.select().from(schema.brandings).orderBy(desc(schema.brandings.isDefault), schema.brandings.id);
    return rows.map((b) => ({ ...b, logoUrl: normalizeLogoUrl(b.logoUrl) }));
  } catch {
    try {
      const rows = await db.select({
        id: schema.brandings.id,
        name: schema.brandings.name,
        address: schema.brandings.address,
        logoUrl: schema.brandings.logoUrl,
        phone: schema.brandings.phone,
        isDefault: schema.brandings.isDefault,
      }).from(schema.brandings).orderBy(desc(schema.brandings.isDefault), schema.brandings.id);
      return rows.map((b) => ({ ...b, pathaoStoreId: "", pathaoClientId: "", pathaoClientSecret: "", pathaoUsername: "", pathaoPassword: "", logoUrl: normalizeLogoUrl(b.logoUrl) }));
    } catch {
      return [];
    }
  }
}

export async function getDefaultBrand() {
  const list = await getBrandings();
  return list.find((b) => b.isDefault === 1) ?? list[0] ?? {
    id: 0,
    name: process.env.BRAND_NAME ?? "Asteera",
    address: "",
    logoUrl: "",
    phone: "",
    pathaoStoreId: "",
    pathaoClientId: "",
    pathaoClientSecret: "",
    pathaoUsername: "",
    pathaoPassword: "",
    isDefault: 1,
  };
}

export async function isStandaloneMode(): Promise<boolean> {
  const s = await getSettingsMap();
  return s.standalone_mode === "true";
}

export async function getBrandByName(name?: string | null) {
  if (!name) return getDefaultBrand();
  const list = await getBrandings();
  const clean = (s: string) =>
    s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\.(com|net|org|bd)(\/.*)?$/, "").trim();
  const target = name.trim().toLowerCase();
  const targetClean = clean(name);
  const found =
    list.find((b) => b.name.trim().toLowerCase() === target) ??
    list.find((b) => clean(b.name) === targetClean) ??
    list.find((b) => targetClean && (clean(b.name).includes(targetClean) || targetClean.includes(clean(b.name))));
  return found ?? getDefaultBrand();
}
