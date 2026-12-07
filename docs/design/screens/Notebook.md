# Notebook (web) — design note

Status: built 29 Nov 2026 for R1-2..R1-4 without an approved mock-up. **The owner should review it.** It reuses the approved drawing design (`DesktopDraw.dc.html`) for the pen toolbar and the page, and only tokens and `components.md` patterns elsewhere.

Route: `/notes/$noteId` when the note's `kind` is `notebook` or `whiteboard` (`?page=<pageId>` is the open page). Code: `apps/app/src/ui/notebook/`.

## Layout
- **Header** (as the note editor): back to Notes, "Page 2 of 5" (`t-meta`), then Undo and Redo icon buttons, the saved/offline status, a lock icon when locked, Bookmark page (filled `BookmarkCheck` in `text-accent` when on), Page options, More.
- **Name**: the notebook's name as a borderless `t-title2` input under the header; saves on blur or Enter.
- **Body**, three columns from 768px (stacked on phones):
  1. **Pen toolbar**: the `.popover` from DesktopDraw, 64px wide and vertical, sticky at the top. On phones it is one scrolling row above the page.
  2. **The page**: a card (`surface`, 1px `line`, `radius-lg`, `shadow-md`), max 820px wide, at the page's own aspect ratio (A4 portrait by default). A whiteboard uses the full width.
  3. **Page strip** (notebooks only), 104px: a "Bookmarks" chip (filter), then 88px thumbnails in order and a dashed "Add page" tile. On phones the strip is a horizontal row under the page.

## Pen toolbar
- Tools: Pen (`Pen`), Highlighter (`Highlighter`), Eraser (`Eraser`); 44px plain icon buttons, the active one `tint-blue` with `text-accent`.
- Colours: 28px round swatches (as in DesktopDraw), selected ring 2px `brand-blue` and scale 1.1 with the spring easing. Pen: Ink, Blue, Orange, Green, Red (`ink`, `brand-blue`, `warn`, `success`, `danger`). Highlighter: Orange, Green, Blue, Pink (the same tokens, drawn translucent with multiply).
- Thickness: Thin, Medium, Thick (dots of 4, 8, 12px), selected on `surface-sunken`.
- Eraser: "Part" (cuts away only what it touches; the default) or "Whole" (whole strokes), then its size. The pointer shows the eraser's circle (`line-control`).

## Page strip and page menu
- Thumbnail: the page drawn small, a number badge bottom left (11px/700 `ink-muted` on `surface`), a filled bookmark top right in `brand-blue`. Current page: `brand-blue` border plus the 2px focus `ring` colour. Drag a thumbnail to reorder.
- A locked notebook shows numbered blank tiles (no thumbnails are kept for it).
- **Page options** sheet: "Page 2 of 5", Paper (five small vector previews: Blank, Lined, Grid, Dotted, Cornell), Bookmark switch, Move earlier, Move later, Delete page (danger; moves to Trash with an Undo toast; disabled for the last page).

## More sheet
Cover (six swatches: Navy, Blue, Lavender, Lilac, Sand, Mint), Export to PDF, Present, Move to folder, Add to favourites, Lock notebook / Remove lock, Delete notebook (danger, with a confirm dialog), and Pen pressure sensitivity (Low, Medium, High; this device only; also in Settings → Pen).

## Create
Notes header: a secondary "New notebook" button beside the primary "New note" (an icon button on phones). The sheet: Notebook / Whiteboard segmented control, Name, Paper, Cover, then Cancel and "Create notebook" (primary).

## Notes list
A notebook card shows its cover as a 72px block (cover token, a faint spine line, `BookOpen` icon) and "Notebook · Edited …". On phones the list row's tile takes the cover colour with `BookOpen`. Whiteboards use `surface-sunken` and the `Presentation` icon.

## Locked
The locked-note screen (PhoneLocked), worded "notebook". Unlocking runs the plaintext sweep.

## Presentation
The text-note presentation frame: one page at a time, as large as fits, page dots or "3 / 20", arrows, swipe, Esc.

## Motion
Only existing recipes: press scale on buttons, the sheet recipe, the page-change cross-fade in presentation, the swatch spring. Nothing animates while drawing.

## Dark mode
All colours are token variables, so the paper is `surface`, lines `line`, and Ink follows `ink` (light on dark). The highlighter blends with "screen" instead of multiply in dark mode so it stays visible. Exported PDFs always use the light values.
