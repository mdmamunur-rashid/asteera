"use client";
import { useState } from "react";

export default function BreakevenClient({
  avgSalePrice,
  avgWholesaleCost,
}: {
  avgSalePrice: number;
  avgWholesaleCost: number;
}) {
  const [salePrice, setSalePrice] = useState(avgSalePrice || 1500);
  const [wholesaleCost, setWholesaleCost] = useState(avgWholesaleCost || 750);
  const [packagingCost, setPackagingCost] = useState(20);
  const [deliveryCharge, setDeliveryCharge] = useState(70);
  const [returnCharge, setReturnCharge] = useState(70);
  const [codFeePct, setCodFeePct] = useState(1);
  const [returnRatePct, setReturnRatePct] = useState(15);
  const [confirmRatePct, setConfirmRatePct] = useState(85);
  const [monthlyFixedCost, setMonthlyFixedCost] = useState(60000);
  const [dailyOrders, setDailyOrders] = useState(30);

  const fmt = (n: number) => new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(n);

  const deliveryRate = Math.max(0, 1 - returnRatePct / 100);
  const returnRate = Math.min(1, Math.max(0, returnRatePct / 100));
  const confirmRate = Math.min(1, Math.max(0.01, confirmRatePct / 100));

  const codFee = (salePrice * codFeePct) / 100;
  const deliveredMargin = salePrice - wholesaleCost - packagingCost - deliveryCharge - codFee;
  const returnedLoss = packagingCost + returnCharge;
  const expectedProfitPerConfirmed = deliveryRate * deliveredMargin - returnRate * returnedLoss;
  const fixedPerOrder = monthlyFixedCost / Math.max(1, dailyOrders * 30);
  const netBeforeAdsPerConfirmed = expectedProfitPerConfirmed - fixedPerOrder;
  const maxAdCostPerIncomingOrder = Math.max(0, netBeforeAdsPerConfirmed * confirmRate);

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.2fr) minmax(280px, 1fr)", gap: 16 }}>
      <div className="card form">
        <label>Avg Selling Price (৳)<input type="number" step="any" value={salePrice} onChange={(e) => setSalePrice(Number(e.target.value) || 0)} /></label>
        <label>Wholesale / Product Cost (৳)<input type="number" step="any" value={wholesaleCost} onChange={(e) => setWholesaleCost(Number(e.target.value) || 0)} /></label>
        <label>Packaging Cost (৳)<input type="number" step="any" value={packagingCost} onChange={(e) => setPackagingCost(Number(e.target.value) || 0)} /></label>
        <label>Avg Delivery Charge (৳)<input type="number" step="any" value={deliveryCharge} onChange={(e) => setDeliveryCharge(Number(e.target.value) || 0)} /></label>
        <label>Return Courier Charge (৳)<input type="number" step="any" value={returnCharge} onChange={(e) => setReturnCharge(Number(e.target.value) || 0)} /></label>
        <label>COD Fee (%)<input type="number" step="any" value={codFeePct} onChange={(e) => setCodFeePct(Number(e.target.value) || 0)} /></label>
        <label>Expected Return Rate (%)<input type="number" step="any" value={returnRatePct} onChange={(e) => setReturnRatePct(Number(e.target.value) || 0)} /></label>
        <label>Order Confirmation Rate (%)<input type="number" step="any" value={confirmRatePct} onChange={(e) => setConfirmRatePct(Number(e.target.value) || 0)} /></label>
        <label>Monthly Staff &amp; Fixed Cost (৳)<input type="number" step="any" value={monthlyFixedCost} onChange={(e) => setMonthlyFixedCost(Number(e.target.value) || 0)} /></label>
        <label>Expected Daily Confirmed Orders<input type="number" step="1" min={1} value={dailyOrders} onChange={(e) => setDailyOrders(Math.max(1, Number(e.target.value) || 1))} /></label>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Unit Economics Summary</h3>
        <div style={{ display: "grid", gap: 10 }}>
          <div className="kpi">
            <small>Delivered Order Margin</small>
            <b>৳ {fmt(deliveredMargin)}</b>
          </div>
          <div className="kpi">
            <small>Expected Profit / Confirmed Order (after {returnRatePct}% return)</small>
            <b>৳ {fmt(expectedProfitPerConfirmed)}</b>
          </div>
          <div className="kpi">
            <small>Fixed Overhead / Order</small>
            <b>৳ {fmt(fixedPerOrder)}</b>
          </div>
          <div className="kpi" style={{ borderLeft: "4px solid var(--primary)", background: "#eff6ff" }}>
            <small>Max Ad Cost per Incoming Order (Break-Even CPO)</small>
            <b style={{ fontSize: 24, color: "var(--primary)" }}>৳ {fmt(maxAdCostPerIncomingOrder)}</b>
          </div>
        </div>
      </div>
    </div>
  );
}
