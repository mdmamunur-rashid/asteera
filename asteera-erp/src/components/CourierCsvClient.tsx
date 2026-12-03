"use client";
import { useMemo, useState } from "react";
import { ORDER_STATUSES } from "@/lib/util";

export type OrderLookup = {
  id: number;
  invoiceNo: string;
  trackingNo: string;
  customerName: string;
  total: number;
  status: string;
  courierPaid: number;
};

export type CashAccountOption = { id: number; name: string; balance: number };

type ParsedCsvRow = {
  ref: string;
  trackingNo: string;
  csvStatusRaw: string;
  mappedStatus: string;
  collected: number;
  fee: number;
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

function mapCourierStatus(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (!s) return "";
  if (s.includes("partial")) return "Partial Delivery";
  if (s.includes("paid return")) return "Paid Return";
  if (s.includes("return")) return "Returned";
  if (s.includes("deliver") && !s.includes("out for") && !s.includes("assign") && !s.includes("fail")) return "Delivered";
  if (s.includes("hold") || s.includes("fail")) return "Hold";
  if (s.includes("cancel")) return "Cancelled";
  if (s.includes("pick") || s.includes("transit") || s.includes("sort") || s.includes("hub") || s.includes("out for") || s.includes("assign") || s.includes("ship")) {
    return "In Courier";
  }
  const exact = ORDER_STATUSES.find((st) => st.toLowerCase() === s);
  return exact ?? "";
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
    const headers = table[0].map((h) => h.toLowerCase());
    const findIdx = (patterns: string[]) => headers.findIndex((h) => patterns.some((p) => h.includes(p)));
    const invIdx = Math.max(0, findIdx(["invoice", "merchant_order", "order_id", "order no", "ref"]));
    const trackIdx = findIdx(["tracking", "consignment"]);
    const statusIdx = findIdx(["delivery_status", "order_status", "status"]);
    const colIdx = findIdx(["collected", "cod", "cash", "amount"]);
    const feeIdx = findIdx(["charge", "fee", "cost"]);
    const netIdx = findIdx(["net", "payable", "paid", "settlement", "transfer"]);

    return table.slice(1).map((r) => {
      const ref1 = (r[invIdx] ?? "").trim();
      const ref2 = trackIdx >= 0 ? (r[trackIdx] ?? "").trim() : "";
      const matched = orderByRef.get(ref1.toLowerCase()) ?? (ref2 ? orderByRef.get(ref2.toLowerCase()) : undefined);
      const csvStatusRaw = statusIdx >= 0 ? (r[statusIdx] ?? "").trim() : "";
      const mappedStatus = mapCourierStatus(csvStatusRaw);
      const hasPayment = colIdx >= 0 || netIdx >= 0;
      const collected = colIdx >= 0 ? numClean(r[colIdx]) : 0;
      const fee = feeIdx >= 0 ? numClean(r[feeIdx]) : 0;
      const netPaid = netIdx >= 0 ? numClean(r[netIdx]) : Math.max(0, collected - fee);
      return { ref: ref1 || ref2, trackingNo: ref2, csvStatusRaw, mappedStatus, collected, fee, netPaid, hasPayment, matched };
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

  const payload = matchedRows.map((r) => ({
    orderId: r.matched!.id,
    courierPaid: r.netPaid,
    fee: r.fee,
    nextStatus: r.mappedStatus || (fallbackDelivered && r.hasPayment ? "Delivered" : ""),
    hasPayment: r.hasPayment,
    trackingNo: r.trackingNo,
  }));

  return (
    <>
      <div className="card">
        <b>Upload or Paste Pathao / Courier CSV (Delivery Status &amp; Payment Settlement)</b>
        <p style={{ color: "var(--muted)", margin: "6px 0 10px", fontSize: 13 }}>
          Supports both <b>Delivery Status CSVs</b> (<code>Invoice / Merchant Order ID</code>, <code>Consignment / Tracking ID</code>, <code>Delivery Status</code>) and <b>Payment Settlement CSVs</b> (<code>Collected / COD</code>, <code>Charge / Fee</code>, <code>Net Paid / Payable</code>).
        </p>
        <div className="toolbar" style={{ marginBottom: 10 }}>
          <input type="file" accept=".csv,text/csv" onChange={onFile} />
          <select value={courier} onChange={(e) => setCourier(e.target.value)}>
            <option>Pathao</option>
            <option>Steadfast</option>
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
        <textarea
          rows={5}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          placeholder="Or paste Pathao CSV here: Invoice,Consignment ID,Status,Collected,Charge,Net Paid"
          style={{ width: "100%", fontFamily: "monospace", fontSize: 12 }}
        />
      </div>

      {parsed.length > 0 && (
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 10 }}>
            <div>
              <b>Preview: {matchedRows.length}/{parsed.length} rows matched</b>
              {totalNet > 0 && <> · Net Payout: <b>৳ {fmt(totalNet)}</b></>}
              {totalFees > 0 && <> · Courier Fees: <b>৳ {fmt(totalFees)}</b></>}
            </div>
            <form action={applyAction} style={{ margin: 0 }}>
              <input type="hidden" name="courier" value={courier} />
              <input type="hidden" name="accountId" value={accountId} />
              <input type="hidden" name="recordFeeExpense" value={recordFeeExpense ? "1" : "0"} />
              <input type="hidden" name="rowsJson" value={JSON.stringify(payload)} />
              <button className="btn" disabled={matchedRows.length === 0}>
                Apply Updates ({matchedRows.length} orders)
              </button>
            </form>
          </div>
          <table>
            <thead>
              <tr>
                <th>CSV Ref</th>
                <th>Matched Order</th>
                <th>Customer</th>
                <th>ERP Status</th>
                <th>CSV Status</th>
                <th>Collected</th>
                <th>Fee</th>
                <th>Net Paid</th>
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
                        <span className={`badge ${targetStatus === "Delivered" ? "ok" : targetStatus === "Returned" || targetStatus === "Cancelled" ? "bad" : "info"}`}>
                          {targetStatus}
                        </span>
                      ) : r.csvStatusRaw ? (
                        <small>{r.csvStatusRaw}</small>
                      ) : "—"}
                    </td>
                    <td>{r.hasPayment ? `৳ ${fmt(r.collected)}` : "—"}</td>
                    <td>{r.fee > 0 ? `৳ ${fmt(r.fee)}` : "—"}</td>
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
