"use client";
import { useState } from "react";

const NEW = "__new__";

/** Dropdown of the values already used, with "add new" opening a text box. Submits under `name` either way. */
export default function ChoiceInput({ name, options, initial = "", placeholder, addLabel, required, onPick }: {
  name: string; options: string[]; initial?: string; placeholder: string; addLabel: string; required?: boolean; onPick?: (value: string) => void;
}) {
  const [value, setValue] = useState(options.includes(initial) ? initial : "");
  const adding = value === NEW;
  return (
    <>
      <select name={adding ? undefined : name} value={value} onChange={(e) => { setValue(e.target.value); onPick?.(e.target.value); }} required={required}>
        <option value="">{placeholder}</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
        <option value={NEW}>{addLabel}</option>
      </select>
      {adding && <input name={name} placeholder="Type the new name" required autoFocus maxLength={name === "worker" ? 100 : 40} />}
    </>
  );
}
