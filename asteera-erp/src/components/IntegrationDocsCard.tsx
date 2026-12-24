"use client";
import { useState } from "react";

const WEBSITE_ENDPOINT = "https://asteeraerp.com/api/orders/website";
const WEBHOOK_ENDPOINT = "https://asteeraerp.com/api/webhooks/courier";

const SAMPLE_JSON = `{
  "pageName": "Hayabin",
  "websiteOrderNo": "HYB-10245",
  "customerName": "Ayesha Akter",
  "phone": "01816103826",
  "address": "House 12, Road 4, Uttara Sector 10, Dhaka",
  "district": "Dhaka",
  "deliveryCharge": 70,
  "discount": 0,
  "total": 3070,
  "paid": 0,
  "paymentMode": "COD",
  "note": "1 ta hijab soho",
  "items": [
    {
      "sku": "X19",
      "name": "Luxury Abaya",
      "size": "54",
      "qty": 1,
      "price": 3000
    }
  ]
}`;

const SAMPLE_CURL = `curl -X POST ${WEBSITE_ENDPOINT} \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_WEBSITE_API_KEY" \\
  -d '${SAMPLE_JSON.replace(/\n\s*/g, " ")}'`;

const SAMPLE_LARAVEL = `use Illuminate\\Support\\Facades\\Http;

$response = Http::withHeaders([
    'x-api-key' => env('ASTEERA_ERP_API_KEY', ''),
])->post('${WEBSITE_ENDPOINT}', [
    'pageName'       => env('ASTEERA_ERP_PAGE_NAME', 'Hayabin'),
    'websiteOrderNo' => (string) $order->order_number,
    'customerName'   => $order->customer_name,
    'phone'          => $order->customer_phone,
    'address'        => $order->shipping_address,
    'district'       => $order->district ?? '',
    'deliveryCharge' => (float) $order->shipping_cost,
    'discount'       => (float) $order->discount_amount,
    'total'          => (float) $order->grand_total,
    'paid'           => (float) $order->paid_amount,
    'paymentMode'    => $order->payment_status === 'paid' ? 'Paid' : 'COD',
    'note'           => $order->note ?? '',
    'items'          => $order->items->map(fn ($it) => [
        'sku'   => $it->sku,
        'name'  => $it->product_name,
        'size'  => $it->size ?? '',
        'qty'   => (int) $it->quantity,
        'price' => (float) $it->unit_price,
    ])->values()->all(),
]);`;

const SAMPLE_RESPONSE = `{
  "ok": true,
  "count": 1,
  "orders": [
    {
      "id": 128,
      "invoiceNo": "",
      "websiteOrderNo": "HYB-10245",
      "pageName": "Hayabin"
    }
  ]
}`;

export default function IntegrationDocsCard({ hasApiKey }: { hasApiKey: boolean }) {
  const [copied, setCopied] = useState("");
  const [tab, setTab] = useState<"json" | "laravel" | "curl">("json");

  function copyText(label: string, text: string) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(label);
      setTimeout(() => setCopied(""), 2000);
    });
  }

  const preStyle: React.CSSProperties = {
    background: "#0b2d29",
    color: "#f6efe2",
    padding: "12px 14px",
    borderRadius: 8,
    fontSize: 12,
    lineHeight: 1.5,
    overflowX: "auto",
    margin: "6px 0 0",
    border: "1px solid #134e4a",
  };

  return (
    <div className="card" style={{ borderLeft: "4px solid var(--teal)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
        <h3 style={{ margin: 0 }}>API &amp; Website Integration Documentation</h3>
        <span className={`badge ${hasApiKey ? "ok" : "warn"}`}>
          {hasApiKey ? "API Key Protected (x-api-key required)" : "API Key Optional (none set)"}
        </span>
      </div>

      <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 0 }}>
        Share this documentation with your website developers (Hayabin, Asteera, etc.) to push website orders directly into the Asteera ERP Order Sheet.
      </p>

      {/* Endpoints Quick Copy */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10, marginBottom: 14 }}>
        <div style={{ padding: 10, border: "1px solid var(--line)", borderRadius: 8, background: "var(--surface-subtle)" }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--teal-dark)", marginBottom: 4 }}>
            Website Orders API (POST — Single or Bulk)
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <code style={{ fontSize: 12, wordBreak: "break-all" }}>{WEBSITE_ENDPOINT}</code>
            <button type="button" className="btn secondary" style={{ padding: "2px 8px", fontSize: 11 }} onClick={() => copyText("website-url", WEBSITE_ENDPOINT)}>
              {copied === "website-url" ? "Copied ✓" : "Copy"}
            </button>
          </div>
        </div>

        <div style={{ padding: 10, border: "1px solid var(--line)", borderRadius: 8, background: "var(--surface-subtle)" }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--teal-dark)", marginBottom: 4 }}>
            Courier Webhook URL (Pathao &amp; Steadfast)
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <code style={{ fontSize: 12, wordBreak: "break-all" }}>{WEBHOOK_ENDPOINT}</code>
            <button type="button" className="btn secondary" style={{ padding: "2px 8px", fontSize: 11 }} onClick={() => copyText("webhook-url", WEBHOOK_ENDPOINT)}>
              {copied === "webhook-url" ? "Copied ✓" : "Copy"}
            </button>
          </div>
        </div>
      </div>

      {/* Authentication & Workflow Notes */}
      <div style={{ fontSize: 12.5, marginBottom: 14, lineHeight: 1.55 }}>
        <b>Headers:</b> <code>Content-Type: application/json</code>
        {" · "}
        <code>x-api-key: &lt;Website Orders API Key&gt;</code> (or <code>Authorization: Bearer &lt;KEY&gt;</code> — required only if set above).
        <br />
        <b>Behavior:</b> Orders land directly in <b>Order Sheet</b> (<code>/sheet-edit?tab=orders</code>) with blank status and no invoice number until <b>Generate Bill</b> is clicked.
        If <code>district</code> is omitted, ERP auto-detects it from <code>address</code> (English/Bangla/postal code).
        If <code>pageName</code> is omitted, ERP detects it from the HTTP <code>Origin</code>/<code>Referer</code> header. Always send <code>pageName</code> (e.g. <code>&quot;Hayabin&quot;</code> or <code>&quot;Asteera&quot;</code>) so Pathao routes to the right merchant.
      </div>

      {/* Code Examples Tabs */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <div className="tabs" style={{ marginBottom: 0 }}>
          <button type="button" className={`tab ${tab === "json" ? "active" : ""}`} onClick={() => setTab("json")}>JSON Payload</button>
          <button type="button" className={`tab ${tab === "laravel" ? "active" : ""}`} onClick={() => setTab("laravel")}>Laravel / PHP</button>
          <button type="button" className={`tab ${tab === "curl" ? "active" : ""}`} onClick={() => setTab("curl")}>cURL Test</button>
        </div>
        <button
          type="button"
          className="btn secondary"
          style={{ padding: "4px 10px", fontSize: 11.5 }}
          onClick={() => copyText("snippet", tab === "json" ? SAMPLE_JSON : tab === "laravel" ? SAMPLE_LARAVEL : SAMPLE_CURL)}
        >
          {copied === "snippet" ? "Copied ✓" : "Copy Snippet"}
        </button>
      </div>

      {tab === "json" && (
        <>
          <pre style={preStyle}>{SAMPLE_JSON}</pre>
          <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 6 }}>
            <b>Bulk support:</b> Send a JSON array <code>[order1, order2]</code> or <code>{`{ "orders": [order1, order2] }`}</code>.
          </div>
          <div style={{ fontSize: 12, fontWeight: 700, marginTop: 10 }}>Success Response (<code>HTTP 201</code>):</div>
          <pre style={preStyle}>{SAMPLE_RESPONSE}</pre>
        </>
      )}
      {tab === "laravel" && <pre style={preStyle}>{SAMPLE_LARAVEL}</pre>}
      {tab === "curl" && <pre style={preStyle}>{SAMPLE_CURL}</pre>}

      {/* Field Reference Table */}
      <details style={{ marginTop: 14 }}>
        <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: 13, color: "var(--teal-dark)" }}>
          Supported Field Names &amp; Aliases (Click to expand)
        </summary>
        <div style={{ overflowX: "auto", marginTop: 8 }}>
          <table style={{ fontSize: 12 }}>
            <thead>
              <tr><th>Field</th><th>Accepted Aliases</th><th>Notes</th></tr>
            </thead>
            <tbody>
              <tr><td><code>pageName</code></td><td><code>page_name</code>, <code>website</code>, <code>site</code>, <code>store</code>, <code>source</code></td><td>Brand/website name (e.g. <code>Hayabin</code>, <code>Asteera</code>). Falls back to Origin domain.</td></tr>
              <tr><td><code>websiteOrderNo</code></td><td><code>website_order_no</code>, <code>order_no</code>, <code>order_number</code>, <code>order_id</code>, <code>id</code></td><td>Reference order ID from your website.</td></tr>
              <tr><td><code>customerName</code></td><td><code>customer_name</code>, <code>name</code>, <code>billing_name</code></td><td>Customer full name.</td></tr>
              <tr><td><code>phone</code></td><td><code>customer_phone</code>, <code>billing_phone</code>, <code>mobile</code></td><td>Bangladesh 11-digit phone number.</td></tr>
              <tr><td><code>address</code></td><td><code>customer_address</code>, <code>billing_address</code>, <code>shipping_address</code></td><td>Full delivery address (English or Bangla).</td></tr>
              <tr><td><code>district</code></td><td><code>city</code></td><td>Optional — auto-detected from <code>address</code> if omitted.</td></tr>
              <tr><td><code>items</code></td><td><code>line_items</code></td><td>Array of <code>{`{ sku, name, size, qty, price }`}</code>. Matches ERP Inventory by <code>sku</code>.</td></tr>
              <tr><td><code>deliveryCharge</code></td><td><code>delivery_charge</code>, <code>shipping_total</code>, <code>delivery</code></td><td>Defaults to 70 (Dhaka) / 130 (outside Dhaka) if omitted.</td></tr>
              <tr><td><code>discount</code></td><td><code>discount_total</code></td><td>Optional discount amount (default 0).</td></tr>
              <tr><td><code>total</code></td><td><code>order_total</code>, <code>grand_total</code></td><td>Grand total payable.</td></tr>
              <tr><td><code>paid</code></td><td><code>advance</code>, <code>prepaid</code></td><td>Prepaid / advance amount (default 0).</td></tr>
              <tr><td><code>paymentMode</code></td><td><code>payment_mode</code>, <code>payment_method</code></td><td><code>COD</code> or <code>Paid</code> (auto-Paid if <code>paid &gt;= total</code>).</td></tr>
              <tr><td><code>note</code></td><td><code>customer_note</code>, <code>notes</code></td><td>Delivery or customer instructions.</td></tr>
            </tbody>
          </table>
        </div>
      </details>

      {/* Pathao / Steadfast Webhook Note */}
      <details style={{ marginTop: 10 }}>
        <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: 13, color: "var(--teal-dark)" }}>
          Pathao &amp; Steadfast Webhook Setup (Click to expand)
        </summary>
        <div style={{ fontSize: 12.5, marginTop: 8, lineHeight: 1.6 }}>
          1. In Pathao Merchant Portal → <b>Developer&apos;s API → Webhook Integration</b>, set Callback URL to <code>{WEBHOOK_ENDPOINT}</code>.<br />
          2. Set <b>Pathao Webhook Secret</b> in the card above to match the secret configured in Pathao.<br />
          3. Live delivery status updates (<code>Delivered</code>, <code>Partial Delivery</code>, <code>Returned</code>, <code>Hold</code>, etc.) automatically update the matching order in the Order Sheet by tracking / consignment ID or invoice number.
        </div>
      </details>
    </div>
  );
}
