"use client";
import { useState } from "react";

const NEW = "__new__";

/** Kind of work: pick one from the list, or add a new one (it then joins the list and the filter buttons). */
export default function WorkTypeSelect({ types, initial }: { types: string[]; initial: string }) {
  const [value, setValue] = useState(types.includes(initial) ? initial : "");
  const adding = value === NEW;
  return (
    <label>Work
      <select name={adding ? undefined : "type"} value={value} onChange={(e) => setValue(e.target.value)} required>
        <option value="" disabled>Select work…</option>
        {types.map((t) => <option key={t} value={t}>{t}</option>)}
        <option value={NEW}>+ Add new work…</option>
      </select>
      {adding && <input name="type" placeholder="New work name" required autoFocus maxLength={40} />}
    </label>
  );
}
