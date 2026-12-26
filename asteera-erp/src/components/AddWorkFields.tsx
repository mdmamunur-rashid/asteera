"use client";
import { useState, type ReactNode } from "react";
import ChoiceInput from "./ChoiceInput";
import { fieldsFor, type FieldSettings } from "@/lib/work-rows";

/** The parts of the add-work form that depend on the kind of work: the work itself, its supplier and its worker. */
export default function AddWorkFields({ work, types, settings, supplier, worker, children }: {
  work: string; types: string[]; settings: FieldSettings; supplier: ReactNode; worker: ReactNode; children: ReactNode;
}) {
  const [picked, setPicked] = useState("");
  const use = fieldsFor(settings, work || picked);
  return (
    <>
      {work ? <input type="hidden" name="type" value={work} /> : (
        <label>Work<ChoiceInput name="type" options={types} placeholder="Select work…" addLabel="+ Add new work…" required onPick={setPicked} /></label>
      )}
      {children}
      {use.supplier && supplier}
      {use.worker && worker}
    </>
  );
}
