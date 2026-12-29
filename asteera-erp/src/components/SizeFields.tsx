"use client";
import { useState } from "react";

/** "Has size / No size" for a product; the Size box is off when the product has none. */
export default function SizeFields({ noSize = false, size = "" }: { noSize?: boolean; size?: string }) {
  const [none, setNone] = useState(noSize);
  return (
    <>
      <label>Size option
        <select name="hasSize" value={none ? "no" : "yes"} onChange={(e) => setNone(e.target.value === "no")}>
          <option value="yes">Has size</option>
          <option value="no">No size</option>
        </select>
      </label>
      <label>Size<input name="size" defaultValue={size} disabled={none} placeholder={none ? "No size" : ""} /></label>
    </>
  );
}
