/**
 * Moderators only enter new orders and follow them in "Orders from Moderator": every screen that lists or edits the
 * whole order book is closed to them. No imports: also used by the middleware.
 */
const CLOSED = [
  "/sheet-edit", "/wholesale", "/courier", "/tasks", "/issues", "/history",
  "/api/sheet-edit", "/api/sheet-layout", "/api/sheet-meta", "/api/sheet-rules", "/api/history",
];
/** Exact pages only: /sales/new and a moderator's own order (/sales/123) stay open. */
const CLOSED_EXACT = ["/sales", "/sales/bulk-print"];

export function closedToModerator(href: string): boolean {
  const path = href.split("?")[0].replace(/\/+$/, "") || "/";
  return CLOSED_EXACT.includes(path) || CLOSED.some((p) => path === p || path.startsWith(`${p}/`));
}
