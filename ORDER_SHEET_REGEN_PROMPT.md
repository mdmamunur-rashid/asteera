# Prompt: Rebuild an Excel-style "Order Sheet" grid (Next.js + React + TypeScript)

Paste everything below into any AI coding agent.

---

## Role
You are a senior React/TypeScript engineer. Build a **spreadsheet-like order editor** that feels like Excel/Google Sheets but is backed by a database. Performance and keyboard behaviour matter most.

## Stack
- Next.js 15 (App Router), React 19, TypeScript. Server: any SQL DB through an ORM (Drizzle/Prisma).
- One client component `OrderSheetClient.tsx`, one page that loads rows, one JSON API route for saving.
- No heavy grid library. Use a plain `<table>` inside a scroll container.

## Data model (one row per order)
`id, queryNo, websiteOrderNo, initiateBy, pageName, date, productNameList, productSku, productQty, size, total, deliveryCharge, paid, discount, cod (derived = max(0,total-paid)), note, paymentMode (COD|Paid), customerName, phone, address, district, status, courier, invoiceNo, trackingNo, billDate, courierPaid, dupAccepted`

Column definition: `{ key, label, width, type: text|number|date|select, options?, stickyLeft? }`. `cod` is read-only/derived. Freeze the first 2-3 identifying columns with `position: sticky; left`.

## Layout
- Toolbar on top, then a scroll container (`max-height: 74vh; overflow: auto`) holding the table.
- Sticky header row (labels) plus a second sticky row of per-column text filters.
- First column = row checkbox (sticky). Header checkbox = select all visible rows.
- Pagination: page size 50/100/250/All, prev/next, "Page x/y". Render only the current page.

## Performance rules (critical)
- Cells are **display-only `<div>`s**. An `<input>/<select>` is mounted **only** in the single cell being edited.
- Each row is a `React.memo` component receiving primitives/stable callbacks; only rows whose data or selection changed re-render.
- Derive filtered/paged rows with `useMemo`. Use `useCallback` for handlers.

## Selection model (Excel behaviour)
State: `sel = { r1, c1, r2, c2 } | null` (anchor + active corner), `editing = { r, c } | null`, `isSelecting`, `fillTargetR`.
- Click selects one cell; **mouse-drag** extends a rectangular range (mousedown starts, mouseenter extends, window mouseup ends).
- Shift+Click extends from the anchor.
- Selected range gets a blue outline drawn with inset box-shadows on edge cells and a light tint inside.
- Rows are connected like a sheet: thin grid borders, no gaps.

## Keyboard (grid container is focusable, `tabIndex=0`, outline none)
- **Arrow keys** move the single selection; **Shift+Arrow** extends the range. Clamp to bounds and scroll the active cell into view.
- **Enter / double-click / F2 / typing a character** starts editing the active cell; **Enter** commits and moves down; **Escape** cancels; **Tab** commits and moves right.
- **Ctrl+A** selects all *visible/filtered* cells (must `preventDefault` so the browser does not select the page).
- **Ctrl+C** copies the range as TSV to the clipboard. **Ctrl+V** pastes TSV starting at the top-left of the selection; a single pasted value fills the whole selected range. Coerce by column type (numbers strip commas, selects match options case-insensitively).
- **Delete/Backspace** clears the range (numbers -> 0).
- **Ctrl+Z** undo (keep a stack of the last ~20 snapshots of rows + dirty ids).
- Ignore grid shortcuts while focus is inside an input/select.

## Fill handle
A small square at the bottom-right of the selection. Dragging it vertically repeats the source block downward or upward (cycle through source rows), then applies as one batched update.

## Auto-scroll while dragging
While `isSelecting` or fill-dragging, run a `requestAnimationFrame` loop that reads the last mouse position (`window mousemove`, also seeded on mousedown). If the pointer is within ~44px of (or beyond) the container's left/right/bottom edge, or within ~68px of the top (to account for the sticky headers), scroll the container by 6-24px proportional to distance. After each scroll step, use `document.elementFromPoint` + `data-cell-r`/`data-cell-c` attributes on `<td>`s to update the selection end cell. Account for sticky left columns when computing the left edge threshold. Clean up the loop and listeners on stop.

## Business logic on edit (`applyRowFormula`)
- Phone: normalise pasted numbers (strip spaces, `+88`/`88`, keep Bangladeshi 11-digit `01XXXXXXXXX`).
- Address change: auto-detect the district from a dictionary of all 64 Bangladesh districts plus common Dhaka areas (Bashundhara, Fakirapul, Uttara, Mirpur, Dhanmondi...); set `district`; set delivery charge 70 if Dhaka else 130.
- Editing `total/deliveryCharge/paid/discount/address/district/productSku/productQty` recomputes `cod`. Changing `discount` recomputes `total` from SKU catalogue price x qty + delivery - discount when SKUs match.
- Status -> "Billed" with empty `billDate` sets today's date (UTC+6).
- Duplicate phones: compare the **last 10 digits**, count per sheet excluding Cancelled; highlight the phone cell red and badge it. Clicking opens a popup listing all orders with that phone side by side with **Edit / Delete / Accept duplicate** (accept sets `dupAccepted=1` and mutes the warning).

## Saving (no page jump)
- Track `dirtyIds` (Set). Never submit a form that redirects.
- **Auto-save**: debounce ~1s after the last edit and when not in edit mode; `POST /api/sheet-edit` with `{ changes: dirtyRows }`; on success remove saved ids from `dirtyIds`. Guard against concurrent saves with a ref.
- Manual "Save Changes (n)" button as well, plus status text: Saving... / Saved / Auto-save failed.
- API route: authenticate the session, validate and coerce every field (`Number(x)||0`, trim strings, whitelist `status` and `paymentMode`), update rows in one transaction, return `{ ok, savedIds }`.
- Scroll position, page, filters and selection must stay exactly as they were.

## Extra toolbar features
Bulk actions on checked rows (print invoices, send to courier, set status), Export all as CSV with UTF-8 BOM (Bengali text must not turn into `?`), Undo button, Clear filters, and a hint badge: "Double-click/Enter to edit - Arrows/Shift+Arrows select - Ctrl+C/V - drag the square to fill".

## Encoding
Database and connection must be `utf8mb4` so Bengali text is stored correctly.

## Acceptance checklist
1. 5,000 rows scroll and select without lag.
2. Drag-select past any edge auto-scrolls in all four directions.
3. Shift+Arrow, Ctrl+A, Ctrl+C, Ctrl+V and fill-drag behave like Excel.
4. Edits auto-save with no reload or scroll jump; Ctrl+Z reverts.
5. Duplicate-phone detection uses the last 10 digits and offers Edit/Delete/Accept.
6. District and delivery charge auto-fill from the address.
7. `tsc --noEmit` and `next build` pass.

Deliver complete files, no placeholders. Explain any assumption you had to make.
