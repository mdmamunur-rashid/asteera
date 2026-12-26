import Link from "next/link";
import type { WorkFilter } from "@/lib/work-rows";

/** Filter production rows by work, supplier, worker and date. */
export default function WorkFilters({ path, filter, types, suppliers, workers, use = { supplier: true, worker: true } }: {
  path: string; filter: WorkFilter; types: string[]; suppliers: { id: number; name: string }[]; workers: string[];
  use?: { supplier: boolean; worker: boolean };
}) {
  const { work, supplierId, worker, from, to } = filter;
  const label = { display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 } as const;
  return (
    // keyed so the boxes follow the filter when a tab or Reset changes it
    <form className="toolbar noprint" action={path} key={JSON.stringify(filter)}>
      <label style={label}>Work
        <select name="work" defaultValue={work}>
          <option value="">All works</option>
          {types.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      {use.supplier && (
        <label style={label}>Supplier
          <select name="supplierId" defaultValue={supplierId}>
            <option value="">All suppliers</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      )}
      {use.worker && (
        <label style={label}>Worker
          <select name="worker" defaultValue={worker}>
            <option value="">All workers</option>
            {workers.map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
        </label>
      )}
      <label style={label}>From <input type="date" name="from" defaultValue={from} /></label>
      <label style={label}>To <input type="date" name="to" defaultValue={to} /></label>
      <button className="btn secondary">Filter</button>
      {(work || supplierId || worker || from || to) && <Link href={path} className="btn danger">Reset</Link>}
    </form>
  );
}
