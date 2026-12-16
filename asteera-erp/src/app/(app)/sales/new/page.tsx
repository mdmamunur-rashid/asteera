import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import POSOrderClient from "@/components/POSOrderClient";
import { getStockMap } from "@/lib/queries";
import { getBrandings, normalizeLogoUrl } from "@/lib/settings";
import { today } from "@/lib/util";
import { createOrder } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewOrder({ searchParams }: { searchParams: Promise<{ error?: string; pageName?: string }> }) {
  const [{ error, pageName }, items, stockMap, brands] = await Promise.all([
    searchParams,
    db.select().from(schema.items).orderBy(asc(schema.items.sku)),
    getStockMap(),
    getBrandings(),
  ]);

  const brandNames = Array.from(new Set([...brands.map((b) => b.name), "Asteera", "Hayabin", "Website"]));
  const defaultBrand = brands.find((b) => b.isDefault === 1)?.name ?? brandNames[0] ?? "Asteera";

  return (
    <>
      <h2>New Order — POS</h2>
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
        defaultPageName={pageName || defaultBrand}
        createAction={createOrder}
      />
    </>
  );
}
