# Phase R — Rich notes (scope chosen by the owner, 28 Nov 2026)

The owner picked from the full Goodnotes list (`docs/plans/native-app-and-ideas.md`, Part 3):
- every item marked Add and every item marked Later;
- finishing every item marked Have;
- these extras: 29, 30, 32, 39, 41, 53, and 63 without grading.

Numbers in brackets refer to that list.

**Not in scope:**
- [11] layers;
- [12] page timer;
- [15] maths AI;
- [25] marketplace;
- [42] image generation;
- [50] live meeting transcription;
- [52] call-app integrations;
- [54] real-time co-editing with others;
- [55] shared sticky-note boards;
- [73–75] paid plans, teams/SSO and certifications;
- grading in classroom tools.

Every rule in `CLAUDE.md` applies. Tick a box only when its "Done when" holds and `pnpm typecheck && pnpm lint && pnpm test` pass. Each task gets a short plan first. Tasks that change the data model, auth or sharing get the owner's OK on that plan.

## R0 — Finish what we have
- [x] **R0-1 Folders and tags on screen** [17, 62]: create, rename and nest folders, tag notes and tasks, filter by folder or tag. Done when: they sync and survive offline edits on two devices.
- [ ] **R0-2 Tables and images in typed notes** [31]. Images need file storage (R3-1). Done when: tables merge between two offline devices.
  - Tables done, images pending: done 28 Nov 2026. The Insert table button adds a 3×3 table with a header row; while the cursor is in a table, a Table bar adds and removes rows and columns, turns the header row on or off and deletes the table. Tab and Shift+Tab move between cells (Tab in the last cell adds a row). Tables merge between two offline devices (`apps/app/src/ui/notes/note-tables.test.ts`, `apps/app/e2e/note-tables.spec.ts`) and show in Markdown/text export, Export to PDF and presentation mode; the Cornell notes template is now a two-column table. Leave the box open until images land with file storage (R3-1).
- [x] **R0-3 Export to PDF** [71, 72]: typed notes now, and handwriting once R1 lands.
  - Typed notes: done 28 Nov 2026. Note actions → PDF opens the system print dialog with a print-only copy of the note (Save as PDF).
  - Notebooks: done 29 Nov 2026 on the web. Notebook More → Export to PDF builds the file on the device with pdf-lib and downloads it: one PDF page per page at its own size, paper as vector lines, ink as vector paths (the same outline minus eraser cuts the screen draws), highlighter with Multiply, colours from the design tokens. Locked notebooks export while unlocked.
- [x] **R0-4 Daily backup** [57]: a nightly export the owner can restore. Done when: a restore drill on a test database works.
  - Done 7 Dec 2026: `.github/workflows/backup.yml` (nightly, encrypted, private repo, 30 days + 12 month-ends), `apps/api/scripts/backup/` (backup, restore, retention) and the drill `apps/api/test/backup-drill.test.ts`. The owner's one-time setup (key, Neon role, repo, secrets) is in docs/backup.md; the job does nothing until then.
- [x] **R0-5 Calendar link** [58]: a private one-way link for Google, Apple and Outlook calendars. Settings → Calendar; see docs/reminders.md "Calendar link".
- [x] **R0-6 Quick note** [20]: one tap opens a blank note. Phone widget and shortcut, plus desktop shortcut.
  - Done 7 Dec 2026: web `⌥⌘N` / `Ctrl+Alt+N` and `/notes/new` (PWA shortcut "New note"); desktop tray item and global `Cmd+Option+N` / `Ctrl+Alt+N`; Android app shortcut "New note" (long-press the icon). The iOS shortcut and the phone widget follow in N-B7.
- [x] **R0-7 Templates** [24]: planner, weekly review, meeting, journal, Cornell, plus the owner's own.
  - Built-in templates: done 28 Nov 2026. An empty note offers Blank, Meeting, Weekly review, Journal, Cornell notes and Daily planner (`apps/app/src/ui/notes/note-templates.ts`). "Save as template" (the owner's own) needs a data-model change and waits for the owner's OK on that plan.
  - Own templates: done 7 Dec 2026. Note actions → Save as template copies a typed note into a template (`notes.is_template`, docs/data-model.md); the picker shows "Your templates" under the built-ins on the web and the phone; Settings → Templates renames and deletes them. Templates are hidden from lists and search, and cannot be locked.
- [x] **R0-8 Presentation mode** [56]: a note or notebook full screen; swipe between pages.
  - Typed notes: done 28 Nov 2026. Note actions → Present shows the note full screen, a new slide at every heading; arrow keys, swipe and on-screen buttons move, Esc closes.
  - Notebooks: done 29 Nov 2026 on the web. Notebook More → Present shows the pages full screen, one at a time, starting at the open page; arrow keys, Page Up/Down, swipe and the buttons move, Esc closes.

## R1 — Handwritten notebooks (needs the owner's OK on the data-model plan)
- [x] **R1-1 Notebook data model** [16] (plan: docs/plans/notebooks-data-model.md):
  - a note kind with pages (`notes.kind`, `note_pages` records);
  - ink strokes stored in each page's own Yjs document (doc id = page id) so they merge;
  - works with locks, Trash, version history (per page) and export.
  - Done when: random ink edits on simulated offline devices always converge (property test).
  - Done 28 Nov 2026 (data layer only, no screens yet): ink codec and ranks in `packages/core`, notebook operations in `packages/client/src/notebook/`, the notebook Gate in `apps/api/test/notebook-convergence.test.ts` (500 runs per property in `pnpm test`, 5,000 in `pnpm test:convergence`).
- [x] **R1-2 Pens** [1, 2, 13]:
  - pen, highlighter and eraser;
  - colours from the design tokens, and thickness;
  - pressure, palm rejection, and a sensitivity setting;
  - on web, phone and desktop.
  - Web done 29 Nov 2026 (the desktop app shows the web app); the phone canvas follows with the phone editor. Pen, highlighter and a cut eraser ("Part" cuts away what it touches, "Whole" erases whole strokes), the five ink colours of the approved drawing design and four highlighter colours (all design tokens), three thicknesses, pressure from pens with a Low / Medium / High sensitivity setting (More menu or Settings → Pen, this device only), palm rejection (after a pen is used, fingers scroll), undo and redo (buttons and Ctrl/Cmd+Z). Strokes from two offline browsers merge and the eraser works on the other device's strokes (`apps/app/e2e/notebook.spec.ts`); renderer cache and tool logic in `packages/client/src/notebook/render/render.test.ts`. Design note for review: `docs/design/screens/Notebook.md`.
  - Phone done 7 Dec 2026, for R1-2 to R1-8 (Skia canvas over the shared `CanvasController`, `packages/client/src/notebook/render/controller.ts`; differences from the web in `docs/decisions.md` and the "On the phone" part of `docs/design/screens/Notebook.md`). Checked on the Android emulator (Pixel_7a) against the web: strokes drawn on the phone and in the browser while each was cut off from the server merged on both, twice (300 + 2 web + 6 phone = 308 on both). Debug build on the emulator, 2,000-stroke page: first paint 2.8–3.1 s (decode 0.5–0.7, outlines 0.9–1.2, drawing 0.5–0.7), flip to it 1.4 s, to a 300-stroke page 0.4–0.8 s, pen-up to saved 0.37–0.46 s; a release build on a real phone is still to measure. Not tried yet: iOS, a real stylus (pressure and palm rejection are unit-tested only).
- [x] **R1-3 Paper and covers** [23, 22]: blank, lined, grid, dotted and Cornell pages; notebook covers.
  - Web done 29 Nov 2026; the phone follows. Paper is drawn as vector lines (on screen and in PDF) from shared geometry; chosen when the notebook is made and per page in Page options. Six built-in covers (design tokens) chosen in the New notebook sheet or the More menu, shown on the Notes cards. A whiteboard can be made from the same sheet (one large board until R1-8).
- [x] **R1-4 Pages** [18, 19]: add, reorder and delete pages, thumbnail strip, bookmarks.
  - Web done 29 Nov 2026; the phone follows. Add page (after the open one), reorder by dragging in the strip or Move earlier / later, delete to Trash ("Page 3 of Biology", with Undo), a thumbnail strip cached on the device (never kept while the notebook is locked), bookmarks with a Bookmarks filter. Lock and unlock a notebook with a PIN (`apps/app/e2e/notebook-lock.spec.ts`). Page add, reorder and delete sync between two browsers (`apps/app/e2e/notebook.spec.ts`).
- [x] **R1-5 Editing ink** [5, 6, 9, 10]: lasso (move, resize, recolour, copy), scribble to erase, circle to select, shape tidy-up, ruler and straight lines.
  - Web done 7 Dec 2026; phone canvas follows. Select tool: loop or tap to select ink and items, drag to move, corners to resize, a selection bar to recolour, duplicate, copy, delete (and Cmd/Ctrl+C/X/D/V, Delete); paste with the Paste button. Pen: hold still at the end of a stroke to snap a line, box, circle, triangle or arrow; scribble over ink to erase it (both can be switched off in More). Ruler tool for straight lines (Shift snaps 15°). Lasso moves from two offline browsers merge (`apps/app/e2e/whiteboard.spec.ts`); recogniser, lasso and scribble tests in `packages/client/src/notebook/render/shapes.test.ts` and `select.test.ts`; lasso move, delete and paste are in the notebook Gate.
- [x] **R1-6 Tidy handwriting** [3, 4]: straighten and space lines, and rewrap a paragraph when its width changes.
  - Web done 7 Dec 2026; phone canvas follows. "Straighten lines" in the selection bar levels and evenly spaces the selected lines (to the paper's lines on lined and Cornell paper); the side handle rewraps the selected words to a new width. A simple heuristic without handwriting recognition; its limits are listed in `packages/client/src/notebook/tidy.ts` and `docs/decisions.md`. Tests in `tidy.test.ts`.
- [x] **R1-7 Stickers and tabs** [21]: built-in sticker set, coloured tabs.
  - Web done 7 Dec 2026; phone canvas follows. Sticker tool and sheet with 22 vector stickers in token colours (no emoji); stickers move, resize and recolour with Select. Coloured page tabs (six colours) in Page options, shown on the page strip thumbnails. Stickers and notes are in PDF export and Present.
- [x] **R1-8 Whiteboard** [59, 60, 61]: one endless page using the same engine, saved like any note, with templates.
  - Web done 7 Dec 2026; phone canvas follows. Endless board: pan with two fingers, trackpad, wheel, Space-drag or the Hand; zoom with pinch, Ctrl/Cmd+wheel or the zoom bar (Show everything). Sticky notes (five colours, type in them, move, resize, recolour, delete) and text boxes, on whiteboards and notebook pages alike, from the toolbar's Add group. Templates (blank, brainstorm, kanban, mind map, weekly plan) when creating a whiteboard or from Board options. A sticky note and a lasso move made on two offline browsers merge after reconnecting (`apps/app/e2e/whiteboard.spec.ts`); concurrent sticky add, move, resize, recolour and delete are in the notebook Gate (`apps/api/test/notebook-convergence.test.ts`). Design note for review: `docs/design/screens/Notebook.md`.

## R2 — Reading handwriting (on the device, $0)
- [ ] **R2-1 Handwriting recognition** [8, 34]: ML Kit Digital Ink on Android and Apple Vision on iPhone and iPad. The recognised text syncs, so search works on every platform. Convert-to-text on a selection.
- [ ] **R2-2 Handwriting spellcheck** [7].
- [ ] **R2-3 Handwritten maths to typed equations** [14].

## R3 — Files: PDFs, photos, slides (needs Cloudflare R2, free tier)
- [ ] **R3-1 File storage**: attachments per `docs/data-model.md`, content-addressed, stored offline on the device, uploaded when online. Locked notes' files are encrypted on the device.
- [ ] **R3-2 PDF import and annotation** [26, 27]: write, highlight, typed text and signatures on PDF pages.
- [ ] **R3-3 Photos as pages** [28].
- [ ] **R3-4 PowerPoint import** [29]: each slide becomes a page. Exact fidelity needs a converter we don't have for $0. The first version imports each slide's text and images; for an exact look, save as PDF first. To be confirmed in the plan.
- [ ] **R3-5 Search inside PDFs and images** [35].
- [ ] **R3-6 PDF to worksheet** [32]: mark answer areas on a PDF, with fillable fields on the page.

## R4 — Audio
- [ ] **R4-1 Record while writing; tap ink to replay that moment** [44, 45].
- [ ] **R4-2 Player**: speed, skip silences, noise reduction [47], export audio [48].
- [ ] **R4-3 Transcription** [46], search transcripts [36]: the phone's own speech recognition; on the web, Workers AI within its free allowance.

## R5 — AI helpers (opt-in, capped at Cloudflare Workers AI's free allowance; locked notes never sent)
- [ ] **R5-1 Ask your notes** [37].
- [ ] **R5-2 Summarise a note or recording** [38].
- [ ] **R5-3 Improve writing structure** [39].
- [ ] **R5-4 Quiz and flashcards** [40].
- [ ] **R5-5 Generate diagrams, mind maps, templates** [41]: output as editable ink or whiteboard shapes.
- [ ] **R5-6 Action items to tasks** [43].

## R6 — Meetings
- [ ] **R6-1 Meeting note from the phone's calendar** [49].
- [ ] **R6-2 Meeting summary and action items** [51], using R4-3 and R5.

## R7 — Sharing, workspaces, classroom (changes the privacy model; needs the owner's OK on the plan)
- [ ] **R7-1 Share a note by link** [53]: view, comment or edit.
- [ ] **R7-2 Comments on notes and PDFs** [30].
- [ ] **R7-3 Workspaces** [70]: separate spaces (work, personal) without signing out.
- [ ] **R7-4 Classroom tools, without grading** [63]: class folders to hand out notes and worksheets; students' copies are their own.
