"use client";
import { useEffect, useState } from "react";

type Item = { id: number; name: string; home?: boolean };
type Loc = { cityId: number; zoneId: number; areaId: number | null; cityName: string; zoneName: string; areaName: string };
type Price = { raw?: unknown; price: number; discount: number; additional: number; finalPrice: number; codPercentage: number; codEnabled: boolean };

async function loadList(page: string, kind: "cities" | "zones" | "areas", id?: number): Promise<Item[]> {
  const q = new URLSearchParams({ page, kind, ...(id ? { id: String(id) } : {}) });
  const res = await fetch(`/api/pathao/locations?${q}`, { cache: "no-store" });
  const j = (await res.json()) as { ok?: boolean; items?: Item[]; error?: string };
  if (!j.ok) throw new Error(j.error || "Could not load from Pathao");
  return j.items ?? [];
}

export default function PathaoDeliveryCard({
  orderId, pageName, initial, cod, saveAction,
}: {
  orderId: number;
  pageName: string;
  initial: Loc | null;
  /** Amount the courier will collect, used for the COD fee estimate. */
  cod: number;
  saveAction: (orderId: number, loc: Loc | null) => Promise<{ ok: boolean; message: string }>;
}) {
  const [cities, setCities] = useState<Item[]>([]);
  const [zones, setZones] = useState<Item[]>([]);
  const [areas, setAreas] = useState<Item[]>([]);
  const [cityId, setCityId] = useState<number>(initial?.cityId ?? 0);
  const [zoneId, setZoneId] = useState<number>(initial?.zoneId ?? 0);
  const [areaId, setAreaId] = useState<number>(initial?.areaId ?? 0);
  const [weight, setWeight] = useState("0.5");
  const [price, setPrice] = useState<Price | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const fail = (e: unknown) => setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed" });

  useEffect(() => { loadList(pageName, "cities").then(setCities).catch(fail); }, [pageName]);
  useEffect(() => {
    setZones([]); setAreas([]);
    if (cityId) loadList(pageName, "zones", cityId).then(setZones).catch(fail);
  }, [cityId, pageName]);
  useEffect(() => {
    setAreas([]);
    if (zoneId) loadList(pageName, "areas", zoneId).then(setAreas).catch(fail);
  }, [zoneId, pageName]);

  const nameOf = (list: Item[], id: number) => list.find((x) => x.id === id)?.name ?? "";

  async function calc() {
    setBusy(true); setMsg(null); setPrice(null);
    try {
      const res = await fetch("/api/pathao/price", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ page: pageName, cityId, zoneId, weight: Number(weight) || 0.5 }),
      });
      const j = (await res.json()) as Price & { ok?: boolean; error?: string };
      if (!j.ok) throw new Error(j.error || "Could not calculate");
      setPrice(j);
    } catch (e) { fail(e); } finally { setBusy(false); }
  }

  async function save(clear: boolean) {
    setBusy(true); setMsg(null);
    try {
      const r = clear
        ? await saveAction(orderId, null)
        : await saveAction(orderId, { cityId, zoneId, areaId: areaId || null, cityName: nameOf(cities, cityId), zoneName: nameOf(zones, zoneId), areaName: nameOf(areas, areaId) });
      setMsg({ ok: r.ok, text: r.message });
      if (clear && r.ok) { setCityId(0); setZoneId(0); setAreaId(0); setPrice(null); }
    } catch (e) { fail(e); } finally { setBusy(false); }
  }

  const sel = { padding: "5px 8px", fontSize: 13, minWidth: 150 } as const;
  const codFee = price ? Math.round(cod * price.codPercentage * 100) / 100 : 0;

  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label style={{ fontSize: 12 }}>City
          <select style={sel} value={cityId} onChange={(e) => { setCityId(Number(e.target.value)); setZoneId(0); setAreaId(0); setPrice(null); }}>
            <option value={0}>Select city</option>
            {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 12 }}>Zone
          <select style={sel} value={zoneId} disabled={!cityId} onChange={(e) => { setZoneId(Number(e.target.value)); setAreaId(0); setPrice(null); }}>
            <option value={0}>{cityId ? "Select zone" : "—"}</option>
            {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 12 }}>Area
          <select style={sel} value={areaId} disabled={!zoneId} onChange={(e) => setAreaId(Number(e.target.value))}>
            <option value={0}>{zoneId ? "Select area (optional)" : "—"}</option>
            {areas.map((a) => <option key={a.id} value={a.id}>{a.name}{a.home === false ? " (no home delivery)" : ""}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 12 }}>Weight (kg)
          <input style={{ ...sel, minWidth: 0, width: 70 }} type="number" step="0.5" min={0.5} max={10} value={weight} onChange={(e) => setWeight(e.target.value)} />
        </label>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
        <button type="button" className="btn secondary" disabled={busy || !cityId || !zoneId} onClick={calc}>Calculate price</button>
        <button type="button" className="btn" disabled={busy || !cityId || !zoneId} onClick={() => save(false)}>Save location for dispatch</button>
        {initial && <button type="button" className="btn danger" disabled={busy} onClick={() => save(true)}>Clear</button>}
      </div>

      {price && (
        <div style={{ marginTop: 10, padding: "8px 12px", background: "var(--surface-subtle)", border: "1px solid var(--line)", borderRadius: 8, fontSize: 13 }}>
          Delivery <b>৳ {price.finalPrice}</b>
          {price.discount > 0 && <> (after ৳ {price.discount} discount)</>}
          {price.additional > 0 && <> · extra charge ৳ {price.additional}</>}
          {price.codEnabled
            ? <> · COD fee {(price.codPercentage * 100).toFixed(2).replace(/\.?0+$/, "")}% ≈ ৳ {codFee} on ৳ {cod}</>
            : <> · COD not available here</>}
          <br /><small style={{ color: "var(--muted)" }}>Estimate from Pathao&apos;s price plan for this page&apos;s store.</small>
          <details style={{ marginTop: 6 }}>
            <summary style={{ cursor: "pointer", fontSize: 12 }}>Raw Pathao response</summary>
            <pre style={{ fontSize: 11, whiteSpace: "pre-wrap", margin: "6px 0 0" }}>{JSON.stringify(price.raw, null, 2)}</pre>
          </details>
        </div>
      )}
      {msg && <div style={{ marginTop: 8, fontSize: 13, color: msg.ok ? "#166534" : "#b91c1c" }}>{msg.text}</div>}
    </div>
  );
}
