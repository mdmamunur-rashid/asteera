/** Colour of each order status: [accent, soft background]. */
export const TONES: Record<string, [string, string]> = {
  "New": ["#2563eb", "#eff6ff"],
  "Confirmed": ["#4f46e5", "#eef2ff"],
  "Ready to Bill": ["#7c3aed", "#f5f3ff"],
  "Billed": ["#c026d3", "#fdf4ff"],
  "In Courier": ["#d97706", "#fffbeb"],
  "Delivered": ["#059669", "#ecfdf5"],
  "Partial Delivery": ["#65a30d", "#f7fee7"],
  "Returned": ["#dc2626", "#fef2f2"],
  "Exchange": ["#db2777", "#fdf2f8"],
  "Exchange Resolved": ["#0d9488", "#f0fdfa"],
  "Hold": ["#a16207", "#fefce8"],
  "Pickup Failed": ["#ea580c", "#fff7ed"],
  "Cancelled": ["#64748b", "#f1f5f9"],
};
// Courier stage statuses mirrored from Pathao share one tone.
export const toneOf = (s: string): [string, string] => TONES[s || "New"] ?? ["#0891b2", "#ecfeff"];
