"use client";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import type { CreateOrderResult } from "@/app/(app)/sales/actions";
import { BD_DISTRICTS, detectDistrict } from "@/lib/bd-districts";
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
  imageUrl: string;
  qty: number;
  skuPrice: number;
  price: number;
};

const BN_DIGITS: Record<string, string> = {
  "০": "0", "১": "1", "২": "2", "৩": "3", "৪": "4",
  "৫": "5", "৬": "6", "৭": "7", "৮": "8", "৯": "9",
};

function bnToEnDigits(s: string): string {
  return s.replace(/[০-৯]/g, (ch) => BN_DIGITS[ch] ?? ch);
}

const BN_DISTRICT_HINTS: [string, string][] = [
  // Check major districts FIRST so village names (e.g. মগবাজার in কক্সবাজার) never override an explicit district
  ["কক্সবাজার", "Cox's Bazar"], ["চট্টগ্রাম", "Chattogram"], ["চিটাগাং", "Chattogram"],
  ["সিলেট", "Sylhet"], ["রাজশাহী", "Rajshahi"], ["খুলনা", "Khulna"], ["বরিশাল", "Barishal"],
  ["রংপুর", "Rangpur"], ["ময়মনসিংহ", "Mymensingh"], ["ময়মনসিংহ", "Mymensingh"],
  ["কুমিল্লা", "Cumilla"], ["গাজীপুর", "Gazipur"], ["নারায়ণগঞ্জ", "Narayanganj"],
  ["নারায়ণগঞ্জ", "Narayanganj"], ["বগুড়া", "Bogura"], ["বগুড়া", "Bogura"],
  ["যশোর", "Jashore"], ["নোয়াখালী", "Noakhali"], ["নোয়াখালী", "Noakhali"],
  ["ফেনী", "Feni"], ["টাঙ্গাইল", "Tangail"], ["ব্রাহ্মণবাড়িয়া", "Brahmanbaria"],
  ["দিনাজপুর", "Dinajpur"], ["পাবনা", "Pabna"], ["কুষ্টিয়া", "Kushtia"],
  ["ফরিদপুর", "Faridpur"], ["নরসিংদী", "Narsingdi"], ["মানিকগঞ্জ", "Manikganj"],
  ["মুন্সিগঞ্জ", "Munshiganj"], ["কিশোরগঞ্জ", "Kishoreganj"], ["জামালপুর", "Jamalpur"],
  ["সিরাজগঞ্জ", "Sirajganj"], ["নওগাঁ", "Naogaon"], ["নাটোর", "Natore"],
  ["সাতক্ষীরা", "Satkhira"], ["চাঁদপুর", "Chandpur"], ["লক্ষ্মীপুর", "Lakshmipur"],
  ["হবিগঞ্জ", "Habiganj"], ["মৌলভীবাজার", "Moulvibazar"], ["সুনামগঞ্জ", "Sunamganj"],
  ["পটুয়াখালী", "Patuakhali"], ["ভোলা", "Bhola"], ["চকরিয়া", "Cox's Bazar"], ["চকরিয়া", "Cox's Bazar"],
  ["ঢাকা", "Dhaka"], ["উত্তরা", "Dhaka"], ["মিরপুর", "Dhaka"], ["ধানমন্ডি", "Dhaka"],
  ["গুলশান", "Dhaka"], ["বনানী", "Dhaka"], ["মোহাম্মদপুর", "Dhaka"], ["বসুন্ধরা", "Dhaka"],
  ["ফকিরাপুল", "Dhaka"], ["মতিঝিল", "Dhaka"], ["বাড্ডা", "Dhaka"], ["রামপুরা", "Dhaka"],
  ["খিলগাঁও", "Dhaka"], ["বনশ্রী", "Dhaka"], ["মালিবাগ", "Dhaka"], ["মগবাজার", "Dhaka"],
  ["যাত্রাবাড়ী", "Dhaka"], ["যাত্রাবাড়ি", "Dhaka"], ["সাভার", "Dhaka"], ["কেরানীগঞ্জ", "Dhaka"],
];

function detectDistrictBnEn(text: string): string {
  const en = detectDistrict(text);
  if (en) return en;
  for (const [bn, dist] of BN_DISTRICT_HINTS) {
    if (text.includes(bn)) return dist;
  }
  return "";
}

function stripLeadingDecor(line: string): string {
  return line.replace(/^[\s•·\-*▪▫►▶✅✔📌👤📞📱📍🏠📝👉⭐🔹🔸]+/u, "").trim();
}

export default function POSOrderClient({
  products,
  brandNames,
  defaultDate,
  defaultPageName,
  isModerator = false,
  createAction,
}: {
  products: POSProduct[];
  brandNames: string[];
  defaultDate: string;
  defaultPageName: string;
  isModerator?: boolean;
  createAction: (f: FormData) => Promise<CreateOrderResult>;
}) {
  const [search, setSearch] = useState("");
  const [quickSkuQuery, setQuickSkuQuery] = useState("");
  const [quickOpen, setQuickOpen] = useState(false);
  const [showMobileCatalog, setShowMobileCatalog] = useState(false);
  const [category, setCategory] = useState("All");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [district, setDistrict] = useState("");
  const [pageName, setPageName] = useState(defaultPageName);
  const [status, setStatus] = useState(isModerator ? "New" : "Confirmed");
  const [paymentMode, setPaymentMode] = useState<"COD" | "Paid">("COD");
  const [deliveryCharge, setDeliveryCharge] = useState<number>(0);
  const [deliveryTouched, setDeliveryTouched] = useState(false);
  const [manualTotal, setManualTotal] = useState<string>("");
  const [totalTouched, setTotalTouched] = useState(false);
  const [paid, setPaid] = useState<number>(0);
  const [note, setNote] = useState("");
  const [orderSize, setOrderSize] = useState("");
  const [sizeTouched, setSizeTouched] = useState(false);
  const [orderDate, setOrderDate] = useState(defaultDate);
  const [smartPaste, setSmartPaste] = useState("");
  const [pasteSummary, setPasteSummary] = useState("");
  const [isPending, startTransition] = useTransition();
  const [sessionCount, setSessionCount] = useState(0);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string; warn?: string; orderId?: number } | null>(null);

  function resetFormForNextOrder() {
    setCart([]);
    setCustomerName("");
    setPhone("");
    setAddress("");
    setDistrict("");
    setPaymentMode("COD");
    setDeliveryCharge(0);
    setDeliveryTouched(false);
    setManualTotal("");
    setTotalTouched(false);
    setPaid(0);
    setNote("");
    setOrderSize("");
    setSizeTouched(false);
    setSmartPaste("");
    setPasteSummary("");
    setQuickSkuQuery("");
    setQuickOpen(false);
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isPending || cart.length === 0 || !customerName.trim()) return;
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      try {
        const res = await createAction(formData);
        if (res.ok) {
          setSessionCount((n) => n + 1);
          setToast({
            type: "ok",
            text: `Order #${res.invoiceNo} has been created for ${res.customerName} (${res.pageName || pageName})`,
            warn: res.dupWarn,
            orderId: res.id,
          });
          resetFormForNextOrder();
          if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          setToast({ type: "err", text: res.error || "Failed to create order." });
        }
      } catch {
        setToast({ type: "err", text: "Network or server error while creating order." });
      }
    });
  }

  function applySmartPaste(raw: string) {
    setSmartPaste(raw);
    if (!raw.trim()) {
      setPasteSummary("");
      return;
    }

    const normalized = bnToEnDigits(raw);
    const filled: string[] = [];

    // 1. Extract Bangladesh mobile number (handles Bangla digits, +88, spaces, dashes)
    const phoneMatch = normalized.match(/(?:\+?880?1|01)[3-9][\d\s-]{8,12}/);
    let foundPhone = "";
    if (phoneMatch) {
      let digits = phoneMatch[0].replace(/\D/g, "");
      if (digits.startsWith("880")) digits = "0" + digits.slice(3);
      else if (digits.startsWith("88")) digits = digits.slice(2);
      if (digits.length >= 11) {
        foundPhone = digits.slice(0, 11);
        setPhone(foundPhone);
        filled.push("Phone");
      }
    }

    // 2. Parse line-by-line (supports both English and Bangla labels + ":" or "ঃ" or "-" or "=")
    const rawLines = normalized.split(/\r?\n/).map(stripLeadingDecor).filter(Boolean);
    const SEP = "\\s*[:ঃ\\-–—=]+\\s*";
    const nameRe = new RegExp(`^(?:customer\\s*name|full\\s*name|name|customer|গ্রাহকের\\s*নাম|কাস্টমারের\\s*নাম|কাস্টমার\\s*নাম|কাস্টমার|গ্রাহক|নাম)${SEP}(.+)$`, "i");
    const phoneRe = new RegExp(`^(?:phone\\s*number|mobile\\s*number|phone|mobile|contact|cell|number|ফোন\\s*নাম্বার|মোবাইল\\s*নাম্বার|ফোন\\s*নং|মোবাইল\\s*নং|মোবাইল|ফোন|নাম্বার|নং)${SEP}(.+)$`, "i");
    const addrRe = new RegExp(`^(?:delivery\\s*address|shipping\\s*address|full\\s*address|address|location|area|ডেলিভারি\\s*ঠিকানা|সম্পূর্ণ\\s*ঠিকানা|ঠিকানা|এড্রেস|অ্যাড্রেস|লোকেশন|এলাকা|বাসা)${SEP}(.+)$`, "i");
    const distRe = new RegExp(`^(?:district|city|জেলা)${SEP}(.+)$`, "i");
    const thanaRe = new RegExp(`^(?:thana|upazila|থানা|উপজেলা)${SEP}(.+)$`, "i");
    const villageRe = new RegExp(`^(?:village|road|house|গ্রাম|রোড|পোস্ট)${SEP}(.+)$`, "i");
    const noteRe = new RegExp(`^(?:note|notes|remark|remarks|instruction|নোট|মন্তব্য|বিশেষ\\s*নির্দেশনা)${SEP}(.+)$`, "i");
    const paidRe = new RegExp(`^(?:advance|prepaid|paid|অ্যাডভান্স|এডভান্স|অগ্রিম|পেইড)${SEP}(\\d+(?:\\.\\d+)?)`, "i");
    const deliveryRe = new RegExp(`^(?:delivery\\s*charge|delivery|shipping|ডেলিভারি\\s*চার্জ|ডেলিভারি)${SEP}(?:৳|tk\\.?|bdt)?\\s*(\\d+(?:\\.\\d+)?)`, "i");
    const totalRe = new RegExp(`^(?:grand\\s*total|total\\s*price|total\\s*amount|total|payable|মোট\\s*দাম|মোট\\s*টাকা|সর্বমোট|মোট|টোটাল)${SEP}(?:৳|tk\\.?|bdt)?\\s*(\\d+(?:\\.\\d+)?)`, "i");
    const sizeRe = new RegExp(`^(?:size|length|সাইজ|লম্বা|মাপ)${SEP}(.+)$`, "i");
    const skipPriceRe = new RegExp(`^(?:subtotal|price|amount|borka|abaya|hijab|dress|product|qty|quantity|দাম|বোরকা|আবায়া|হিজাব|পরিমাণ)${SEP}.+$`, "i");

    let parsedName = "";
    let explicitDistrict = "";
    let villageVal = "";
    let thanaVal = "";
    let districtVal = "";
    const addrParts: string[] = [];
    const noteParts: string[] = [];

    for (const line of rawLines) {
      let m: RegExpMatchArray | null;
      if ((m = line.match(nameRe))) {
        parsedName = m[1].trim();
      } else if ((m = line.match(phoneRe))) {
        const digits = m[1].replace(/\D/g, "");
        if (!foundPhone && digits.length >= 10) {
          foundPhone = digits.startsWith("880") ? "0" + digits.slice(3, 13) : digits.startsWith("0") ? digits.slice(0, 11) : "0" + digits.slice(0, 10);
          setPhone(foundPhone);
          filled.push("Phone");
        }
      } else if ((m = line.match(distRe))) {
        districtVal = m[1].trim();
        explicitDistrict = detectDistrictBnEn(districtVal) || districtVal;
      } else if ((m = line.match(thanaRe))) {
        thanaVal = m[1].trim();
      } else if ((m = line.match(villageRe))) {
        villageVal = m[1].trim();
      } else if ((m = line.match(addrRe))) {
        addrParts.push(m[1].trim());
      } else if ((m = line.match(noteRe))) {
        noteParts.push(m[1].trim());
      } else if ((m = line.match(paidRe))) {
        const val = Number(m[1]);
        if (Number.isFinite(val) && val > 0) {
          setPaid(val);
          filled.push("Advance");
        }
      } else if ((m = line.match(deliveryRe))) {
        const val = Number(m[1]);
        if (Number.isFinite(val) && val >= 0) {
          setDeliveryTouched(true);
          setDeliveryCharge(val);
          filled.push("Delivery");
        }
      } else if ((m = line.match(totalRe))) {
        const val = Number(m[1]);
        if (Number.isFinite(val) && val >= 0) {
          setTotalTouched(true);
          setManualTotal(String(val));
          filled.push("Total");
        }
      } else if ((m = line.match(sizeRe))) {
        const sz = m[1].trim();
        if (sz) {
          setSizeTouched(true);
          setOrderSize(sz);
          filled.push("Size");
        }
      } else if (skipPriceRe.test(line)) {
        // Ignore product price / total summary lines so they don't pollute Address
        continue;
      } else {
        // Fallback for unlabeled lines (skip pure phone lines)
        const onlyDigits = line.replace(/[\s+\-()]/g, "");
        if (/^(?:88)?01[3-9]\d{8}$/.test(onlyDigits)) continue;
        if (!parsedName && line.length <= 42 && !detectDistrictBnEn(line) && !/\d{3,}/.test(line)) {
          parsedName = line;
        } else {
          addrParts.push(line);
        }
      }
    }

    if (parsedName) {
      setCustomerName(parsedName);
      filled.push("Name");
    }
    const orderedAddr = [villageVal, ...addrParts, thanaVal, districtVal].filter(Boolean).join(", ").trim();
    if (orderedAddr) {
      setAddress(orderedAddr);
      filled.push("Address");
    }
    const finalDist = explicitDistrict || detectDistrictBnEn(orderedAddr || normalized);
    if (finalDist) {
      setDistrict(finalDist);
      filled.push("District");
      if (!deliveryTouched) {
        setDeliveryCharge(finalDist.toLowerCase().includes("dhaka") ? 70 : 130);
      }
    }
    if (noteParts.length > 0) {
      setNote(noteParts.join(" · "));
      filled.push("Note");
    }

    setPasteSummary(filled.length > 0 ? `Auto-filled: ${Array.from(new Set(filled)).join(", ")}` : "");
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

  const quickFiltered = useMemo(() => {
    const q = quickSkuQuery.trim().toLowerCase();
    return products
      .filter((p) => !q || p.sku.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || p.size.toLowerCase().includes(q))
      .slice(0, 40);
  }, [products, quickSkuQuery]);

  const cartQtyById = useMemo(() => {
    const m = new Map<number, number>();
    for (const c of cart) m.set(c.itemId, c.qty);
    return m;
  }, [cart]);

  function syncSizeFromCart(nextCart: CartItem[]) {
    if (!sizeTouched) {
      setOrderSize(nextCart.map((c) => c.size.trim()).filter(Boolean).join(" / "));
    }
  }

  function addToCart(p: POSProduct) {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.itemId === p.id);
      const next = idx >= 0
        ? prev.map((c, i) => (i === idx ? { ...c, qty: c.qty + 1 } : c))
        : [...prev, { itemId: p.id, sku: p.sku, name: p.name, size: p.size, imageUrl: p.imageUrl, qty: 1, skuPrice: p.salePrice, price: p.salePrice }];
      syncSizeFromCart(next);
      return next;
    });
  }

  function updateQty(itemId: number, qty: number) {
    setCart((prev) => {
      const next = qty <= 0
        ? prev.filter((c) => c.itemId !== itemId)
        : prev.map((c) => (c.itemId === itemId ? { ...c, qty } : c));
      syncSizeFromCart(next);
      return next;
    });
  }

  function updateSize(itemId: number, size: string) {
    setCart((prev) => {
      const next = prev.map((c) => (c.itemId === itemId ? { ...c, size } : c));
      setSizeTouched(false);
      setOrderSize(next.map((c) => c.size.trim()).filter(Boolean).join(" / "));
      return next;
    });
  }

  function updatePrice(itemId: number, price: number) {
    setTotalTouched(false);
    setManualTotal("");
    setCart((prev) => prev.map((c) => (c.itemId === itemId ? { ...c, price: Math.max(0, price) } : c)));
  }

  function handleAddressChange(val: string) {
    setAddress(val);
    const detected = detectDistrictBnEn(val);
    if (detected) {
      setDistrict(detected);
      if (!deliveryTouched) {
        setDeliveryCharge(detected.toLowerCase().includes("dhaka") ? 70 : 130);
      }
    }
  }

  const skuSubtotal = cart.reduce((s, c) => s + c.qty * c.skuPrice, 0);
  const cartTotal = Math.max(0, cart.reduce((s, c) => s + c.qty * c.price, 0));
  // Total Price (incl. delivery): inputted via Magic Message or manually, defaulting to cart total
  const total = totalTouched ? Math.max(0, Number(manualTotal) || 0) : cartTotal;
  const autoDiscount = cart.length > 0 ? Math.max(0, skuSubtotal + deliveryCharge - total) : 0;
  const due = Math.max(0, total - paid);
  const serializedLines = JSON.stringify(cart.map((c) => ({ itemId: c.itemId, qty: c.qty, price: c.skuPrice })));

  const renderProductGrid = (maxHeight: string) => (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(138px, 1fr))", gap: 8, maxHeight, overflowY: "auto", paddingRight: 2 }}>
      {filteredProducts.map((p) => {
        const inCartQty = cartQtyById.get(p.id) ?? 0;
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => addToCart(p)}
            style={{
              textAlign: "left",
              padding: 8,
              borderRadius: 9,
              border: inCartQty > 0 ? "2px solid var(--primary)" : "1px solid var(--line)",
              background: inCartQty > 0 ? "var(--primary-soft)" : "#fff",
              cursor: "pointer",
              display: "flex",
              flexDirection: "column",
              gap: 4,
              position: "relative",
            }}
          >
            {inCartQty > 0 && (
              <span className="badge ok" style={{ position: "absolute", top: 6, right: 6, fontSize: 10.5 }}>
                ×{inCartQty}
              </span>
            )}
            {p.imageUrl ? (
              <img
                src={p.imageUrl}
                alt={p.name}
                loading="lazy"
                style={{ width: "100%", height: 86, objectFit: "cover", borderRadius: 6, background: "#f8f5ef" }}
              />
            ) : (
              <div style={{ width: "100%", height: 86, borderRadius: 6, background: "#f3efe6", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--muted)", fontSize: 11.5, fontWeight: 700 }}>
                {p.sku}
              </div>
            )}
            <div style={{ fontSize: 10.5, color: "var(--muted)", fontWeight: 700 }}>{p.sku}{p.size ? ` · ${p.size}` : ""}</div>
            <div style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.25, color: "var(--text)" }}>{p.name}</div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "auto" }}>
              <b style={{ color: "var(--primary-dark)", fontSize: 13 }}>৳{fmt(p.salePrice)}</b>
              <small style={{ color: p.stock > 0 ? "#15803d" : "#991b1b", fontWeight: 600, fontSize: 10.5 }}>
                {p.stock}
              </small>
            </div>
          </button>
        );
      })}
      {filteredProducts.length === 0 && (
        <div style={{ gridColumn: "1 / -1", textAlign: "center", padding: 24, color: "var(--muted)" }}>
          No matching products found.
        </div>
      )}
    </div>
  );

  return (
    <>
      {toast && (
        <div
          role="status"
          style={{
            position: "fixed",
            top: 14,
            right: 14,
            left: "auto",
            maxWidth: "min(440px, calc(100vw - 28px))",
            zIndex: 120,
            padding: "11px 14px",
            borderRadius: 10,
            border: toast.type === "ok" ? "1px solid #86efac" : "1px solid #fca5a5",
            background: toast.type === "ok" ? "#0b2d29" : "#991b1b",
            color: "#fff",
            boxShadow: "0 12px 28px rgba(5, 25, 22, 0.28)",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.35 }}>
              {toast.type === "ok" ? "✓ " : "⚠ "}
              {toast.text}
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              style={{ background: "none", border: 0, color: "#f6e7c1", fontSize: 15, cursor: "pointer", padding: 0, lineHeight: 1 }}
              aria-label="Dismiss notification"
            >
              ✕
            </button>
          </div>
          {toast.warn && (
            <div style={{ fontSize: 11.5, color: "#fde68a" }}>⚠ {toast.warn}</div>
          )}
          {toast.orderId && (
            <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 2, fontSize: 11.5 }}>
              <Link href={`/sales/${toast.orderId}`} style={{ color: "#f6e7c1", textDecoration: "underline", fontWeight: 700 }}>
                View Invoice →
              </Link>
              <span style={{ opacity: 0.8 }}>Form reset — ready for next order ({sessionCount} created)</span>
            </div>
          )}
        </div>
      )}

      <div className="pos-layout">
      {/* LEFT (Desktop only): Visual POS Product Catalog */}
      <div className="card pos-catalog-desktop">
        <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
          <input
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
            placeholder="Scan SKU or search product / size (Enter to add)..."
            style={{ flex: 1 }}
          />
          {search && (
            <button type="button" className="btn secondary" onClick={() => setSearch("")}>Clear</button>
          )}
        </div>

        {categories.length > 2 && (
          <div className="tabs">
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

        {renderProductGrid("68vh")}
      </div>

      {/* RIGHT (Full-page on Mobile): Live Cart, Image SKU Search, Magic Message & Checkout */}
      <form onSubmit={handleSubmit} className="card pos-checkout-panel">
        <input type="hidden" name="lines" value={serializedLines} />
        <input type="hidden" name="grandTotal" value={total} />
        <input type="hidden" name="discount" value={autoDiscount} />
        <input type="hidden" name="productSku" value={cart.map((c) => c.sku).join(", ")} />
        <datalist id="pos-district-options">
          {BD_DISTRICTS.map((d) => <option key={d} value={d} />)}
        </datalist>
        <input type="hidden" name="productNameList" value={cart.map((c) => c.name).join(" / ")} />
        <input type="hidden" name="productQty" value={cart.map((c) => String(c.qty)).join(", ")} />
        <datalist id="pos-size-options">
          <option value="50" />
          <option value="52" />
          <option value="54" />
          <option value="56" />
          <option value="58" />
          <option value="60" />
          <option value="S" />
          <option value="M" />
          <option value="L" />
          <option value="XL" />
          <option value="XXL" />
          <option value="Free Size" />
        </datalist>

        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>Order Cart ({cart.reduce((s, c) => s + c.qty, 0)} items)</h3>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <button
              type="button"
              className="btn secondary pos-mobile-catalog-btn"
              onClick={() => setShowMobileCatalog((v) => !v)}
            >
              {showMobileCatalog ? "Hide Catalog" : "Visual Catalog"}
            </button>
            {cart.length > 0 && (
              <button type="button" className="link" onClick={() => { setCart([]); if (!sizeTouched) setOrderSize(""); }}>Clear</button>
            )}
          </div>
        </div>

        {/* Image-Rich Quick SKU / Product Search (Works great on both Mobile & Desktop!) */}
        <div style={{ position: "relative", marginBottom: 10 }}>
          <input
            type="search"
            value={quickSkuQuery}
            onFocus={() => setQuickOpen(true)}
            onBlur={() => setTimeout(() => setQuickOpen(false), 180)}
            onChange={(e) => { setQuickSkuQuery(e.target.value); setQuickOpen(true); }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (quickFiltered.length > 0) {
                  addToCart(quickFiltered[0]);
                  setQuickSkuQuery("");
                  setQuickOpen(false);
                }
              } else if (e.key === "Escape") {
                setQuickOpen(false);
              }
            }}
            placeholder="Search SKU, product name, or size (with image preview)..."
            style={{ width: "100%", minHeight: 38 }}
          />
          {quickOpen && (
            <div className="pos-sku-dropdown">
              {quickFiltered.length === 0 ? (
                <div style={{ padding: 14, textAlign: "center", color: "var(--muted)", fontSize: 12.5 }}>
                  No matching SKU or product
                </div>
              ) : (
                quickFiltered.map((p) => {
                  const inCart = cartQtyById.get(p.id) ?? 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className="pos-sku-option"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        addToCart(p);
                        setQuickSkuQuery("");
                        setQuickOpen(false);
                      }}
                    >
                      {p.imageUrl ? (
                        <img src={p.imageUrl} alt={p.name} className="pos-sku-thumb" />
                      ) : (
                        <div className="pos-sku-thumb pos-sku-thumb-empty">{p.sku}</div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 12.5, color: "var(--text)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {p.sku} — {p.name}
                        </div>
                        <div style={{ fontSize: 11, color: "var(--muted)", display: "flex", gap: 8, marginTop: 2 }}>
                          {p.size && <span>Size: {p.size}</span>}
                          <span style={{ color: p.stock > 0 ? "#15803d" : "#991b1b", fontWeight: 600 }}>Stock: {p.stock}</span>
                          {inCart > 0 && <span className="badge ok" style={{ padding: "0 6px", fontSize: 10 }}>In cart ×{inCart}</span>}
                        </div>
                      </div>
                      <div style={{ textAlign: "right", flexShrink: 0 }}>
                        <b style={{ color: "var(--primary-dark)", fontSize: 13 }}>৳{fmt(p.salePrice)}</b>
                        <div style={{ fontSize: 10.5, color: "var(--teal)", fontWeight: 700 }}>+ Add</div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Optional Mobile Expandable Visual Catalog */}
        {showMobileCatalog && (
          <div className="pos-mobile-catalog-drawer">
            <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter catalog..."
                style={{ flex: 1 }}
              />
              {search && <button type="button" className="btn secondary" onClick={() => setSearch("")}>Clear</button>}
            </div>
            {categories.length > 2 && (
              <div className="tabs">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`tab ${category === cat ? "active" : ""}`}
                    onClick={() => setCategory(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
            {renderProductGrid("42vh")}
          </div>
        )}

        {/* Cart Items */}
        <div style={{ maxHeight: 230, overflowY: "auto", border: "1px solid var(--line)", borderRadius: 8, marginBottom: 10 }}>
          {cart.length === 0 ? (
            <div style={{ padding: 16, textAlign: "center", color: "var(--muted)", fontSize: 12.5 }}>
              Search SKU above or tap a product to add it to the order.
            </div>
          ) : (
            <table style={{ fontSize: 12 }}>
              <thead>
                <tr>
                  <th>Item</th>
                  <th style={{ width: 64 }}>Size</th>
                  <th style={{ width: 92 }}>Qty</th>
                  <th style={{ width: 74 }}>Price</th>
                  <th style={{ width: 68 }}>Total</th>
                  <th style={{ width: 24 }} />
                </tr>
              </thead>
              <tbody>
                {cart.map((c) => (
                  <tr key={c.itemId}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                        {c.imageUrl && (
                          <img src={c.imageUrl} alt={c.name} style={{ width: 32, height: 32, objectFit: "cover", borderRadius: 5, flexShrink: 0 }} />
                        )}
                        <div>
                          <b>{c.name}</b><br />
                          <small style={{ color: "var(--muted)" }}>{c.sku}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <input
                        type="text"
                        list="pos-size-options"
                        value={c.size}
                        onChange={(e) => updateSize(c.itemId, e.target.value)}
                        placeholder="Size"
                        style={{ width: 58, padding: "2px 4px", fontSize: 12 }}
                      />
                    </td>
                    <td>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                        <button type="button" className="btn secondary" style={{ padding: "2px 7px", minHeight: 26 }} onClick={() => updateQty(c.itemId, c.qty - 1)}>-</button>
                        <input
                          type="number"
                          min={1}
                          value={c.qty}
                          onChange={(e) => updateQty(c.itemId, Math.max(1, Number(e.target.value) || 1))}
                          style={{ width: 36, textAlign: "center", padding: "2px", fontSize: 12 }}
                        />
                        <button type="button" className="btn secondary" style={{ padding: "2px 7px", minHeight: 26 }} onClick={() => updateQty(c.itemId, c.qty + 1)}>+</button>
                      </div>
                    </td>
                    <td>
                      <input
                        type="number"
                        step="any"
                        value={c.price}
                        onChange={(e) => updatePrice(c.itemId, Number(e.target.value) || 0)}
                        style={{ width: 64, padding: "2px 4px", fontSize: 12 }}
                      />
                    </td>
                    <td><b>৳{fmt(c.qty * c.price)}</b></td>
                    <td>
                      <button type="button" className="link" onClick={() => updateQty(c.itemId, 0)}>×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Size right after SKU / Cart */}
        <div style={{ marginBottom: 10 }}>
          <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: "var(--teal-dark)", marginBottom: 4 }}>
            Size
            <input
              name="size"
              list="pos-size-options"
              value={orderSize}
              onChange={(e) => { setSizeTouched(true); setOrderSize(e.target.value); }}
              placeholder="e.g. 52, 54, 56, L, XL"
              style={{ width: "100%", marginTop: 4 }}
            />
          </label>
        </div>

        {/* Magic Message Smart Paste (Bangla + English) */}
        <div style={{ marginBottom: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
            <small style={{ fontWeight: 700, color: "var(--teal-dark)" }}>
              Magic Message (Bangla / English)
            </small>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              {pasteSummary && <span className="badge ok">{pasteSummary}</span>}
              {smartPaste && (
                <button type="button" className="link" style={{ fontSize: 11.5 }} onClick={() => { setSmartPaste(""); setPasteSummary(""); }}>
                  Clear
                </button>
              )}
            </div>
          </div>
          <textarea
            rows={2}
            value={smartPaste}
            onChange={(e) => applySmartPaste(e.target.value)}
            placeholder="Paste WhatsApp / Messenger message (e.g. নাম: গুলজার, ফোন: ০১৭..., ঠিকানা: উত্তরা, ঢাকা)..."
            style={{ width: "100%", fontSize: 12.5, padding: "7px 10px", borderRadius: 8, border: "1.5px dashed var(--primary-bright)", background: "var(--primary-soft)" }}
          />
        </div>

        {/* Customer & Delivery Fields */}
        <div className="form" style={{ gap: 8, marginBottom: 10 }}>
          <label>Customer Name *<input name="customerName" value={customerName} onChange={(e) => setCustomerName(e.target.value)} required placeholder="Full name" /></label>
          <label>Phone<input name="phone" value={phone} onChange={(e) => setPhone(bnToEnDigits(e.target.value))} placeholder="01XXXXXXXXX" /></label>
          <label style={{ gridColumn: "1 / -1" }}>
            <span>Address {district && <span className="badge ok" style={{ marginLeft: 6 }}>Auto: {district}</span>}</span>
            <input name="address" value={address} onChange={(e) => handleAddressChange(e.target.value)} placeholder="House, road, area, thana, district..." />
          </label>
          <label>District <small style={{ fontWeight: 400, color: "var(--muted)" }}>(auto-detected)</small>
            <input
              name="district"
              list="pos-district-options"
              value={district}
              onChange={(e) => {
                const v = e.target.value;
                setDistrict(v);
                if (!deliveryTouched && v.trim()) {
                  setDeliveryCharge(v.toLowerCase().includes("dhaka") ? 70 : 130);
                }
              }}
              placeholder="Auto from address (or select)"
            />
          </label>
          <label>Page / Source
            <select name="pageName" value={pageName} onChange={(e) => setPageName(e.target.value)}>
              {brandNames.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
          {isModerator ? (
            <input type="hidden" name="status" value="New" />
          ) : (
            <label>Status
              <select name="status" value={status} onChange={(e) => setStatus(e.target.value)}>
                {ORDER_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          )}
          <label>Date<input type="date" name="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} /></label>
          {isModerator ? (
            <input type="hidden" name="paymentMode" value="COD" />
          ) : (
            <label>Payment
              <select name="paymentMode" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value === "Paid" ? "Paid" : "COD")}>
                <option value="COD">COD</option>
                <option value="Paid">Paid</option>
              </select>
            </label>
          )}
          <label>Total Price (৳) <small style={{ fontWeight: 400, color: "var(--muted)" }}>(incl. delivery)</small>
            <input
              type="number"
              step="any"
              value={totalTouched ? manualTotal : (cartTotal > 0 ? String(cartTotal) : "")}
              onChange={(e) => {
                const raw = e.target.value;
                if (raw.trim() === "") {
                  setTotalTouched(false);
                  setManualTotal("");
                } else {
                  setTotalTouched(true);
                  setManualTotal(raw);
                }
              }}
              placeholder="Auto from message or enter total"
            />
          </label>
          <label>Delivery (৳) <small style={{ fontWeight: 400, color: "var(--muted)" }}>(included in total)</small>
            <input
              type="number"
              step="any"
              name="deliveryCharge"
              value={deliveryCharge}
              onChange={(e) => { setDeliveryTouched(true); setDeliveryCharge(Number(e.target.value) || 0); }}
            />
          </label>
          <label>Paid Now (৳)
            <div style={{ display: "flex", gap: 4 }}>
              <input type="number" step="any" name="paid" value={paid} onChange={(e) => setPaid(Number(e.target.value) || 0)} style={{ flex: 1 }} />
              {!isModerator && (
                <button
                  type="button"
                  className="btn secondary"
                  style={{ padding: "4px 8px", fontSize: 11 }}
                  onClick={() => { setPaid(total); setPaymentMode("Paid"); }}
                >
                  Full
                </button>
              )}
            </div>
          </label>
          <label>Note<input name="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note" /></label>
        </div>

        {/* POS Totals Summary */}
        <div style={{ background: "var(--surface-subtle)", border: "1px solid var(--line)", borderRadius: 9, padding: 11, marginBottom: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
            <span>SKU Price</span><span>৳ {fmt(skuSubtotal)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
            <span>Delivery Charge (included)</span>
            <span>৳ {fmt(deliveryCharge)}</span>
          </div>
          {!isModerator && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, color: "#15803d" }}>
              <span>Auto Discount (SKU + Delivery − Total)</span>
              <span>-৳ {fmt(autoDiscount)}</span>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 16.5, fontWeight: 800, marginTop: 6, paddingTop: 6, borderTop: "1px solid var(--line)", color: "var(--teal-dark)" }}>
            <span>Grand Total (incl. Delivery)</span><span>৳ {fmt(total)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 700, color: due > 0 ? "#991b1b" : "#15803d", marginTop: 3 }}>
            <span>{due > 0 ? "COD / Due" : "Paid in Full"}</span><span>৳ {fmt(due)}</span>
          </div>
        </div>

        <button className="btn" style={{ width: "100%", minHeight: 42, fontSize: 14 }} disabled={isPending || cart.length === 0 || !customerName.trim()}>
          {isPending ? "Saving Order..." : "Create Order & Next"}
        </button>
      </form>
    </div>
    </>
  );
}
