import { db, schema } from "@/db";
import { redirect } from "next/navigation";
import { canSeeCost, getSession } from "@/lib/auth";
import BreakevenClient from "@/components/BreakevenClient";

export const dynamic = "force-dynamic";

export default async function BreakevenPage() {
  if (!canSeeCost(await getSession())) redirect("/");
  const items = await db.select({
    salePrice: schema.items.salePrice,
    purchasePrice: schema.items.purchasePrice,
  }).from(schema.items);

  const validSale = items.filter((i) => i.salePrice > 0);
  const validCost = items.filter((i) => i.purchasePrice > 0);
  const avgSalePrice = validSale.length > 0
    ? Math.round(validSale.reduce((s, i) => s + i.salePrice, 0) / validSale.length)
    : 1500;
  const avgWholesaleCost = validCost.length > 0
    ? Math.round(validCost.reduce((s, i) => s + i.purchasePrice, 0) / validCost.length)
    : 750;

  return (
    <>
      <h2>Break-Even &amp; Max Ad CPO Calculator</h2>
      <BreakevenClient avgSalePrice={avgSalePrice} avgWholesaleCost={avgWholesaleCost} />
    </>
  );
}
