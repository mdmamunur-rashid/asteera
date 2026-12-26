import Link from "next/link";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import CourierDispatchClient from "@/components/CourierDispatchClient";
import { getBrandByName } from "@/lib/settings";
import { dispatchChunk, dispatchSelectedToCourier } from "./actions";

export const dynamic = "force-dynamic";

export default async function CourierDispatchPage({
  searchParams,
}: {
  searchParams: Promise<{ courier?: string; ok?: string; error?: string }>;
}) {
  const { courier: rawCourier, ok, error } = await searchParams;
  const courier = rawCourier === "Steadfast" || rawCourier === "Carrybee" ? rawCourier : "Pathao";

  const [rows, counts] = await Promise.all([
    db
      .select()
      .from(schema.orders)
      .where(and(eq(schema.orders.status, "Billed"), eq(schema.orders.courier, courier)))
      .orderBy(desc(schema.orders.id))
      .limit(300),
    db
      .select({ courier: schema.orders.courier, c: sql<number>`COUNT(*)` })
      .from(schema.orders)
      .where(eq(schema.orders.status, "Billed"))
      .groupBy(schema.orders.courier),
  ]);

  const countMap = new Map(counts.map((r) => [r.courier, Number(r.c)]));
  const resolvedBrands = await Promise.all(rows.map((r) => getBrandByName(r.pageName)));

  return (
    <>
      <div className="royal-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h2 style={{ margin: 0 }}>Courier Dispatch — {courier} (Billed Only)</h2>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <Link href="/sheet-edit?tab=orders" className="btn secondary">Order Sheet →</Link>
          <Link href="/sales" className="btn secondary">Sales &amp; Orders →</Link>
        </div>
      </div>

      <div className="tabs">
        <Link href="/courier/dispatch?courier=Pathao" className={`tab ${courier === "Pathao" ? "active" : ""}`}>
          Pathao Billed ({countMap.get("Pathao") ?? 0})
        </Link>
        <Link href="/courier/dispatch?courier=Steadfast" className={`tab ${courier === "Steadfast" ? "active" : ""}`}>
          Steadfast Billed ({countMap.get("Steadfast") ?? 0})
        </Link>
        <Link href="/courier/dispatch?courier=Carrybee" className={`tab ${courier === "Carrybee" ? "active" : ""}`}>
          Carrybee Billed ({countMap.get("Carrybee") ?? 0})
        </Link>
      </div>

      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      {courier === "Carrybee" && (
        <div className="card" style={{ marginBottom: 10 }}>Carrybee is not connected by API, so book these parcels in Carrybee yourself. The list below shows the billed orders.</div>
      )}

      <CourierDispatchClient
        key={courier}
        courier={courier}
        rows={rows.map((r, idx) => {
          const b = resolvedBrands[idx];
          const merchantLabel = courier === "Pathao" && b?.pathaoStoreId
            ? `${b.name} · Store #${b.pathaoStoreId}`
            : b?.name || "";
          return {
          id: r.id,
          invoiceNo: r.invoiceNo,
          date: r.date,
          billDate: r.billDate,
          pageName: r.pageName,
          merchantLabel,
          customerName: r.customerName,
          phone: r.phone,
          address: r.address,
          district: r.district,
          productNameList: r.productNameList,
          productSku: r.productSku,
          total: r.total,
          paid: r.paid,
          paymentMode: r.paymentMode,
          printCount: r.printCount ?? 0,
          printedAt: r.printedAt ? r.printedAt.toISOString() : null,
          };
        })}
        dispatchAction={dispatchSelectedToCourier}
        dispatchChunkAction={dispatchChunk}
      />
    </>
  );
}
