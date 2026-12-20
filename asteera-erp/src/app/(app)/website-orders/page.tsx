import Link from "next/link";
import { desc, eq, or } from "drizzle-orm";
import { db, schema } from "@/db";
import WebsiteOrdersClient from "@/components/WebsiteOrdersClient";
import { getBrandings } from "@/lib/settings";
import { createManualWebsiteOrder, deleteWebsiteOrder, sendToOrderSheet, updateWebsiteOrder } from "./actions";

export const dynamic = "force-dynamic";

export default async function WebsiteOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; site?: string; ok?: string; error?: string }>;
}) {
  const [{ view, site = "", ok, error }, brands] = await Promise.all([searchParams, getBrandings()]);
  const showAll = view === "all";

  const allRows = await db
    .select()
    .from(schema.orders)
    .where(showAll ? or(eq(schema.orders.status, ""), eq(schema.orders.initiateBy, "Website")) : eq(schema.orders.status, ""))
    .orderBy(desc(schema.orders.id))
    .limit(300);

  const brandNames = Array.from(
    new Set([
      ...brands.map((b) => b.name),
      ...allRows.map((r) => r.pageName).filter(Boolean),
      "Asteera",
      "Hayabin",
    ]),
  ).filter((b) => b.toLowerCase() !== "website");

  const countBySite = new Map<string, number>();
  for (const r of allRows) {
    const key = (r.pageName || "Website").trim().toLowerCase();
    countBySite.set(key, (countBySite.get(key) ?? 0) + 1);
  }

  const rows = site
    ? allRows.filter((r) => (r.pageName || "").trim().toLowerCase() === site.trim().toLowerCase())
    : allRows;

  const buildSiteHref = (nextSite: string, nextView = showAll ? "all" : "") => {
    const p = new URLSearchParams();
    if (nextSite) p.set("site", nextSite);
    if (nextView) p.set("view", nextView);
    const qs = p.toString();
    return qs ? `/website-orders?${qs}` : "/website-orders";
  };

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>Website Orders Queue{site ? ` — ${site}` : ""}</h2>
        <div className="tabs" style={{ marginBottom: 0 }}>
          <Link href={buildSiteHref(site, "")} className={`tab ${!showAll ? "active" : ""}`}>Pending (Blank Status)</Link>
          <Link href={buildSiteHref(site, "all")} className={`tab ${showAll ? "active" : ""}`}>All Website Orders</Link>
        </div>
      </div>

      {/* Visual Website Filter Tabs */}
      <div className="tabs">
        <Link href={buildSiteHref("")} className={`tab ${!site ? "active" : ""}`}>
          All Websites ({allRows.length})
        </Link>
        {brandNames.map((b) => {
          const isSelected = site.toLowerCase() === b.toLowerCase();
          const cnt = countBySite.get(b.toLowerCase()) ?? 0;
          return (
            <Link key={b} href={buildSiteHref(b)} className={`tab ${isSelected ? "active" : ""}`}>
              {b} ({cnt})
            </Link>
          );
        })}
      </div>

      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <WebsiteOrdersClient
        rows={rows.map((r) => ({
          id: r.id,
          invoiceNo: r.invoiceNo,
          websiteOrderNo: r.websiteOrderNo,
          pageName: r.pageName,
          date: r.date,
          customerName: r.customerName,
          phone: r.phone,
          address: r.address,
          district: r.district,
          productSku: r.productSku,
          productNameList: r.productNameList,
          productQty: r.productQty,
          size: r.size,
          deliveryCharge: r.deliveryCharge,
          discount: r.discount,
          paid: r.paid,
          total: r.total,
          paymentMode: r.paymentMode,
          note: r.note,
          status: r.status,
        }))}
        brandNames={brandNames}
        activeSite={site}
        sendAction={sendToOrderSheet}
        updateAction={updateWebsiteOrder}
        deleteAction={deleteWebsiteOrder}
        createAction={createManualWebsiteOrder}
      />

      <div className="card" style={{ fontSize: 12, color: "var(--muted)" }}>
        <b>Website API Endpoint (Single or Bulk):</b>{" "}
        <code>POST https://asteera.erp.innerspinbd.com/api/orders/website</code>{" "}
        (Header: <code>x-api-key</code> from Settings)
      </div>
    </>
  );
}
