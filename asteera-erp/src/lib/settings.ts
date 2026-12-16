import { desc, eq } from "drizzle-orm";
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
  await db.insert(schema.settings).values({ k, v }).onDuplicateKeyUpdate({ set: { v } });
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
    return [];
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
    isDefault: 1,
  };
}

export async function isStandaloneMode(): Promise<boolean> {
  const s = await getSettingsMap();
  return s.standalone_mode === "true";
}

export async function getBrandByName(name?: string | null) {
  if (!name) return getDefaultBrand();
  const [b] = await db.select().from(schema.brandings).where(eq(schema.brandings.name, name)).limit(1);
  return b ? { ...b, logoUrl: normalizeLogoUrl(b.logoUrl) } : getDefaultBrand();
}
