import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import POSOrderClient from "@/components/POSOrderClient";
import { getAllowedPages, getSession, resolvePermissions } from "@/lib/auth";
import { getStockMap } from "@/lib/queries";
import { getBrandings, normalizeLogoUrl } from "@/lib/settings";
import { today } from "@/lib/util";
import { createOrderContinuous } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewOrder({ searchParams }: { searchParams: Promise<{ error?: string; pageName?: string }> }) {
  const [{ error, pageName }, items, stockMap, brands, s] = await Promise.all([
    searchParams,
    db.select().from(schema.items).orderBy(asc(schema.items.sku)),
    getStockMap(),
    getBrandings(),
    getSession(),
  ]);

  const [dbUser] = s ? await db.select().from(schema.users).where(eq(schema.users.id, s.uid)).limit(1) : [];
  const liveSession = s && dbUser
    ? { uid: dbUser.id, name: dbUser.name, role: dbUser.role, permissions: resolvePermissions(dbUser.role, dbUser.permissions) }
    : s;

  const isMod = liveSession?.role?.toLowerCase() === "moderator";
  const allBrands = Array.from(new Set([...brands.map((b) => b.name), "Asteera", "Hayabin", ...(!isMod ? ["Website"] : [])]));
  const brandNames = getAllowedPages(liveSession, allBrands);
  const requestedValid = pageName && brandNames.some((b) => b.toLowerCase() === pageName.toLowerCase()) ? pageName : "";
  const defaultBrand = requestedValid || brandNames.find((b) => brands.some((br) => br.isDefault === 1 && br.name === b)) || brandNames[0] || "Asteera";
  const closeHref = pageName ? `/sales?brand=${encodeURIComponent(defaultBrand)}` : "/sales";

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0 }}>
          New Order — POS {isMod && <span className="badge info" style={{ fontSize: 11.5 }}>Moderator: {liveSession?.name}</span>}
        </h2>
        <Link href={closeHref} className="btn secondary">
          ✕ Close Form
        </Link>
      </div>
      {error && <div className="err">{error}</div>}
      <POSOrderClient
        products={items.map((i) => ({
          id: i.id,
          sku: i.sku,
          name: i.name,
          size: i.size,
          category: i.category,
          salePrice: i.salePrice,
          imageUrl: normalizeLogoUrl(i.imageUrl),
          stock: stockMap.get(i.id)?.remaining ?? 0,
        }))}
        brandNames={brandNames}
        defaultDate={today()}
        defaultPageName={defaultBrand}
        isModerator={isMod}
        createAction={createOrderContinuous}
      />
    </>
  );
}
