import Link from "next/link";
import WastageForm, { type WasteKind } from "./WastageForm";
import PrintButton from "./PrintButton";
import { deleteWastage } from "@/app/(app)/fabric-stock/actions";
import type { PieceWaste, Wastage } from "@/lib/flow-data";
import { fmt } from "@/lib/util";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (v: string) => {
  const [y, m, d] = v.split("-");
  return `${d} ${MONTHS[Number(m) - 1]}, ${y}`;
};
const right = { textAlign: "right" as const, whiteSpace: "nowrap" as const };

/** Wasted cloth and pieces: entry form, filtered list and the printable summary. */
export default function WastageSection({ rows, pieces, kinds, ready, items, fabrics, from, to, fabricId, editId, editPieceId }: {
  rows: Wastage[]; pieces: PieceWaste[]; kinds: WasteKind[]; ready: Record<string, { sku: string; qty: number }[]>; items: { id: number; label: string }[];
  fabrics: { id: number; name: string; unit: string }[]; from: string; to: string; fabricId: number; editId: number; editPieceId: number;
}) {
  const names = new Map(fabrics.map((f) => [f.id, f]));
  const name = (id: number) => names.get(id)?.name ?? `#${id}`;
  const unit = (id: number) => names.get(id)?.unit ?? "";
  const shown = rows
    .filter((r) => (!from || r.date >= from) && (!to || r.date <= to) && (!fabricId || r.fabricId === fabricId))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const totals = new Map<number, { entries: number; goj: number }>();
  for (const r of shown) {
    const t = totals.get(r.fabricId) ?? { entries: 0, goj: 0 };
    totals.set(r.fabricId, { entries: t.entries + 1, goj: t.goj + r.goj });
  }
  const shownPieces = pieces.filter((r) => (!from || r.date >= from) && (!to || r.date <= to) && (!fabricId || r.fabricId === fabricId));
  const kindName = (type: string) => kinds.find((k) => k.type === type)?.label ?? `${type} pieces`;
  const itemName = new Map(items.map((i) => [i.id, i.label]));
  const pieceTotals = new Map<string, { type: string; sku: string; entries: number; qty: number }>();
  for (const r of shownPieces) {
    const k = `${r.type}|${r.sku.toLowerCase()}`, t = pieceTotals.get(k) ?? { type: r.type, sku: r.sku, entries: 0, qty: 0 };
    pieceTotals.set(k, { ...t, entries: t.entries + 1, qty: t.qty + r.qty });
  }
  const list = [
    ...shown.map((r) => ({ key: `f${r.id}`, id: r.id, kind: "Fabric", edit: "wedit", date: r.date, what: "Fabric", item: name(r.fabricId), amount: `${fmt(r.goj)} ${unit(r.fabricId)}`, reason: r.reason, by: r.createdBy })),
    ...shownPieces.map((r) => ({ key: `p${r.id}`, id: r.id, kind: r.type, edit: "pedit", date: r.date, what: kindName(r.type), item: itemName.get(r.itemId) ?? r.sku, amount: `${fmt(r.qty)} pcs`, reason: r.reason, by: r.createdBy })),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const fab = rows.find((r) => r.id === editId), piece = pieces.find((r) => r.id === editPieceId);
  const editing = piece ? { kind: piece.type, id: piece.id, date: piece.date, itemId: piece.itemId, sku: piece.sku, qty: piece.qty, reason: piece.reason }
    : fab ? { kind: "Fabric", id: fab.id, date: fab.date, fabricId: fab.fabricId, qty: fab.goj, reason: fab.reason } : undefined;
  const filters = new URLSearchParams();
  if (from) filters.set("from", from);
  if (to) filters.set("to", to);
  if (fabricId) filters.set("fabric", String(fabricId));
  const back = filters.toString();
  // The date in Bangladesh, where the entries are made.
  const todayBd = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
  const period = from && to ? `${day(from)} to ${day(to)}` : from ? `From ${day(from)}` : to ? `Up to ${day(to)}` : "All dates";

  return (
    <div id="wastage" style={{ marginTop: 18 }}>
      <h3 style={{ marginBottom: 8, color: "var(--teal)" }}>Wastage</h3>

      <WastageForm key={editing ? `${editing.kind}${editing.id}` : `new${rows.length}-${pieces.length}`} back={back} today={todayBd}
        fabrics={fabrics} kinds={kinds} ready={ready} items={items} editing={editing} />

      <form className="toolbar noprint" action="/fabric-stock">
        <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>From <input type="date" name="from" defaultValue={from} key={`f${from}`} /></label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>To <input type="date" name="to" defaultValue={to} key={`t${to}`} /></label>
        <select name="fabric" defaultValue={fabricId || ""} key={`x${fabricId}`}>
          <option value="">All fabrics</option>
          {fabrics.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <button className="btn secondary">Show</button>
        {back && <Link href="/fabric-stock" className="btn danger">Reset</Link>}
        <PrintButton label="🖨 Print report" />
      </form>

      <div className="card">
        <b>Wastage summary</b> <span style={{ color: "var(--muted)", fontSize: 13 }}>· {period} · {fabricId ? name(fabricId) : "All fabrics"}</span>
        <table style={{ marginTop: 8 }}>
          <thead><tr><th>Fabric</th><th style={right}>Entries</th><th style={right}>Total wasted</th></tr></thead>
          <tbody>
            {[...totals].map(([id, t]) => (
              <tr key={id}><td><b>{name(id)}</b></td><td style={right}>{t.entries}</td><td style={right}>{fmt(t.goj)} {unit(id)}</td></tr>
            ))}
            {totals.size > 1 && (
              <tr style={{ fontWeight: 700, background: "#f1f5f9" }}><td>Grand total</td><td style={right}>{shown.length}</td><td style={right}>{fmt(shown.reduce((s, r) => s + r.goj, 0))}</td></tr>
            )}
            {totals.size === 0 && <tr><td colSpan={3} style={{ textAlign: "center", color: "var(--muted)", padding: 16 }}>No wastage for this selection.</td></tr>}
          </tbody>
        </table>

        {pieceTotals.size > 0 && (
          <table style={{ marginTop: 14 }}>
            <thead><tr><th>Wasted pieces</th><th>SKU</th><th style={right}>Entries</th><th style={right}>Total wasted</th></tr></thead>
            <tbody>
              {[...pieceTotals].map(([k, t]) => (
                <tr key={k}><td>{kindName(t.type)}</td><td><b>{t.sku}</b></td><td style={right}>{t.entries}</td><td style={right}>{fmt(t.qty)} pcs</td></tr>
              ))}
            </tbody>
          </table>
        )}

        {list.length > 0 && (
          <table style={{ marginTop: 14 }}>
            <thead><tr><th>Date</th><th>Type</th><th>Fabric / SKU</th><th style={right}>Wasted</th><th>Reason</th><th>Entered by</th><th className="noprint">Actions</th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.key}>
                  <td style={{ whiteSpace: "nowrap" }}>{day(r.date)}</td>
                  <td>{r.what}</td>
                  <td>{r.item}</td>
                  <td style={right}>{r.amount}</td>
                  <td>{r.reason || "—"}</td>
                  <td>{r.by || "—"}</td>
                  <td className="noprint" style={{ whiteSpace: "nowrap" }}>
                    <Link href={`/fabric-stock?${new URLSearchParams({ ...Object.fromEntries(filters), [r.edit]: String(r.id) })}#wastage`} className="btn secondary" style={{ padding: "4px 10px", fontSize: 12, marginRight: 6 }}>Edit</Link>
                    <form action={deleteWastage} style={{ display: "inline", margin: 0 }}>
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="kind" value={r.kind} />
                      <input type="hidden" name="back" value={back} />
                      <button className="link">Delete</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
