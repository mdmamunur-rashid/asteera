import Link from "next/link";
import DuplicatesModalClient from "@/components/DuplicatesModalClient";
import SalesTableClient from "@/components/SalesTableClient";
import { loadOrdersView } from "@/lib/sales-list";
import { getBrandings } from "@/lib/settings";
import { ORDER_STATUSES } from "@/lib/util";
import { acceptDuplicate, bulkOrderAction, deleteOrder, markPrinted, sendToPathao, setOrderStatus } from "./actions";
import { sendToOrderSheet } from "../website-orders/actions";

export const dynamic = "force-dynamic";

export default async function Sales({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; from?: string; to?: string; printStatus?: string; brand?: string; courier?: string; ok?: string; error?: string }>;
}) {
  const [{ q, status, from: rawFrom, to: rawTo, printStatus, brand, courier, ok, error }, brands] = await Promise.all([
    searchParams,
    getBrandings(),
  ]);
  const { from, to, checkDate, countMap, totalCount, dupGroups, unacceptedDupGroups, clientRows } = await loadOrdersView({
    q, status, from: rawFrom, to: rawTo, printStatus, brand, courier,
  });

  const brandNames = Array.from(new Set([...brands.map((b) => b.name), "Asteera", "Hayabin"])).filter(
    (b) => b.toLowerCase() !== "website",
  );
  const blankCount = countMap.get("") ?? 0;
  const pendingBrandIds = clientRows.filter((r) => r.status === "" || r.status === "New").map((r) => r.id);

  const buildTabHref = (s?: string) => {
    const p = new URLSearchParams();
    if (s) p.set("status", s);
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    if (printStatus) p.set("printStatus", printStatus);
    if (brand) p.set("brand", brand);
    if (courier) p.set("courier", courier);
    if (q) p.set("q", q);
    const qs = p.toString();
    return qs ? `/sales?${qs}` : "/sales";
  };

  const returnToHref = (() => {
    const p = new URLSearchParams();
    if (brand) p.set("brand", brand);
    if (courier) p.set("courier", courier);
    if (status) p.set("status", status);
    const qs = p.toString();
    return qs ? `/sales?${qs}` : "/sales";
  })();

  return (
    <>
      <h2>Sales / Orders{brand ? ` — ${brand}` : ""}{courier ? ` — ${courier}` : ""}{status === "Hold" ? " — Pickup Failed (Hold)" : ""}</h2>

      {brand && (
        <>
          {/* Visual Website / Page Switcher Pills */}
          <div className="tabs" style={{ marginBottom: 10 }}>
            <Link href="/website-orders" className="tab">All Website Queue</Link>
            {brandNames.map((b) => (
              <Link
                key={b}
                href={`/sales?brand=${encodeURIComponent(b)}`}
                className={`tab ${brand.toLowerCase() === b.toLowerCase() ? "active" : ""}`}
              >
                {b}
              </Link>
            ))}
          </div>

          {/* Top Button to Send Brand/Website Orders to Order Sheet as Confirmed */}
          <div
            className="card"
            style={{
              borderLeft: "4px solid var(--primary)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <div>
              <b>Selected Page / Website: <span className="badge info" style={{ fontSize: 13 }}>{brand}</span></b>
              <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
                Review or edit orders below, then send pending orders to the Order Sheet as <b>Confirmed</b> under <b>{brand}</b>.
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <form action={sendToOrderSheet} style={{ margin: 0 }}>
                <input type="hidden" name="mode" value="selected" />
                <input type="hidden" name="targetPageName" value={brand} />
                <input type="hidden" name="returnTo" value={returnToHref} />
                {pendingBrandIds.map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
                <button className="btn" disabled={pendingBrandIds.length === 0}>
                  Send All Pending ({pendingBrandIds.length}) to Order Sheet as {brand}
                </button>
              </form>
              <Link href={`/website-orders?site=${encodeURIComponent(brand)}`} className="btn secondary">
                Website Queue ({brand})
              </Link>
              <Link href="/sheet-edit?tab=orders" className="btn secondary">
                Open Order Sheet →
              </Link>
            </div>
          </div>
        </>
      )}

      {status === "Hold" && (
        <div className="card" style={{ background: "#fef3c7", color: "#92400e", borderLeft: "4px solid #f59e0b" }}>
          <b>Pickup Failed Orders:</b> Re-assign to Pathao / Steadfast directly using <b>Re-send Pathao</b> on each row or <b>Bulk Actions</b> below once the parcel is ready.
        </div>
      )}
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}
      {unacceptedDupGroups.length > 0 && (
        <div className="err" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div>
            <b>Warning: {unacceptedDupGroups.length} duplicate phone number(s) on {checkDate}:</b>{" "}
            {unacceptedDupGroups.slice(0, 5).map((g) => `${g.phone10} (${g.orders.map((o) => o.invoiceNo).join(", ")})`).join(" | ")}
            {unacceptedDupGroups.length > 5 ? ` (+${unacceptedDupGroups.length - 5} more)` : ""}
          </div>
          <small>Click <b>Same-day duplicate</b> or <b>Find Duplicates</b> below to compare.</small>
        </div>
      )}

      <div className="tabs">
        <Link href={buildTabHref()} className={`tab ${!status ? "active" : ""}`}>All ({totalCount})</Link>
        {(brand || blankCount > 0 || status === "BLANK") && (
          <Link href={buildTabHref("BLANK")} className={`tab ${status === "BLANK" ? "active" : ""}`}>
            Blank / Pending ({blankCount})
          </Link>
        )}
        {ORDER_STATUSES.map((s) => (
          <Link key={s} href={buildTabHref(s)} className={`tab ${status === s ? "active" : ""}`}>
            {s} ({countMap.get(s) ?? 0})
          </Link>
        ))}
      </div>

      <div className="toolbar">
        <Link className="btn" href={brand ? `/sales/new?pageName=${encodeURIComponent(brand)}` : "/sales/new"}>+ New order / invoice</Link>
        <Link className="btn secondary" href="/sales/bulk-print">Bulk Print Unprinted</Link>
        <DuplicatesModalClient checkDate={checkDate} groups={dupGroups} acceptAction={acceptDuplicate} deleteAction={deleteOrder} />
        <form className="toolbar" style={{ marginBottom: 0 }}>
          {status && <input type="hidden" name="status" value={status} />}
          {brand && <input type="hidden" name="brand" value={brand} />}
          {courier && <input type="hidden" name="courier" value={courier} />}
          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>
            From <input type="date" name="from" defaultValue={from} />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>
            To <input type="date" name="to" defaultValue={to} />
          </label>
          <select name="printStatus" defaultValue={printStatus ?? ""}>
            <option value="">Print Status: All</option>
            <option value="unprinted">Print (Not Printed)</option>
            <option value="printed">Printed</option>
          </select>
          <input name="q" placeholder="Search invoice, name, phone..." defaultValue={q} />
          <button className="btn secondary">Filter</button>
          {(from || to || printStatus || q || status) && (
            <Link href={brand ? `/sales?brand=${encodeURIComponent(brand)}` : "/sales"} className="btn danger" style={{ padding: "8px 12px" }}>Reset</Link>
          )}
        </form>
      </div>

      <SalesTableClient
        rows={clientRows}
        bulkAction={bulkOrderAction}
        inlineStatusAction={setOrderStatus}
        markPrintedAction={markPrinted}
        resendPathaoAction={sendToPathao}
        deleteAction={deleteOrder}
        targetPageName={brand ?? ""}
        returnTo={returnToHref}
      />
    </>
  );
}
