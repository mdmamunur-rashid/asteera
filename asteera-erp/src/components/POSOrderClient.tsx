"use client";
import { useMemo, useState } from "react";
import { detectDistrict } from "@/lib/bd-districts";
import { ORDER_STATUSES } from "@/lib/util";

export type POSProduct = {
  id: number;
  sku: string;
  name: string;
  size: string;
  category: string;
  salePrice: number;
  imageUrl: string;
  stock: number;
};

type CartItem = {
  itemId: number;
  sku: string;
  name: string;
  size: string;
  qty: number;
  price: number;
};

export default function POSOrderClient({
  products,
  brandNames,
  defaultDate,
  defaultPageName,
  createAction,
}: {
  products: POSProduct[];
  brandNames: string[];
  defaultDate: string;
  defaultPageName: string;
  createAction: (f: FormData) => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [quickSkuQuery, setQuickSkuQuery] = useState("");
  const [quickOpen, setQuickOpen] = useState(false);
  const [category, setCategory] = useState("All");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [district, setDistrict] = useState("");
  const [pageName, setPageName] = useState(defaultPageName);
  const [status, setStatus] = useState("Confirmed");
  const [paymentMode, setPaymentMode] = useState<"COD" | "Paid">("COD");
  const [deliveryCharge, setDeliveryCharge] = useState<number>(0);
  const [deliveryTouched, setDeliveryTouched] = useState(false);
  const [discount, setDiscount] = useState<number>(0);
  const [paid, setPaid] = useState<number>(0);
  const [note, setNote] = useState("");
  const [orderDate, setOrderDate] = useState(defaultDate);
  const [smartPaste, setSmartPaste] = useState("");

  function applySmartPaste(raw: string) {
    setSmartPaste(raw);
    if (!raw.trim()) return;
    const phoneMatch = raw.match(/(?:\+?88[-\s]?)?(01[3-9]\d[\d\s-]{7,10})/);
    if (phoneMatch) {
      const cleanPhone = phoneMatch[1].replace(/\D/g, "");
      if (cleanPhone.length >= 11) setPhone(cleanPhone.slice(0, 11));
    }
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let parsedName = "";
    let parsedAddr = "";
    let parsedNote = "";
    for (const line of lines) {
      const lower = line.toLowerCase();
      if (/^(name|customer|নাম)\s*[:\-–]/i.test(lower)) {
        parsedName = line.replace(/^(name|customer|নাম)\s*[:\-–]\s*/i, "").trim();
      } else if (/^(address|location|ঠিকানা|এলাকা)\s*[:\-–]/i.test(lower)) {
        parsedAddr = line.replace(/^(address|location|ঠিকানা|এলাকা)\s*[:\-–]\s*/i, "").trim();
      } else if (/^(note|notes|নোট)\s*[:\-–]/i.test(lower)) {
        parsedNote = line.replace(/^(note|notes|নোট)\s*[:\-–]\s*/i, "").trim();
      } else if (!/(?:\+?88)?01[3-9]\d{8}/.test(line.replace(/[\s-]/g, ""))) {
        if (!parsedName && line.length <= 40 && !detectDistrict(line)) {
          parsedName = line;
        } else if (!parsedAddr) {
          parsedAddr = line;
        }
      }
    }
    if (parsedName) setCustomerName(parsedName);
    if (parsedAddr) handleAddressChange(parsedAddr);
    if (parsedNote) setNote(parsedNote);
  }

  const fmt = (n: number) => new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(n);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) if (p.category) set.add(p.category);
    return ["All", ...Array.from(set)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (category !== "All" && p.category !== category) return false;
      if (!q) return true;
      return (
        p.sku.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.size.toLowerCase().includes(q)
      );
    });
  }, [products, category, search]);

  const cartQtyById = useMemo(() => {
    const m = new Map<number, number>();
    for (const c of cart) m.set(c.itemId, c.qty);
    return m;
  }, [cart]);

  function addToCart(p: POSProduct) {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.itemId === p.id);
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { itemId: p.id, sku: p.sku, name: p.name, size: p.size, qty: 1, price: p.salePrice }];
    });
  }

  function updateQty(itemId: number, qty: number) {
    if (qty <= 0) {
      setCart((prev) => prev.filter((c) => c.itemId !== itemId));
    } else {
      setCart((prev) => prev.map((c) => (c.itemId === itemId ? { ...c, qty } : c)));
    }
  }

  function updatePrice(itemId: number, price: number) {
    setCart((prev) => prev.map((c) => (c.itemId === itemId ? { ...c, price: Math.max(0, price) } : c)));
  }

  function handleAddressChange(val: string) {
    setAddress(val);
    const detected = detectDistrict(val);
    if (detected) {
      setDistrict(detected);
      if (!deliveryTouched) {
        setDeliveryCharge(detected.toLowerCase().includes("dhaka") ? 70 : 130);
      }
    }
  }

  const subtotal = cart.reduce((s, c) => s + c.qty * c.price, 0);
  const total = Math.max(0, subtotal + deliveryCharge - discount);
  const due = Math.max(0, total - paid);

  const serializedLines = JSON.stringify(cart.map((c) => ({ itemId: c.itemId, qty: c.qty, price: c.price })));

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.35fr) minmax(320px, 1fr)", gap: 16, alignItems: "start" }}>
      {/* LEFT: POS Product Catalog */}
      <div className="card" style={{ padding: 14 }}>
        <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
          <input
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                const q = search.trim().toLowerCase();
                const exact = products.find((p) => p.sku.toLowerCase() === q) ?? (filteredProducts.length === 1 ? filteredProducts[0] : null);
                if (exact) {
                  addToCart(exact);
                  setSearch("");
                }
              }
            }}
            placeholder="Scan SKU or search product name / size (Press Enter to add)..."
            style={{ flex: 1, minWidth: 220, padding: "10px 12px", fontSize: 14 }}
          />
          {search && (
            <button type="button" className="btn secondary" onClick={() => setSearch("")}>Clear</button>
          )}
        </div>

        {categories.length > 2 && (
          <div className="tabs" style={{ marginBottom: 12 }}>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`tab ${category === cat ? "active" : ""}`}
                style={{ cursor: "pointer" }}
                onClick={() => setCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10, maxHeight: "68vh", overflowY: "auto", paddingRight: 4 }}>
          {filteredProducts.map((p) => {
            const inCartQty = cartQtyById.get(p.id) ?? 0;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => addToCart(p)}
                style={{
                  textAlign: "left",
                  padding: 10,
                  borderRadius: 8,
                  border: inCartQty > 0 ? "2px solid var(--primary)" : "1px solid var(--line)",
                  background: inCartQty > 0 ? "#eff6ff" : "#fff",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  position: "relative",
                }}
              >
                {inCartQty > 0 && (
                  <span className="badge ok" style={{ position: "absolute", top: 6, right: 6, fontSize: 11 }}>
                    ×{inCartQty}
                  </span>
                )}
                {p.imageUrl ? (
                  <img
                    src={p.imageUrl}
                    alt={p.name}
                    style={{ width: "100%", height: 92, objectFit: "cover", borderRadius: 6, background: "#f8fafc" }}
                  />
                ) : (
                  <div style={{ width: "100%", height: 92, borderRadius: 6, background: "#f1f5f9", display: "flex", alignItems: "center", justifyContent: "center", color: "#94a3b8", fontSize: 12 }}>
                    {p.sku}
                  </div>
                )}
                <div style={{ fontSize: 11, color: "var(--muted)", fontWeight: 700 }}>{p.sku} {p.size ? `· ${p.size}` : ""}</div>
                <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.25, color: "#0f172a" }}>{p.name}</div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "auto" }}>
                  <b style={{ color: "var(--primary)", fontSize: 14 }}>৳ {fmt(p.salePrice)}</b>
                  <small style={{ color: p.stock > 0 ? "#15803d" : "#b91c1c", fontWeight: 600 }}>
                    Stock: {p.stock}
                  </small>
                </div>
              </button>
            );
          })}
          {filteredProducts.length === 0 && (
            <div style={{ gridColumn: "1 / -1", textAlign: "center", padding: 32, color: "var(--muted)" }}>
              No matching products found.
            </div>
          )}
        </div>
      </div>

      {/* RIGHT: Live Cart & Checkout */}
      <form action={createAction} className="card" style={{ padding: 14 }}>
        <input type="hidden" name="lines" value={serializedLines} />
        <input type="hidden" name="district" value={district} />
        <input type="hidden" name="productSku" value={cart.map((c) => c.sku).join(", ")} />
        <input type="hidden" name="productNameList" value={cart.map((c) => c.name).join(" / ")} />
        <input type="hidden" name="productQty" value={cart.map((c) => String(c.qty)).join(", ")} />
        <input type="hidden" name="size" value={cart.map((c) => c.size).filter(Boolean).join(" / ")} />

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>Order Cart ({cart.reduce((s, c) => s + c.qty, 0)} items)</h3>
          {cart.length > 0 && (
            <button type="button" className="link" onClick={() => setCart([])} style={{ color: "#dc2626" }}>Clear Cart</button>
          )}
        </div>

        {/* Quick SKU / Product Auto-Search Dropdown */}
        <div style={{ position: "relative", marginBottom: 10 }}>
          <input
            type="text"
            value={quickSkuQuery}
            onFocus={() => setQuickOpen(true)}
            onBlur={() => setTimeout(() => setQuickOpen(false), 160)}
            onChange={(e) => { setQuickSkuQuery(e.target.value); setQuickOpen(true); }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                const q = quickSkuQuery.trim().toLowerCase();
                const list = products.filter((p) => !q || p.sku.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || p.size.toLowerCase().includes(q));
                if (list.length > 0) {
                  addToCart(list[0]);
                  setQuickSkuQuery("");
                  setQuickOpen(false);
                }
              } else if (e.key === "Escape") {
                setQuickOpen(false);
              }
            }}
            placeholder="Type SKU or product name to select..."
            style={{ width: "100%", padding: "8px 10px", fontSize: 13 }}
          />
          {quickOpen && (
            <div style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 40, maxHeight: 220, overflowY: "auto", background: "#fff", border: "1px solid var(--line)", borderRadius: 6, boxShadow: "0 8px 24px rgba(15,23,42,0.14)" }}>
              {products
                .filter((p) => {
                  const q = quickSkuQuery.trim().toLowerCase();
                  return !q || p.sku.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || p.size.toLowerCase().includes(q);
                })
                .slice(0, 35)
                .map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      addToCart(p);
                      setQuickSkuQuery("");
                      setQuickOpen(false);
                    }}
                    style={{ display: "flex", justifyContent: "space-between", width: "100%", textAlign: "left", padding: "7px 10px", fontSize: 12.5, border: "none", borderBottom: "1px solid #f1f5f9", background: "#fff", cursor: "pointer" }}
                  >
                    <span><b>{p.sku}</b> — {p.name} {p.size}</span>
                    <span style={{ color: "var(--primary)", fontWeight: 600 }}>৳{fmt(p.salePrice)}</span>
                  </button>
                ))}
            </div>
          )}
        </div>

        {/* Cart Items */}
        <div style={{ maxHeight: 220, overflowY: "auto", border: "1px solid var(--line)", borderRadius: 6, marginBottom: 12 }}>
          {cart.length === 0 ? (
            <div style={{ padding: 20, textAlign: "center", color: "var(--muted)", fontSize: 13 }}>
              Click products on the left to add them to the order.
            </div>
          ) : (
            <table style={{ fontSize: 12 }}>
              <thead>
                <tr>
                  <th>Item</th>
                  <th style={{ width: 92 }}>Qty</th>
                  <th style={{ width: 78 }}>Price</th>
                  <th style={{ width: 72 }}>Total</th>
                  <th style={{ width: 28 }} />
                </tr>
              </thead>
              <tbody>
                {cart.map((c) => (
                  <tr key={c.itemId}>
                    <td>
                      <b>{c.name}</b><br />
                      <small style={{ color: "var(--muted)" }}>{c.sku} {c.size}</small>
                    </td>
                    <td>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <button type="button" className="btn secondary" style={{ padding: "2px 7px" }} onClick={() => updateQty(c.itemId, c.qty - 1)}>-</button>
                        <input
                          type="number"
                          min={1}
                          value={c.qty}
                          onChange={(e) => updateQty(c.itemId, Math.max(1, Number(e.target.value) || 1))}
                          style={{ width: 40, textAlign: "center", padding: "2px 4px", fontSize: 12 }}
                        />
                        <button type="button" className="btn secondary" style={{ padding: "2px 7px" }} onClick={() => updateQty(c.itemId, c.qty + 1)}>+</button>
                      </div>
                    </td>
                    <td>
                      <input
                        type="number"
                        step="any"
                        value={c.price}
                        onChange={(e) => updatePrice(c.itemId, Number(e.target.value) || 0)}
                        style={{ width: 68, padding: "2px 4px", fontSize: 12 }}
                      />
                    </td>
                    <td><b>৳{fmt(c.qty * c.price)}</b></td>
                    <td>
                      <button type="button" className="link" style={{ color: "#dc2626" }} onClick={() => updateQty(c.itemId, 0)}>×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Smart Paste Parser */}
        <div style={{ marginBottom: 10 }}>
          <textarea
            rows={2}
            value={smartPaste}
            onChange={(e) => applySmartPaste(e.target.value)}
            placeholder="Smart Paste: Paste WhatsApp / Messenger order text (Name, Phone, Address) to auto-fill..."
            style={{ width: "100%", fontSize: 12, padding: "6px 8px", borderRadius: 6, border: "1px dashed #94a3b8", background: "#f8fafc" }}
          />
        </div>

        {/* Customer & Delivery Fields */}
        <div className="form" style={{ gap: 8, marginBottom: 10 }}>
          <label>Customer Name *<input name="customerName" value={customerName} onChange={(e) => setCustomerName(e.target.value)} required placeholder="Full name" /></label>
          <label>Phone<input name="phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX" /></label>
          <label style={{ gridColumn: "1 / -1" }}>
            Address {district && <span className="badge info" style={{ marginLeft: 6 }}>{district}</span>}
            <input name="address" value={address} onChange={(e) => handleAddressChange(e.target.value)} placeholder="House, road, area, district..." />
          </label>
          <label>Page / Source
            <select name="pageName" value={pageName} onChange={(e) => setPageName(e.target.value)}>
              {brandNames.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
          <label>Status
            <select name="status" value={status} onChange={(e) => setStatus(e.target.value)}>
              {ORDER_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label>Date<input type="date" name="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} /></label>
          <label>Payment
            <select name="paymentMode" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value === "Paid" ? "Paid" : "COD")}>
              <option value="COD">COD</option>
              <option value="Paid">Paid</option>
            </select>
          </label>
          <label>Delivery (৳)
            <input
              type="number"
              step="any"
              name="deliveryCharge"
              value={deliveryCharge}
              onChange={(e) => { setDeliveryTouched(true); setDeliveryCharge(Number(e.target.value) || 0); }}
            />
          </label>
          <label>Discount (৳)
            <input type="number" step="any" name="discount" value={discount} onChange={(e) => setDiscount(Number(e.target.value) || 0)} />
          </label>
          <label>Paid Now (৳)
            <div style={{ display: "flex", gap: 4 }}>
              <input type="number" step="any" name="paid" value={paid} onChange={(e) => setPaid(Number(e.target.value) || 0)} style={{ flex: 1 }} />
              <button
                type="button"
                className="btn secondary"
                style={{ padding: "4px 8px", fontSize: 11 }}
                onClick={() => { setPaid(total); setPaymentMode("Paid"); }}
              >
                Full
              </button>
            </div>
          </label>
          <label>Note<input name="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note" /></label>
        </div>

        {/* POS Totals Summary */}
        <div style={{ background: "#f8fafc", border: "1px solid var(--line)", borderRadius: 8, padding: 12, marginBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
            <span>Subtotal</span><span>৳ {fmt(subtotal)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
            <span>Delivery + Discount</span><span>+৳ {fmt(deliveryCharge)} / -৳ {fmt(discount)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 18, fontWeight: 700, marginTop: 6, paddingTop: 6, borderTop: "1px solid var(--line)" }}>
            <span>Grand Total</span><span>৳ {fmt(total)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 15, fontWeight: 700, color: due > 0 ? "#b91c1c" : "#15803d", marginTop: 4 }}>
            <span>{due > 0 ? "COD / Due" : "Paid in Full"}</span><span>৳ {fmt(due)}</span>
          </div>
        </div>

        <button className="btn" style={{ width: "100%", padding: "12px 16px", fontSize: 15 }} disabled={cart.length === 0 || !customerName.trim()}>
          Create Order &amp; Invoice
        </button>
      </form>
    </div>
  );
}
