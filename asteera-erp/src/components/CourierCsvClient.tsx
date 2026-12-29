"use client";
import { useMemo, useState } from "react";
import { ORDER_STATUSES, isPaidReturn } from "@/lib/util";

export type OrderLookup = {
  id: number;
  invoiceNo: string;
  trackingNo: string;
  customerName: string;
  total: number;
  paid: number;
  paymentMode: string;
  status: string;
  courierPaid: number;
};

export type CashAccountOption = { id: number; name: string; balance: number };

type ParsedCsvRow = {
  ref: string;
  trackingNo: string;
  csvStatusRaw: string;
  mappedStatus: string;
  isPrepaid: boolean;
  collected: number;
  collectable: number;
  fee: number;
  deliveryFee: number;
  codFee: number;
  discount: number;
  shortCollected: boolean;
  netPaid: number;
  hasPayment: boolean;
  matched?: OrderLookup;
};

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else {
      if (c === '"') q = true;
      else if (c === ",") { row.push(cell.trim()); cell = ""; }
      else if (c === "\r" && text[i + 1] === "\n") { row.push(cell.trim()); rows.push(row); row = []; cell = ""; i++; }
      else if (c === "\n" || c === "\r") { row.push(cell.trim()); rows.push(row); row = []; cell = ""; }
      else cell += c;
    }
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows;
}

const numClean = (s: string | undefined) => {
  const n = Number(String(s ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

function mapCourierStatus(
  raw: string,
  collected: number,
  collectable: number,
  hasPayment: boolean,
  hasCollectableCol: boolean,
  matched?: OrderLookup
): { status: string; isPrepaid: boolean } {
  const s = raw.trim().toLowerCase();
  if (s === "return" || s.includes("return")) {
    return { status: "Returned", isPrepaid: false };
  }
  if ((s.includes("partial") || s === "delivery") && hasPayment && isPaidReturn(collected, collectable || matched?.total || 0)) {
    return { status: "Returned", isPrepaid: false };
  }
  if (s.includes("partial")) return { status: "Partial Delivery", isPrepaid: false };
  if (s === "delivery" && hasPayment) {
    if (hasCollectableCol && collectable === 0 && collected === 0) {
      return { status: "Delivered", isPrepaid: true };
    }
    if (collected <= 0 && (!hasCollectableCol || collectable > 0)) {
      if (matched && (matched.paymentMode === "Paid" || (matched.total > 0 && matched.paid >= matched.total))) {
        return { status: "Delivered", isPrepaid: true };
      }
      return { status: "Returned", isPrepaid: false };
    }
    if (collectable > 0 && collected < collectable) {
      return { status: "Partial Delivery", isPrepaid: false };
    }
    return { status: "Delivered", isPrepaid: matched?.paymentMode === "Paid" };
  }
  if (!s) return { status: "", isPrepaid: false };
  if (s.includes("deliver") && !s.includes("out for") && !s.includes("assign") && !s.includes("fail")) return { status: "Delivered", isPrepaid: false };
  if (s.includes("pick") && s.includes("fail")) return { status: "Pickup Failed", isPrepaid: false };
  if (s.includes("hold") || s.includes("fail")) return { status: "Hold", isPrepaid: false };
  if (s.includes("cancel")) return { status: "Cancelled", isPrepaid: false };
  if (s.includes("pick") || s.includes("transit") || s.includes("sort") || s.includes("hub") || s.includes("out for") || s.includes("assign") || s.includes("ship")) {
    return { status: "In Courier", isPrepaid: false };
  }
  const exact = ORDER_STATUSES.find((st) => st.toLowerCase() === s);
  return { status: exact ?? "", isPrepaid: false };
}

export default function CourierCsvClient({
  orders,
  accounts,
  applyAction,
}: {
  orders: OrderLookup[];
  accounts: CashAccountOption[];
  applyAction: (f: FormData) => Promise<void>;
}) {
  const [csvText, setCsvText] = useState("");
  const [courier, setCourier] = useState("Pathao");
  const [fallbackDelivered, setFallbackDelivered] = useState(true);
  const [recordFeeExpense, setRecordFeeExpense] = useState(true);
  const [accountId, setAccountId] = useState(accounts[0]?.id ? String(accounts[0].id) : "");

  const orderByRef = useMemo(() => {
    const m = new Map<string, OrderLookup>();
    for (const o of orders) {
      if (o.invoiceNo) m.set(o.invoiceNo.trim().toLowerCase(), o);
      if (o.trackingNo) m.set(o.trackingNo.trim().toLowerCase(), o);
    }
    return m;
  }, [orders]);

  const parsed = useMemo<ParsedCsvRow[]>(() => {
    if (!csvText.trim()) return [];
    const table = parseCsvLines(csvText).filter((r) => r.some(Boolean));
    if (table.length < 2) return [];
    const headers = table[0].map((h) => h.trim().toLowerCase());
    const findExactOrIncludes = (exacts: string[], includes: string[]) => {
      const ex = headers.findIndex((h) => exacts.includes(h));
      if (ex >= 0) return ex;
      return headers.findIndex((h) => includes.some((p) => h.includes(p)));
    };

    const invIdx = findExactOrIncludes(
      ["merchant_order_id", "invoice_no", "invoice no", "order_id", "order no"],
      ["merchant_order", "order_id", "order no", "invoice_no", "invoice no", "ref"]
    );
    const trackIdx = findExactOrIncludes(["consignment_id", "tracking_no", "tracking no"], ["consignment", "tracking"]);
    const statusIdx = findExactOrIncludes(["delivery_status", "order_status", "invoice type", "status"], ["delivery_status", "order_status", "invoice type", "status"]);
    const colIdx = findExactOrIncludes(["collected_amount", "collected", "cod"], ["collected", "cod_amount"]);
    const collectableIdx = findExactOrIncludes(["collectable_amount", "collectable"], ["collectable"]);
    // Final_Fee (after discount, with COD) is the real charge. Pathao lists Delivery_Fee before it, so it must be asked for first.
    const finalIdx = headers.indexOf("final_fee");
    const feeIdx = finalIdx >= 0 ? finalIdx : findExactOrIncludes(["delivery_fee", "charge", "fee"], ["final_fee", "charge", "fee", "cost"]);
    // Pathao splits the charge into a delivery fee and a COD fee next to the total (Final_Fee).
    const delFeeIdx = headers.findIndex((h) => /delivery[ _]?(fee|charge)/.test(h));
    const codFeeIdx = headers.findIndex((h) => /cod[ _]?(fee|charge)/.test(h));
    const discountIdxs = headers.map((h, i) => (/^(promo[ _])?discount$/.test(h) ? i : -1)).filter((i) => i >= 0);
    const netIdx = findExactOrIncludes(["payout", "net_paid", "net paid", "payable"], ["payout", "net", "payable", "settlement", "transfer"]);

    return table.slice(1).map((r) => {
      const ref1 = invIdx >= 0 ? (r[invIdx] ?? "").trim() : "";
      const ref2 = trackIdx >= 0 ? (r[trackIdx] ?? "").trim() : "";
      const matched = (ref1 ? orderByRef.get(ref1.toLowerCase()) : undefined) ?? (ref2 ? orderByRef.get(ref2.toLowerCase()) : undefined);
      const csvStatusRaw = statusIdx >= 0 ? (r[statusIdx] ?? "").trim() : "";
      const hasPayment = colIdx >= 0 || netIdx >= 0;
      const collected = colIdx >= 0 ? numClean(r[colIdx]) : 0;
      const collectable = collectableIdx >= 0 ? numClean(r[collectableIdx]) : 0;
      const fee = feeIdx >= 0 ? numClean(r[feeIdx]) : 0;
      const deliveryFee = delFeeIdx >= 0 ? Math.abs(numClean(r[delFeeIdx])) : 0;
      const codFee = codFeeIdx >= 0 ? Math.abs(numClean(r[codFeeIdx])) : 0;
      const discount = discountIdxs.reduce((sum, i) => sum + Math.abs(numClean(r[i])), 0);
      const shortCollected = collectableIdx >= 0 && !csvStatusRaw.toLowerCase().includes("return") && collected < collectable;
      const netPaid = netIdx >= 0 ? numClean(r[netIdx]) : Math.max(0, collected - fee);
      const { status: mappedStatus, isPrepaid } = mapCourierStatus(csvStatusRaw, collected, collectable, hasPayment, collectableIdx >= 0, matched);
      return { ref: ref1 || ref2, trackingNo: ref2, csvStatusRaw, mappedStatus, isPrepaid, collected, collectable, fee, deliveryFee, codFee, discount, shortCollected, netPaid, hasPayment, matched };
    });
  }, [csvText, orderByRef]);

  const matchedRows = parsed.filter((p) => p.matched);
  const totalNet = matchedRows.filter((r) => r.hasPayment).reduce((s, r) => s + r.netPaid, 0);
  const totalFees = matchedRows.reduce((s, r) => s + r.fee, 0);
  const fmt = (n: number) => new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(n);

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result ?? ""));
    reader.readAsText(f);
  }

  const mergedMap = new Map<number, {
    orderId: number;
    courierPaid: number;
    collected: number;
    fee: number;
    deliveryFee: number;
    codFee: number;
    discount: number;
    parts: { consignment: string; payout: number; fee: number }[];
    nextStatus: string;
    hasPayment: boolean;
    isPrepaid: boolean;
    existingPaid: number;
    orderTotal: number;
    trackingNo: string;
  }>();

  for (const r of matchedRows) {
    const o = r.matched!;
    const prev = mergedMap.get(o.id);
    const status = r.mappedStatus || (fallbackDelivered && r.hasPayment ? "Delivered" : "");
    const part = { consignment: r.trackingNo || r.ref, payout: r.netPaid, fee: r.fee };
    // A return parcel has its own consignment number; the order keeps the one it was sent with.
    const sentTracking = status === "Returned" && o.trackingNo ? "" : r.trackingNo;
    if (!prev) {
      mergedMap.set(o.id, {
        orderId: o.id,
        courierPaid: r.netPaid,
        collected: r.collected,
        fee: r.fee,
        deliveryFee: r.deliveryFee,
        codFee: r.codFee,
        discount: r.discount,
        parts: [part],
        nextStatus: status,
        hasPayment: r.hasPayment,
        isPrepaid: r.isPrepaid,
        existingPaid: o.paid,
        orderTotal: o.total,
        trackingNo: sentTracking,
      });
    } else {
      const nextStatus = status === "Returned" || prev.nextStatus === "Returned" ? "Returned" : (status || prev.nextStatus);
      mergedMap.set(o.id, {
        orderId: o.id,
        courierPaid: prev.courierPaid + r.netPaid,
        collected: prev.collected + r.collected,
        fee: prev.fee + r.fee,
        deliveryFee: prev.deliveryFee + r.deliveryFee,
        codFee: prev.codFee + r.codFee,
        discount: prev.discount + r.discount,
        parts: [...prev.parts, part],
        nextStatus,
        hasPayment: prev.hasPayment || r.hasPayment,
        isPrepaid: nextStatus === "Returned" ? false : (prev.isPrepaid || r.isPrepaid),
        existingPaid: o.paid,
        orderTotal: o.total,
        trackingNo: prev.trackingNo || sentTracking,
      });
    }
  }
  const payload = Array.from(mergedMap.values());

  return (
    <>
      <div className="card">
        <b>Upload or Paste Pathao / Courier CSV (Delivery Status &amp; Payment Settlement)</b>
        <p style={{ color: "var(--muted)", margin: "6px 0 10px", fontSize: 13 }}>
          Supports Pathao exports (<code>Consignment_ID</code>, <code>Invoice type</code>, <code>Collected_Amount</code>, <code>Collectable_Amount</code>, <code>Final_Fee</code>, <code>Payout</code>, <code>Merchant_Order_ID</code>) as well as Steadfast / RedX CSVs. Prepaid orders (<code>Collectable_Amount = 0</code> on delivery) are marked <b>Delivered (Prepaid)</b> without clearing paid amounts.
        </p>
        <div className="toolbar" style={{ marginBottom: 10 }}>
          <input type="file" accept=".csv,text/csv" onChange={onFile} />
          <select value={courier} onChange={(e) => setCourier(e.target.value)}>
            <option>Pathao</option>
            <option>Steadfast</option>
            <option>Carrybee</option>
            <option>RedX</option>
            <option>Other</option>
          </select>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Do not deposit to Cash Flow</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>Deposit to: {a.name} (৳ {fmt(a.balance)})</option>
            ))}
          </select>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={fallbackDelivered} onChange={(e) => setFallbackDelivered(e.target.checked)} />
            Default paid rows to Delivered (if no Status col)
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={recordFeeExpense} onChange={(e) => setRecordFeeExpense(e.target.checked)} />
            Auto-record Fees as Expense
          </label>
        </div>
        <p style={{ color: "var(--muted)", margin: "0 0 8px", fontSize: 13 }}>
          Uploading a file again is safe: only amounts not counted before are deposited or recorded as expense.
        </p>
        <textarea
          rows={5}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          placeholder="Paste Pathao CSV here (Consignment_ID, ..., Invoice type, Collected_Amount, ..., Final_Fee, ..., Payout, Merchant_Order_ID)"
          style={{ width: "100%", fontFamily: "monospace", fontSize: 12 }}
        />
      </div>

      {parsed.length > 0 && (
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 10 }}>
            <div>
              <b>Preview: {matchedRows.length}/{parsed.length} rows matched ({payload.length} unique orders)</b>
              {totalNet !== 0 && <> · Net Payout: <b>৳ {fmt(totalNet)}</b></>}
              {totalFees > 0 && <> · Courier Fees: <b>৳ {fmt(totalFees)}</b></>}
            </div>
            <form action={applyAction} style={{ margin: 0 }}>
              <input type="hidden" name="courier" value={courier} />
              <input type="hidden" name="accountId" value={accountId} />
              <input type="hidden" name="recordFeeExpense" value={recordFeeExpense ? "1" : "0"} />
              <input type="hidden" name="rowsJson" value={JSON.stringify(payload)} />
              <button className="btn" disabled={payload.length === 0}>
                Apply Updates ({payload.length} orders)
              </button>
            </form>
          </div>
          <table>
            <thead>
              <tr>
                <th>Merchant Order / Consignment</th>
                <th>Matched Order</th>
                <th>Customer</th>
                <th>ERP Status</th>
                <th>CSV Status</th>
                <th>Collected</th>
                <th>Final Fee</th>
                <th>Discount</th>
                <th>Payout</th>
                <th>Match</th>
              </tr>
            </thead>
            <tbody>
              {parsed.slice(0, 200).map((r, i) => {
                const targetStatus = r.mappedStatus || (fallbackDelivered && r.hasPayment ? "Delivered" : "");
                return (
                  <tr key={i} style={{ background: r.matched ? undefined : "#fef2f2" }}>
                    <td>{r.ref}{r.trackingNo && r.trackingNo !== r.ref ? <><br /><small>{r.trackingNo}</small></> : null}</td>
                    <td>{r.matched ? <b>{r.matched.invoiceNo}</b> : "—"}</td>
                    <td>{r.matched ? r.matched.customerName : "Not found"}</td>
                    <td>{r.matched ? <span className="badge">{r.matched.status}</span> : "—"}</td>
                    <td>
                      {targetStatus ? (
                        <>
                          <span className={`badge ${targetStatus === "Delivered" ? "ok" : targetStatus === "Returned" || targetStatus === "Cancelled" ? "bad" : "info"}`}>
                            {targetStatus}
                          </span>
                          {r.isPrepaid && <>{" "}<span className="badge info">Prepaid</span></>}
                        </>
                      ) : r.csvStatusRaw ? (
                        <small>{r.csvStatusRaw}</small>
                      ) : "—"}
                    </td>
                    <td>{r.hasPayment ? `৳ ${fmt(r.collected)}` : "—"}{r.shortCollected && <><br /><span className="badge warn">of ৳ {fmt(r.collectable)} · check</span></>}</td>
                    <td>{r.fee > 0 ? `৳ ${fmt(r.fee)}` : "—"}</td>
                    <td>{r.discount > 0 ? `৳ ${fmt(r.discount)}` : "—"}</td>
                    <td>{r.hasPayment ? <b>৳ {fmt(r.netPaid)}</b> : "—"}</td>
                    <td><span className={`badge ${r.matched ? "ok" : "bad"}`}>{r.matched ? "Matched" : "Unmatched"}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
