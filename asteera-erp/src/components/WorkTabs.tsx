import Link from "next/link";

/** Filter buttons by kind of work; a new work type gets its own button. */
export default function WorkTabs({ types, active, path, keep = {} }: { types: string[]; active: string; path: string; keep?: Record<string, string> }) {
  const href = (work: string) => {
    const q = new URLSearchParams(Object.entries({ ...keep, work }).filter(([, v]) => v)).toString();
    return q ? `${path}?${q}` : path;
  };
  return (
    <div className="tabs noprint">
      {["", ...types].map((t) => (
        <Link key={t || "all"} href={href(t)} className={`tab${active === t ? " active" : ""}`}>{t || "All works"}</Link>
      ))}
    </div>
  );
}
