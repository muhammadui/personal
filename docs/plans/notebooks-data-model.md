# Plan: R1-1, the data model for handwritten notebooks

Status: approved 28 Nov 2026. The owner said "go with your best recommendations": every open question in section 12 is answered with the recommended option (erase wins; one move wins deterministically; cuts eraser; storage meter + page cap; per-page versions, 10 per page; locked notebooks expose page count/order/paper/bookmarks only; full download on first sign-in; ~6,000 strokes per page; perfect-freehand, polygon-clipping, pdf-lib approved; A4 portrait default; step-0 release required first, already live).

## 1. For the owner (plain English)

**What a notebook is.** A notebook is a note made of pages, like a paper notebook. Each page has:
- a paper style: blank, lined, grid, dotted or Cornell; later a PDF page or a photo underneath;
- your ink: pen, pencil and highlighter;
- stickers, pictures and typed text boxes on top;
- optionally, a bookmark or a coloured tab.

A notebook has a cover. A whiteboard is the same thing with a single endless page and no page strip.

**What merges when two devices were offline:**
- **Both drew on the same page:** every stroke from both devices survives.
- **One device erased a stroke while the other moved it:** the erase wins. The stroke is gone on every device, every time.
- **Both erased part of the same stroke:** both erased parts stay erased.
- **Both moved the same stroke:** it ends up in one of the two places, the same one on every device.
- **Both reordered pages:** every device ends up with the same order. If both moved the *same* page, the later move wins.
- **Both typed in the same text box:** both sets of typing survive, letter by letter, as in typed notes today.
- **One deleted a page while the other drew on it:** the page goes to Trash with the drawing kept, so you can restore it.

**How it is stored.**
- **Each page has its own document.** Opening a 100-page notebook loads only the page you are on, plus its neighbours.
- **The list of pages is a small set of ordinary records** (order, paper, bookmarks, the PDF behind each page), so the page strip opens instantly.
- **Each stroke is packed into about 100 bytes.**

**Trade-offs:**
- **Locked notebooks hide the ink, page titles and recognised handwriting.** The server can still see how many pages there are, their paper style and which are bookmarked. That's the same kind of thing it sees about notes today.
- **Version history works per page.** "Restore page 12 to this morning" works. "Restore the whole notebook to last Tuesday" doesn't. Deleted pages are covered by Trash.
- **A new device downloads all notebooks when it first signs in.**
- **The free database (1 GB) is the real limit.** An extreme notebook (100 pages × 2,000 strokes) is about 25 MB; a normal 100-page notebook is about 5–10 MB. A storage meter and caps come with it.
- **One page holds about 6,000 strokes at most,** because of today's 1 MB limit on a single sync message. A whiteboard has the same cap until a later "tiled whiteboard" task.

## 2. The decision in one paragraph

- **Notebook settings** live on the existing `notes` record: kind and cover.
- **The page list and page settings** live in a new synced record table, `note_pages`: one row per page, last write wins per field by HLC, with order kept as a string `rank`.
- **Each page's content** lives in its own Yjs document, stored in the existing `doc_updates` log under the page's UUIDv7.
- **Inside a page document:**
  - strokes are immutable binary blobs in a `Y.Map` keyed by an ordered stroke key;
  - moves and recolours go in a separate `patches` map;
  - partial erases go in a `cuts` map;
  - text boxes, images and stickers go in an `items` map.
- **The sync protocol shape does not change.** The server stays a relay for opaque bytes.

## 3. Schema changes (`packages/core/src/schemas.ts`)

### 3.1 `notes`: optional fields only, so existing notes are untouched
```ts
kind: opt(z.enum(["text", "notebook", "whiteboard"])),   // absent/null = "text"; set at create, never changed
cover: opt(shortText(64)),                                // cover design token, e.g. "cover-navy"
cover_attachment_id: opt(uuid),                           // custom cover image (R3)
```
- A notebook leaves its own Yjs doc (doc id = note id) empty.
- `plain_text` stays null for notebooks. List previews and search come from the pages (7.5).

### 3.2 New table `note_pages`
```ts
export const notePageSchema = z.strictObject({
  ...base,
  note_id: uuid,                                             // parent notebook/whiteboard
  rank: z.string().min(1).max(64).regex(/^[0-9A-Za-z]+$/),   // fractional index, lexicographic; tie-break by id
  width_pt: opt(z.number().positive().max(14_400)),          // null = endless (whiteboard)
  height_pt: opt(z.number().positive().max(14_400)),
  paper: z.enum(["blank", "lined", "grid", "dotted", "cornell"]),
  paper_spacing_pt: opt(z.number().min(4).max(72)),
  paper_colour: opt(colour),                                 // token name, never hex
  background_kind: opt(z.enum(["pdf", "image"])),            // R3
  background_attachment_id: opt(uuid),                       // R3
  background_page: opt(z.number().int().min(0).max(9_999)),  // page index inside the PDF
  bookmarked: z.boolean(),
  tab_colour: opt(colour),                                   // R1-7
  title: opt(shortText(200)),                                // blank when the notebook is locked
  search_text: opt(shortText(20_000)),                       // derived: recognised ink + text boxes; blank when locked
})
```
**Rules for this table:**
- **The page id is also the page's Yjs doc id,** so `purge.ts`, which deletes `doc_updates` for purged record ids, already cleans up a purged page's ink.
- **Pages are not cascaded on notebook delete.** Trashing a notebook sets only `notes.deleted_at`, and restoring it brings every page back. Deleting one page sets `note_pages.deleted_at`; it shows in Trash as "Page 4 of Biology".
- **`title` and `search_text` follow the `plain_text` rule.** They're on the record while unlocked. On lock they move into the encrypted page doc's `meta` map and the record is blanked; on unlock they move back.
- **Pages cannot move between notebooks in v1,** because that would need re-encryption.
- **Rank** is an in-house string fractional index in `packages/core/src/rank.ts`: no dependency, and no float precision loss.

### 3.3 `note_versions`
`page_id: opt(uuid)`: set means a snapshot of one notebook page doc; `note_id` stays the notebook id.

### 3.4 `attachments` (R3/R4)
R4 adds `started_at: opt(iso)` and `duration_ms: opt(int)` for audio.

### 3.5 Dexie (`packages/client/src/data/db.ts`)
`this.version(3)` adds (version 2 was taken by step 0's `unknown_records`):
- `note_pages: "id, note_id, [note_id+rank]"`
- device-only `page_cache: "page_id"` (`{page_id, state_hash, thumb: Blob, updated_at}`), never synced.

Existing tables are unchanged. The `doc_updates.note_id` index now means "doc id (note or page)".

## 4. Yjs layout of one page doc
```ts
// Doc id = note_pages.id. gc: true.
strokes : Y.Map<Uint8Array>       // StrokeKey -> StrokeV1 bytes. IMMUTABLE: never re-set an existing key.
patches : Y.Map<Uint8Array>       // StrokeKey -> PatchV1 (affine transform + style override). LWW.
cuts    : Y.Map<Uint8Array>       // `${StrokeKey}/${cutId}` -> CutV1 (eraser capsule path, stroke-local coords)
items   : Y.Map<Y.Map<unknown>>   // ItemKey -> item map
meta    : Y.Map<unknown>          // "v": 1; "ocr": OcrResult (R2); "title", "search_text" only while locked
```
**Item map:**
```ts
{ t: "text" | "image" | "sticker" | "sticky", x, y, w, h /* 1/20 pt */, rot, layer: "under" | "over", z /* rank */,
  text?: Y.Text, font_pt?, colour? /* token */, att? /* attachment id */, sticker? /* built-in id */ }
```
- Item fields are checked by `pageItemSchema` in `packages/core/src/ink/items.ts`. `parseItem` returns null for an unknown `t` or a broken item, and the renderer leaves it out, so an older build ignores kinds added later (R1-8 added `sticky`: a coloured square note whose `colour` is a note token and whose text is a `Y.Text`).
- Items made on the page (sticky notes, text boxes, stickers) use layer `under`, so ink drawn on top of a note shows. `z` orders items within a layer; a new item goes on top.
- Lasso edits change many keys in one transaction (one Undo step): strokes get patches, items get new boxes. Copy and paste make new stroke keys above the highest sequence and new item ids.
**OcrResult:**
```ts
{ v: 1, text: string, basis: string, engine: "mlkit" | "vision", lang: string, at: string }
// basis = short hash of sorted live stroke keys + patches; stale => re-recognise
```
**StrokeKey** is six base-36 characters of a page-local Lamport sequence, then four random base-36 characters.
- The sequence is 1 + the highest on the page when drawn, so sorted keys give the z-order.
- A stroke drawn after seeing another sits above it. Concurrent strokes tie-break by the random suffix.
- No wall clock is involved.

| Case | Result | Why |
| --- | --- | --- |
| Concurrent new strokes | Union | Different keys |
| Erase vs move/recolour | **Erase wins** | Geometry key is gone; an orphan patch is ignored and removed at compaction |
| Partial erase on two devices | **Union of cuts** | Different `cutId` keys; rendered as outline minus all cuts |
| Move vs move of one stroke | One wins, the same everywhere | Yjs map rule (client id) |
| Text box typing on two devices | Character merge | `Y.Text` |
| Delete item vs edit item | Delete wins | Nested map deleted |
| Undo | `Y.UndoManager` per page, local origin | Undo draw = delete key; undo erase restores blob under the same key |

**Why the eraser doesn't split strokes.** Splitting into fragments lets two concurrent partial erases resurrect each other's erased parts (S − (A∩B) instead of S − (A∪B)). Cuts compose correctly. Rendering subtracts cut capsules from the perfect-freehand outline (`polygon-clipping`, cached per stroke), which gives the same output on canvas, Skia and PDF.

## 5. Stroke binary format (StrokeV1)
The codec lives in `packages/core/src/ink/`, pure TypeScript with no dependencies.
- **Units:** 1/20 pt. Page sizes are in PDF points.
- **Varints:** unsigned LEB128, zigzag for signed values.
```
u8      version            = 0x01
u8      tool               0 pen, 1 pencil, 2 highlighter, 3 marker(reserved), 16 line, 17 polyline, 18 rect, 19 ellipse, 20 arrow
u8      flags              b0 pressure, b1 per-point time, b2 tilt(reserved), b3 custom RGBA, b4 closed
varint  colour             index into INK_PALETTE (append-only table of design-token names)
[4]     rgba               only if b3
varint  width              units
u8      opacity
u8      render_version     which INK_RENDER_OPTIONS to use; old ink never reshapes (2 adds an even-width "shape" set for line/rect/ellipse/arrow strokes)
varint  t0                 ms since 2024-01-01T00:00Z, drawing device's clock (R4 audio sync)
varint  duration_ms
varint  n                  1..10_000
point0  zz x, zz y, [u8 p]
point i zz dx, zz dy, [zz dp], [varint dt]
```
**Patch, cut and decoder:**
- **PatchV1:** `u8 version, u8 flags, f32×6 affine, [varint colour], [u16 width scale]`.
- **CutV1:** `u8 version, varint radius, varint n, zigzag-delta points`, in stroke-local coordinates.
- **The decoder never throws.** It returns null for malformed input, which render skips. Stroke bytes are capped at 64 KB.

**Capture and size:**
- Points are thinned at capture: keep one if it's at least 0.25 pt from the last kept point, pressure changed by at least 4/255, or it's the last point.
- Store **input points**, not outlines. Every platform computes the same outline with `perfect-freehand` at a pinned version.
- Target: **at most 140 bytes per stroke** on average.

**Rejected encodings:**
- JSON or `Y.Array<number>`: about 10× the memory.
- Float32: 12 bytes per point.
- Stored outlines: about 3× bigger, and tied to one renderer.

## 6. Page and document strategy
**Chosen:** the page list in records, plus one Yjs doc per page.
- Opening a notebook reads `note_pages` and the cached thumbnails, then replays only the current page's log and preloads ±1 page.
- `openNoteDoc` becomes `openDoc`, with an alias kept.

**Rejected:**
1. **One Yjs doc per notebook.** A 26 MB doc must load before any page shows, and the compaction or lock snapshot exceeds `MAX_DOC_UPDATE_BYTES = 1_000_000`, so the notebook could never be locked or compacted.
2. **Yjs subdocuments.** Persistence is already per doc id, so subdocs add lifecycle complexity, page order in a Y.Array has no move, and there's no per-page Trash or purge.
3. **A spine Yjs doc for page order.** Close second. Records win on HLC later-wins moves, per-page Trash and purge, search without Yjs, and a page strip without opening any doc.
4. **A record per stroke.** 200k rows per notebook, and no path to encryption.
5. **Tiled whiteboard.** Deferred. The schema allows tiles later.

## 7. How the other features attach
### 7.1 Locked notebooks
- **All page docs use the notebook's key.**
- **Locking is resumable, in this order:**
  1. derive the key;
  2. write `locked`, `lock_salt` and `lock_check`;
  3. for each page (including trashed ones): move `title` and `search_text` into `meta`, then `readState` → encrypt → `replaceWithSnapshot(pageId)`;
  4. blank `title` and `search_text` on the records;
  5. blank and trash versions;
  6. delete `page_cache` thumbnails.
- **A plaintext sweep runs on every unlock.**
- **Thumbnails are never written for locked notebooks.**
- **Page records stay plaintext** (count, rank, paper, bookmarks, background ids). `security.md` must say so.

### 7.2 Trash and purge
- **`purge.ts`:** when a note is purged, also delete its `note_pages` records (`data->>'note_id'`) and their `doc_updates`, plus orphaned `note_versions`.
- **Locally:** `purgeLocalTombstones` follows the same rules.

### 7.3 Version history
- Hourly snapshots per edited page, with `page_id` set.
- At most 10 per page, and one per day once older than 24 h.
- Restore copies the old maps in one transaction, so offline-added strokes survive.
- Locked notebooks keep no versions.

### 7.4 Export to PDF
- Runs on the device, one page doc at a time.
- Paper as vector lines; PDF backgrounds embedded with `pdf-lib` `embedPage`; text boxes as real text.
- Ink as outline minus cuts; highlighter as Multiply.
- The account ZIP export adds each page's raw doc state.

### 7.5 Search
- **Where recognised text lives:** in page `meta.ocr`, encrypted when locked. Any device derives `search_text` (recognised text plus text boxes) onto the `note_pages` record. It's a pure function of the merged doc, so devices converge.
- **Indexing:** `search.ts` indexes `note_pages.search_text` and `title`, grouped under the notebook.

### 7.6 Audio
- Strokes carry `t0` and `duration_ms`; audio attachments carry `started_at` and `duration_ms` from the same device clock.
- Tapping ink seeks the recording to `t0 − started_at`.

### 7.7 PDF and image backgrounds
- One `note_pages` row per PDF page, with its size copied from the PDF.
- R3-1 encrypts locked notebooks' files.

### 7.8 Covers, stickers, Cornell
- Covers are a `notes.cover` token or `cover_attachment_id`.
- Stickers are items with `t: "sticker"` and a built-in id (`packages/client/src/notebook/stickers.ts`: vector paths in token colours, no emoji). An unknown id draws as a plain circle.
- Cornell is a paper style.
- Notebook page templates are paper styles or built-in PDF backgrounds. Whiteboard templates (R1-8: brainstorm, kanban, mind map, weekly plan) are ordinary sticky notes, text boxes and shape strokes added to the board in one transaction (`templates.ts`), so they merge and undo like anything else.

## 8. Sync protocol impact
**Request and response shapes do not change.**

**What does change:**
1. **New table name `note_pages`,** stored in the generic `records` table. No SQL migration is needed.
2. **Old clients would break:** `Store.applyRemote` throws on an unknown table, which **stops sync for good** on an old build. So **step 0 must ship first**:
   - rows for unknown tables are kept in a device-only `unknown_records` table and replayed after a Dexie upgrade;
   - notes of an unknown kind show read-only with "Update the app to open this notebook".
3. **`DocUpdate.noteId` now means doc id** (note or page). Update the comments in `protocol.ts` and `sync.md`.
4. **Server changes protect the free limits** (section 10b).

## 9. Migration and order of work
Nothing existing is rewritten: `kind` absent means a text note, Dexie v2 (step 0) and v3 only add tables, and no Postgres migration is needed.

- **Step 0 (ships first):**
  - forward compatibility for unknown tables and kinds;
  - a pull byte cap;
  - base64 encoding done in SQL;
  - multi-row insert of doc updates.
- **Step 1:** ink codec (StrokeV1, PatchV1, CutV1, INK_PALETTE, INK_RENDER_OPTIONS v1) and `rank.ts`, with property tests.
- **Step 2:** schemas, Dexie v3, purge changes (server and local), docs.
- **Step 3:** `packages/client/src/notebook/`:
  - notebook and page operations;
  - `openPageDoc`;
  - stroke, patch, cut and item helpers;
  - Lamport keys and UndoManager;
  - compaction that loads the doc and runs `encodeStateAsUpdate`, so erased strokes are garbage-collected (`Y.mergeUpdates` does not do this — prove it in a test);
  - outbox coalescing per doc (done in step 0 for plaintext rows; page docs reuse it).
- **Step 4:** locks (resumable, sweep, thumbnail purge), per-page versions and retention, `search_text` derivation, export hooks.
- **Step 5:** Gate property tests.
- **Step 6:** performance benchmark and on-device measurement.
- **Then:** the R1-2 to R1-8 UI.

## 10a. Property tests (the Gate)
500 runs in `pnpm test`, 5,000 in `pnpm test:convergence`, using the real store, engine and Postgres server path.
1. **Codec:**
   - round-trip within half a unit;
   - the decoder never throws on arbitrary bytes;
   - the size bound holds;
   - patch and cut round-trip;
   - a rank between any two is strictly between them.
2. **Ink convergence across three devices.**
   - **Operations:** add, stroke-erase, partial erase, lasso move or recolour, item add/move/delete/type, undo and redo.
   - **Conditions:** random offline periods, delivery order, duplicates, compaction, and locked or unlocked mode.

   After full sync every device's canonical render model is identical, and:
   - (a) every stroke added and never erased is present;
   - (b) every erased stroke is absent, whatever patches ran concurrently;
   - (c) if a device saw X before drawing Y, then Y sorts after X;
   - (d) cuts are the union of all cuts;
   - (e) compacted equals uncompacted.
3. **Page list convergence** through records: each live page exactly once, and notebook delete and restore keep every page.
4. **Locks,** with a crash injected mid-lock. After sync and an unlock sweep:
   - the server holds only ciphertext;
   - `title` and `search_text` are blank on the server records;
   - there are no `page_cache` rows.

   The known lost-edit window at lock time is excluded and named in the test.
5. **Derived search text** converges.
6. **Page version restore** concurrent with offline edits converges, and the offline strokes survive.
7. **Retry and clock-skew tests,** extended to cover pages.

## 10b. Conflicts and fixes needed in today's docs and code
1. **`phase-notes.md` R1-1 says strokes live in "the note's Yjs document".** This plan uses per-page docs, so it needs a `decisions.md` entry.
2. **`sync.md` "One Yjs document per note"** becomes "per note, plus per notebook page".
3. **Pull has no byte cap, and the Worker base64-encodes each `bytea`.** Fixes:
   - cap doc rows at about 2 MB per page of results;
   - `SELECT encode(data,'base64')`;
   - on push, `decode($1,'base64')`.
4. **Push inserts doc updates one query at a time.** Fixes:
   - one `unnest` multi-row insert;
   - client coalescing of pending `doc_outbox` rows per doc.
5. **`compactNoteDoc` uses `Y.mergeUpdates`,** which keeps erased strokes for ever. Page docs compact by loading the doc and running `encodeStateAsUpdate`.
6. **`security.md`** must list the plaintext page metadata of locked notebooks and the thumbnail rule.
7. **Small doc drift:** `data-model.md` note_versions kinds, and the superseded "Desktop (Tauri) is deferred" row.
8. **`purge.ts`** does not cascade to `note_versions`, nor to `note_pages` with this plan.

## 11. Performance budget
Reference: a mid-range Android phone, plus the desktop web app.

| Step | Budget |
| --- | --- |
| Tap notebook → page strip + cached thumbnail | ≤ 300 ms |
| Load compacted page doc (~260 KB) | ≤ 60 ms |
| Decode 2,000 strokes | ≤ 30 ms |
| Outlines for 2,000 strokes, visible first | ≤ 120 ms total; first paint ≤ 150 ms after load |
| Flip to a preloaded page | ≤ 100 ms |
| Pen-up to saved | ≤ 10 ms, off the drawing path |
| Memory (at most 3 page docs) | ≤ 40 MB |
| Worker CPU for push/pull with 2 MB of docs | ≤ 5 ms |

**Caps:**
- about 140 bytes per stroke on average;
- page warning at 4,000 strokes or 700 KB, hard stop at 900 KB;
- a storage meter in Settings.

**How to measure:**
1. A Vitest bench on a generated 100 × 2,000 notebook; more than a 20% regression fails CI.
2. Playwright with 4× CPU throttling (reported, not gated).
3. A dev menu with "Generate test notebook" and a timing overlay on the owner's phone.
4. `wrangler dev` CPU for push and pull before and after step 0.

## 12. Open questions for the owner
1. **Erase vs move:** the erase wins. OK?
2. **Two moves of one stroke:** one wins on every device, not necessarily the later one. OK?
3. **Partial eraser:** merge-safe "cuts" (recommended) or the simpler "split"?
4. **Database budget:** a storage meter and page cap for now; old snapshots move to R2 later. OK?
5. **Version history:** per page, at most 10 per page, no whole-notebook restore. OK?
6. **Locked notebooks:** the server sees page count, order, paper, bookmarks, tab colours and which files are behind pages. It never sees ink, titles or recognised text. OK?
7. **New devices download every notebook in full** in v1. OK?
8. **Page cap:** about 6,000 strokes per page, and the same for the whiteboard for now. OK?
9. **New dependencies:** `perfect-freehand`, `polygon-clipping`, `pdf-lib`. Approve?
10. **Default page size:** A4 portrait, with Letter, A5 and landscape on offer?
11. **Old app versions:** the step-0 release must reach every device before notebooks appear. Devices that skip it stop syncing until updated. OK?
