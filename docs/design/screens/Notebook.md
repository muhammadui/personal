# Notebook (web) — design note

Status: built 29 Nov 2026 for R1-2..R1-4, and extended 7 Dec 2026 for R1-5..R1-8 (selection, shapes, sticky notes, text boxes, stickers, tabs, the endless whiteboard), without an approved mock-up. **The owner should review it**, especially the new toolbar groups, the selection bar and the whiteboard. It reuses the approved drawing design (`DesktopDraw.dc.html`) for the pen toolbar and the page, and only tokens and `components.md` patterns elsewhere.

Route: `/notes/$noteId` when the note's `kind` is `notebook` or `whiteboard` (`?page=<pageId>` is the open page). Code: `apps/app/src/ui/notebook/`.

## Layout
- **Header** (as the note editor): back to Notes, "Page 2 of 5" (`t-meta`), then Undo and Redo icon buttons, the saved/offline status, a lock icon when locked, Bookmark page (filled `BookmarkCheck` in `text-accent` when on), Page options (`Settings2`; "Board options" on a whiteboard), More.
- **Name**: the notebook's name as a borderless `t-title2` input under the header; saves on blur or Enter.
- **Body**, three columns from 768px (stacked on phones):
  1. **Pen toolbar**: the `.popover` from DesktopDraw, 64px wide and vertical, sticky at the top. On phones it is one scrolling row above the page.
  2. **The page**: a card (`surface`, 1px `line`, `radius-lg`, `shadow-md`), max 820px wide, at the page's own aspect ratio (A4 portrait by default). A whiteboard uses the full width.
  Under the page, one centred `t-meta` line (12px) says how to use the chosen tool ("Tap the page to add a sticky note…").
  3. **Page strip** (notebooks only), 104px: a "Bookmarks" chip (filter), then 88px thumbnails in order and a dashed "Add page" tile. On phones the strip is a horizontal row under the page.

## Pen toolbar
- Write group: Pen (`Pen`), Highlighter (`Highlighter`), Eraser (`Eraser`), Ruler (`Ruler`, straight lines; Shift snaps to 15°), Select (`LassoSelect`); 44px plain icon buttons, the active one `tint-blue` with `text-accent`.
- Add group, after a divider, so sticky notes are one tap away: Sticky note (`StickyNote`), Text box (`Type`), Sticker (`Sticker`; opens the sticker sheet), and on a whiteboard Hand (`Hand`, pan). After placing one the tool switches to Select so it can be moved at once; sticky notes and text boxes open for typing.
- Under the tools, what the chosen tool needs: colours (pen, highlighter, ruler, text), note colour (sticky note: Yellow, Green, Lilac, Orange, Pink = `note-sand`, `note-mint`, `note-lilac`, `warn-tint`, `danger-tint`), the chosen sticker (tap to change), thickness. The vertical toolbar scrolls if the window is short.
- Colours: 28px round swatches (as in DesktopDraw), selected ring 2px `brand-blue` and scale 1.1 with the spring easing. Pen: Ink, Blue, Orange, Green, Red (`ink`, `brand-blue`, `warn`, `success`, `danger`). Highlighter: Orange, Green, Blue, Pink (the same tokens, drawn translucent with multiply).
- Thickness: Thin, Medium, Thick (dots of 4, 8, 12px), selected on `surface-sunken`.
- Eraser: "Part" (cuts away only what it touches; the default) or "Whole" (whole strokes), then its size. The pointer shows the eraser's circle (`line-control`).

## Page strip and page menu
- Thumbnail: the page drawn small, a number badge bottom left (11px/700 `ink-muted` on `surface`), a filled bookmark top right in `brand-blue`. Current page: `brand-blue` border plus the 2px focus `ring` colour. Drag a thumbnail to reorder.
- A locked notebook shows numbered blank tiles (no thumbnails are kept for it).
- **Page options** sheet: "Page 2 of 5", Paper (five small vector previews: Blank, Lined, Grid, Dotted, Cornell), Tab (a "No tab" swatch then Blue, Orange, Green, Red, Lavender, Grey: 32px squares, `radius-md`), Bookmark switch, Move earlier, Move later, Delete page (danger; moves to Trash with an Undo toast; disabled for the last page).
- A page with a tab shows a 6×22px coloured tab on the right edge of its thumbnail (`radius-xs` on the outer corners); its name says "Page 3, green tab".
- **Board options** (whiteboard): Paper, and "Add a template": the four templates as cards; the template is laid out in the middle of what you can see, as one Undo step.

## More sheet
Cover (six swatches: Navy, Blue, Lavender, Lilac, Sand, Mint), Export to PDF, Present, Move to folder, Add to favourites, Lock notebook / Remove lock, Delete notebook (danger, with a confirm dialog), Pen pressure sensitivity (Low, Medium, High; this device only; also in Settings → Pen), and two switches, both on by default and for this device only: "Hold to make shapes" and "Scribble to erase".

## Create
Notes header: a secondary "New notebook" button beside the primary "New note" (an icon button on phones). The sheet: Notebook / Whiteboard segmented control, Name, Paper, Cover, then Cancel and "Create notebook" (primary). For a whiteboard, Paper and Cover give way to "Start with": Blank, Brainstorm, Kanban, Mind map, Weekly plan, as two-column cards (label and one line).

## Selecting and editing (R1-5, R1-6)
- **Select**: draw a loop around ink, notes or stickers (a stroke is picked when most of it is inside), or tap one. The selection shows a dashed `brand-blue` box with four 14px corner handles; drag inside the box to move, a corner to resize (one sticky note or text box resizes freely; anything else keeps its shape and text scales with it).
- **Selection bar**: a `.popover` row above the box (below it near the top edge), 14px clear of it, fading in: ink colours, note colours when sticky notes are selected, Edit text (one note or text box), Straighten lines (two or more strokes), Duplicate, Copy, Delete (danger). Keys: Delete/Backspace, Cmd/Ctrl+C, X, D, V, Escape.
- **Rewrap**: with two or more strokes selected, a side handle on the right edge; dragging it shows the new width as a second dashed box and reflows the handwritten words into it.
- **Paste**: with Select on and something copied, a "Paste" button floats at the bottom of the page.
- **Shapes**: draw a line, box, circle, triangle or arrow with the pen and hold still for about half a second at the end: it snaps to a clean shape (drawn with even width).
- **Scribble to erase**: a quick back-and-forth scribble with the pen over ink erases what it covers instead of drawing.

## Sticky notes, text boxes and stickers (R1-7, R1-8)
- **Sticky note**: a 150pt square in a note colour, `radius-sm` corners, a 0.5pt `line` border, text 16pt in the app font with 12pt padding. Tap to place; it opens for typing (a borderless text field laid over the note). Double-click with Select to edit again.
- **Text box**: 240pt wide, grows with its text, in the chosen ink colour.
- **Sticker sheet**: 22 vector stickers in token colours (from lucide's ISC-licensed shapes; no emoji), each with its name; the chosen one is placed with a tap.
- Notes, text boxes and stickers sit under the ink, so you can write on them. A screen-reader list on the page names each one ("Sticky note: Buy milk").

## Whiteboard (R1-8)
- One endless page, full width, 72% of the window high (420px minimum). Paper patterns are anchored to the board, so they move with it.
- Pan: two fingers, the trackpad or mouse wheel, Space-drag, the middle button, or the Hand tool. Zoom: pinch, Ctrl/Cmd + wheel, or the zoom bar.
- **Zoom bar**: a `.popover` in the bottom right corner: Zoom out, the level ("100%"; tap for 100%), Zoom in, Show everything.
- Where you were looking is remembered on this device. A new board opens with its middle (where templates go) in the centre.
- Export to PDF and Present show the whole board, fitted.

## Notes list
A notebook card shows its cover as a 72px block (cover token, a faint spine line, `BookOpen` icon) and "Notebook · Edited …". On phones the list row's tile takes the cover colour with `BookOpen`. Whiteboards use `surface-sunken` and the `Presentation` icon.

## Locked
The locked-note screen (PhoneLocked), worded "notebook". Unlocking runs the plaintext sweep.

## Presentation
The text-note presentation frame: one page at a time, as large as fits, page dots or "3 / 20", arrows, swipe, Esc.

## On the phone
The same screen in native components (Skia canvas), with these differences:
- The pen toolbar is one scrolling row above the page; the page strip is a row of thumbnails under the page, with the Bookmarks chip and the Add page tile.
- Typing into a sticky note or text box uses a bar docked above the keyboard; the text appears on the page as you type. Done closes it.
- Pages move with Move earlier / later in Page options; there is no drag in the strip.
- Export to PDF, Present, Lock and Remove lock are web only. A notebook locked on the web opens on the phone with its PIN.
- A whiteboard has zoom buttons (out, in, Show everything) at the bottom right.

## Motion
Only existing recipes: press scale on buttons, the sheet recipe, the page-change cross-fade in presentation, the swatch spring, and a fade for the selection bar. Nothing animates while drawing, moving or zooming.

## Dark mode
All colours are token variables, so the paper is `surface`, lines `line`, and Ink follows `ink` (light on dark). The highlighter blends with "screen" instead of multiply in dark mode so it stays visible. Exported PDFs always use the light values.
