/** Issue types for the common Issues panel. Defaults + custom ones the team adds (stored in settings). */
export const CUSTOM_TYPES_KEY = "issue_types_custom";

export const DEFAULT_ISSUE_TYPES = [
  "Not answering",
  "Will take later",
  "Wrong address/phone",
  "Doesn't want it",
  "Return request",
  "Delayed in transit",
  "Wrong / damaged product",
  "Size or exchange problem",
  "Payment mismatch",
  "Other",
];

export function parseCustomTypes(raw: string | undefined): string[] {
  try {
    const a = JSON.parse(raw || "[]");
    return Array.isArray(a) ? a.map((x) => String(x).trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}
