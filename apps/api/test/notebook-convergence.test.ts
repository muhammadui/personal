/**
 * The notebook Gate (docs/plans/notebooks-data-model.md section 10a). Three simulated devices
 * run the REAL client data layer (Store, SyncEngine, notebook helpers, Dexie on fake-indexeddb)
 * against the REAL server sync code (applyPush / pull) on test Postgres. fast-check drives random
 * operations, random offline periods, small pull pages (delivery in many pieces), lost push
 * responses (duplicate deliveries), compaction, and locked or unlocked notebooks.
 *
 *   pnpm test                 -> 500 runs per property (CONVERGENCE_RUNS overrides)
 *   pnpm test:convergence     -> 5,000 runs per property
 */
import "fake-indexeddb/auto"
import { IDBFactory, IDBKeyRange } from "fake-indexeddb"
import {
  addItem,
  addPage,
  addStroke,
  compactPageDoc,
  copySelection,
  createNotebook,
  deleteSelection,
  isEmptySelection,
  pasteClip,
  recolourSelection,
  topItemZ,
  transformSelection,
  createPageUndoManager,
  cutStroke,
  deleteItem,
  deletePage,
  deleteLocalData,
  deriveSearchText,
  editItemText,
  eraseStrokes,
  isEncrypted,
  listPages,
  loadDoc,
  lockNotebook,
  movePage,
  openDoc,
  pageMaps,
  pageRenderModel,
  pageVersionsFor,
  patchStrokes,
  PersonalDb,
  refreshPageSearchText,
  restorePage,
  restorePageVersion,
  setArgon2id,
  setBookmark,
  setPageOcr,
  setPageTitle,
  snapshotPage,
  Store,
  SyncEngine,
  unlockNote,
  unlockNotebook,
  updateItem,
  wasmArgon2id,
  writePageCache,
  type OpenDoc,
  type Timers,
} from "@personal/client"
import { base64ToBytes, newId, serializeHlc, type Mutation } from "@personal/core"
import { penStroke } from "@personal/client/testing"
import fc from "fast-check"
import postgres from "postgres"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import * as Y from "yjs"
import { applyPush } from "../src/sync/push"
import { pull } from "../src/sync/pull"
import { APP_DB_URL } from "./helpers"

const RUNS = Number(process.env.CONVERGENCE_RUNS ?? 500)
const PIN = "2580"
const sql = postgres(APP_DB_URL, { max: 4, onnotice: () => {}, fetch_types: false })
beforeAll(() => {
  // A fast stand-in for Argon2id: the gate is about sync and encryption, not key stretching.
  setArgon2id(async (p) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(p.password + ":" + Array.from(p.salt).join(",")))))
})
afterAll(async () => {
  setArgon2id(wasmArgon2id)
  await sql.end()
})

/** No background timers: the test calls syncNow itself, so runs are deterministic. */
const noTimers: Timers = { setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {} }

/** What every device did, for the invariants (a)-(e). Keys are `${pageId}|${key}`. */
class Tracker {
  added = new Set<string>()
  deleted = new Set<string>()
  readded = new Set<string>()
  seen: [string, string, string][] = [] // page, x, y: the device saw x before drawing y
  cutsAdded = new Set<string>()
  cutsDeleted = new Set<string>()
  cutsReadded = new Set<string>()
  /** Every local update from every device, never compacted: the "uncompacted" reference. */
  reference = new Map<string, Y.Doc>()
  ref(pageId: string): Y.Doc {
    let d = this.reference.get(pageId)
    if (!d) this.reference.set(pageId, (d = new Y.Doc()))
    return d
  }
}

type Page = { open: OpenDoc; undo: Y.UndoManager; keyed: boolean }

class Dev {
  readonly db: PersonalDb
  readonly store: Store
  readonly engine: SyncEngine
  online = true
  loseNextResponse = false
  key: CryptoKey | undefined
  pages = new Map<string, Page>()
  private readonly idb = { indexedDB: new IDBFactory(), IDBKeyRange }
  /** Every stroke key this device has seen on each page, erased ones included (for (c)). */
  everSeen = new Map<string, Set<string>>()

  constructor(
    readonly name: string,
    readonly userId: string,
    readonly t: Tracker,
    skewMs = 0,
  ) {
    // Each device has its own in-memory IndexedDB, as real devices do; nothing builds up across runs.
    this.db = new PersonalDb(`${userId}-${name}`, this.idb)
    this.store = new Store(this.db, name, () => Date.now() + skewMs)
    this.engine = new SyncEngine(this.store, { fetch: this.fetch, openSocket: () => null, socketOrigin: null, timers: noTimers, random: () => 0.5 })
  }

  fetch: typeof fetch = async (input, init) => {
    if (!this.online) throw new TypeError("Failed to fetch")
    const url = new URL(String(input), "http://test")
    if (url.pathname === "/api/sync/push") {
      const res = await applyPush(sql, this.userId, JSON.parse(String(init?.body)))
      if (!res.ok) return Response.json({ error: res.message }, { status: 400 })
      expect(res.response.rejected).toEqual([])
      if (this.loseNextResponse) {
        // Applied on the server, but the response never arrives: the device retries the batch.
        this.loseNextResponse = false
        throw new TypeError("Network connection lost")
      }
      return Response.json(res.response)
    }
    if (url.pathname === "/api/sync/pull") {
      // Small pages and a small byte cap, so feeds arrive in many pieces.
      return Response.json(await pull(sql, this.userId, Number(url.searchParams.get("since") ?? 0), 7, 3000))
    }
    return new Response("{}", { status: 404 })
  }

  async sync(): Promise<void> {
    await this.engine.syncNow()
    await this.refresh()
  }

  async refresh(): Promise<void> {
    for (const [id, p] of [...this.pages]) {
      try {
        await p.open.refresh()
      } catch {
        // The notebook was locked under us: this plaintext view can no longer read the page.
        this.closePage(id)
      }
    }
  }

  closePage(id: string) {
    const p = this.pages.get(id)
    if (!p) return
    p.undo.destroy()
    p.open.close()
    this.pages.delete(id)
  }

  async locked(noteId: string): Promise<boolean> {
    return Boolean((await this.db.notes.get(noteId))?.locked)
  }

  /** The device's open page, or null when the notebook is locked and this device has no key. */
  async page(noteId: string, pageId: string): Promise<Page | null> {
    const isLocked = await this.locked(noteId)
    const existing = this.pages.get(pageId)
    if (existing && existing.keyed === isLocked) return existing
    if (existing) this.closePage(pageId)
    if (isLocked && !this.key) return null
    // Background reload errors (locked under us) are handled by refresh(), which closes the view.
    const open = openDoc(this.store, pageId, isLocked ? this.key : undefined, () => {})
    try {
      await open.ready
    } catch {
      open.close()
      return null
    }
    const undo = createPageUndoManager(open.doc)
    const t = this.t
    open.doc.on("update", (u: Uint8Array, origin: unknown) => {
      if (origin !== "remote") Y.applyUpdate(t.ref(pageId), u)
    })
    const { strokes, cuts } = pageMaps(open.doc)
    const seen = this.everSeen.get(pageId) ?? new Set<string>()
    this.everSeen.set(pageId, seen)
    for (const k of strokes.keys()) seen.add(k)
    strokes.observe((e) => {
      for (const k of e.changes.keys.keys()) seen.add(k)
      if (e.transaction.origin === "remote") return
      for (const [k, c] of e.changes.keys) {
        const pk = `${pageId}|${k}`
        if (c.action === "delete") t.deleted.add(pk)
        else if (t.added.has(pk)) t.readded.add(pk)
      }
    })
    cuts.observe((e) => {
      if (e.transaction.origin === "remote") return
      for (const [k, c] of e.changes.keys) {
        const pk = `${pageId}|${k}`
        if (c.action === "delete") t.cutsDeleted.add(pk)
        else if (t.cutsAdded.has(pk)) t.cutsReadded.add(pk)
      }
    })
    const p = { open, undo, keyed: isLocked }
    this.pages.set(pageId, p)
    return p
  }

  async dispose() {
    for (const id of [...this.pages.keys()]) this.closePage(id)
    this.engine.stop()
    this.db.close()
    await deleteLocalData(`${this.userId}-${this.name}`, this.idb)
  }
}

const pick = <T>(list: readonly T[], i: number): T | undefined => (list.length === 0 ? undefined : list[i % list.length])
const liveKeys = (doc: Y.Doc) => [...pageMaps(doc).strokes.keys()].sort()
const itemKeys = (doc: Y.Doc) => [...pageMaps(doc).items.keys()].sort()

// --- Ink operations -------------------------------------------------------------------------

type InkOp =
  | { k: "stroke"; d: number; p: number; x: number; y: number; n: number }
  | { k: "erase"; d: number; p: number; i: number }
  | { k: "cut"; d: number; p: number; i: number; x: number }
  | { k: "patch"; d: number; p: number; i: number; dx: number; colour: number | null }
  | { k: "item"; d: number; p: number; text: string; z: number }
  | { k: "itemMove"; d: number; p: number; i: number; x: number }
  | { k: "itemDel"; d: number; p: number; i: number }
  | { k: "type"; d: number; p: number; i: number; at: number; text: string }
  | { k: "sticky"; d: number; p: number; text: string; colour: number }
  | { k: "itemResize"; d: number; p: number; i: number; w: number; h: number }
  | { k: "itemColour"; d: number; p: number; i: number; colour: number }
  | { k: "lasso"; d: number; p: number; s: number; n: number; it: number; dx: number; dy: number; scale: boolean }
  | { k: "lassoDelete"; d: number; p: number; s: number; it: number }
  | { k: "paste"; d: number; p: number; s: number; it: number; dx: number }
  | { k: "ocr"; d: number; p: number; text: string }
  | { k: "derive"; d: number; p: number }
  | { k: "undo"; d: number; p: number }
  | { k: "redo"; d: number; p: number }
  | { k: "compact"; d: number; p: number }
  | { k: "snapshot"; d: number; p: number }
  | { k: "restore"; d: number; p: number; i: number }
  | { k: "offline"; d: number }
  | { k: "online"; d: number }
  | { k: "sync"; d: number; lose: boolean }

const d = fc.nat(2)
const p = fc.nat(1)
const i = fc.nat(50)
const word = fc.constantFrom("cell", "leaf", "root", "atp", "dna", "zygote", " ", "x")
const inkCore = [
  fc.record({ k: fc.constant("stroke" as const), d, p, x: fc.integer({ min: 0, max: 10_000 }), y: fc.integer({ min: 0, max: 15_000 }), n: fc.integer({ min: 1, max: 12 }) }),
  fc.record({ k: fc.constant("erase" as const), d, p, i }),
  fc.record({ k: fc.constant("cut" as const), d, p, i, x: fc.integer({ min: -50, max: 200 }) }),
  fc.record({ k: fc.constant("patch" as const), d, p, i, dx: fc.integer({ min: -500, max: 500 }), colour: fc.option(fc.nat(12), { nil: null }) }),
  fc.record({ k: fc.constant("item" as const), d, p, text: word, z: fc.nat(60) }),
  fc.record({ k: fc.constant("itemMove" as const), d, p, i, x: fc.nat(5000) }),
  fc.record({ k: fc.constant("itemDel" as const), d, p, i }),
  fc.record({ k: fc.constant("type" as const), d, p, i, at: fc.nat(10), text: word }),
  fc.record({ k: fc.constantFrom("undo" as const, "redo" as const), d, p }),
  fc.record({ k: fc.constant("compact" as const), d, p }),
  // R1-5..R1-8: sticky notes (move, resize, recolour, type, delete) and lasso moves, deletes and pastes.
  fc.record({ k: fc.constant("sticky" as const), d, p, text: word, colour: fc.nat(4) }),
  fc.record({ k: fc.constant("itemResize" as const), d, p, i, w: fc.integer({ min: -100, max: 6000 }), h: fc.integer({ min: 1, max: 6000 }) }),
  fc.record({ k: fc.constant("itemColour" as const), d, p, i, colour: fc.nat(4) }),
  fc.record({ k: fc.constant("lasso" as const), d, p, s: i, n: fc.nat(3), it: i, dx: fc.integer({ min: -800, max: 800 }), dy: fc.integer({ min: -800, max: 800 }), scale: fc.boolean() }),
  fc.record({ k: fc.constant("lasso" as const), d, p, s: i, n: fc.nat(3), it: i, dx: fc.integer({ min: -800, max: 800 }), dy: fc.integer({ min: -800, max: 800 }), scale: fc.boolean() }),
  fc.record({ k: fc.constant("lassoDelete" as const), d, p, s: i, it: i }),
  fc.record({ k: fc.constant("paste" as const), d, p, s: i, it: i, dx: fc.integer({ min: -800, max: 800 }) }),
]
const STICKY = ["note-sand", "note-mint", "note-lilac", "warn-tint", "danger-tint"]
const netOps = [
  fc.record({ k: fc.constantFrom("offline" as const, "online" as const), d }),
  fc.record({ k: fc.constant("sync" as const), d, lose: fc.boolean() }),
  fc.record({ k: fc.constant("sync" as const), d, lose: fc.constant(false) }),
]
const inkOpArb: fc.Arbitrary<InkOp> = fc.oneof(...inkCore, ...netOps)
const searchOpArb: fc.Arbitrary<InkOp> = fc.oneof(
  inkCore[4]!,
  inkCore[7]!,
  inkCore[6]!,
  fc.record({ k: fc.constant("ocr" as const), d, p, text: word }),
  fc.record({ k: fc.constant("derive" as const), d, p }),
  ...netOps,
)
const restoreOpArb: fc.Arbitrary<InkOp> = fc.oneof(
  inkCore[0]!,
  inkCore[0]!,
  inkCore[1]!,
  inkCore[3]!,
  inkCore[4]!,
  fc.record({ k: fc.constant("snapshot" as const), d, p }),
  fc.record({ k: fc.constant("restore" as const), d, p, i }),
  ...netOps,
)

type Setup = { userId: string; t: Tracker; devs: Dev[]; noteId: string; pageIds: string[] }

async function setup(lockedFromStart: boolean): Promise<Setup> {
  const userId = newId()
  const t = new Tracker()
  const devs = [0, 1, 2].map((n) => new Dev(`dev${n}`, userId, t))
  const owner = devs[0]!
  const { noteId, pageId } = await createNotebook(owner.store, { title: "Biology" })
  const second = await addPage(owner.store, noteId)
  if (!second.ok) throw new Error(second.message)
  await owner.sync()
  if (lockedFromStart) {
    owner.key = await lockNotebook(owner.store, (await owner.db.notes.get(noteId))!, PIN)
    await owner.sync()
  }
  for (const dv of devs.slice(1)) {
    await dv.sync()
    if (lockedFromStart) dv.key = await unlockNotebook(dv.store, (await dv.db.notes.get(noteId))!, PIN)
  }
  return { userId, t, devs, noteId, pageIds: [pageId, second.value] }
}

async function runInkOp(s: Setup, op: InkOp): Promise<void> {
  const dev = s.devs[op.d]!
  if (op.k === "offline" || op.k === "online") return void (dev.online = op.k === "online")
  if (op.k === "sync") {
    dev.loseNextResponse = op.lose
    return dev.sync()
  }
  const pageId = s.pageIds[op.p]!
  if (op.k === "compact") {
    await compactPageDoc(dev.store, pageId, { minUpdates: 1, ...((await dev.locked(s.noteId)) && dev.key ? { key: dev.key } : {}) })
    return dev.refresh()
  }
  const pg = await dev.page(s.noteId, pageId)
  if (!pg) return
  const doc = pg.open.doc
  switch (op.k) {
    case "stroke": {
      const before = [...(dev.everSeen.get(pageId) ?? [])]
      const r = addStroke(doc, penStroke(op.x, op.y, op.n))
      if (r.ok) {
        s.t.added.add(`${pageId}|${r.value}`)
        for (const x of before) s.t.seen.push([pageId, x, r.value])
      }
      break
    }
    case "erase": {
      const k = pick(liveKeys(doc), op.i)
      if (k) eraseStrokes(doc, [k])
      break
    }
    case "cut": {
      const k = pick(liveKeys(doc), op.i)
      const ck = k ? cutStroke(doc, k, { radius: 15, points: [{ x: op.x, y: 0 }, { x: op.x + 10, y: 3 }] }) : null
      if (ck) s.t.cutsAdded.add(`${pageId}|${ck}`)
      break
    }
    case "patch": {
      const k = pick(liveKeys(doc), op.i)
      if (k) patchStrokes(doc, [k], { affine: [1, 0, 0, 1, op.dx, 0], ...(op.colour !== null ? { colour: op.colour } : {}) })
      break
    }
    case "item":
      addItem(doc, { t: "text", x: 0, y: 0, w: 100, h: 20, z: String.fromCharCode(48 + op.z), text: op.text })
      break
    case "itemMove": {
      const k = pick(itemKeys(doc), op.i)
      if (k) updateItem(doc, k, { x: op.x })
      break
    }
    case "itemDel": {
      const k = pick(itemKeys(doc), op.i)
      if (k) deleteItem(doc, k)
      break
    }
    case "type": {
      const k = pick(itemKeys(doc), op.i)
      if (k) editItemText(doc, k, op.at, op.text)
      break
    }
    case "sticky":
      addItem(doc, { t: "sticky", x: 0, y: 0, w: 3000, h: 3000, z: topItemZ(doc), layer: "under", text: op.text, colour: STICKY[op.colour]!, font_pt: 16 })
      break
    case "itemResize": {
      const k = pick(itemKeys(doc), op.i)
      if (k) updateItem(doc, k, { w: op.w, h: op.h })
      break
    }
    case "itemColour": {
      const k = pick(itemKeys(doc), op.i)
      if (k) recolourSelection(doc, { strokes: [], items: [k] }, { item: STICKY[op.colour]! })
      break
    }
    case "lasso": {
      // A lasso picks a run of strokes and an item; the move (or resize) lands in one transaction.
      const strokes = liveKeys(doc)
      const start = strokes.length ? op.s % strokes.length : 0
      const sel = { strokes: strokes.slice(start, start + op.n), items: [pick(itemKeys(doc), op.it)].filter((x): x is string => Boolean(x)) }
      if (!isEmptySelection(sel)) transformSelection(doc, sel, op.scale ? [1.5, 0, 0, 1.5, op.dx, op.dy] : [1, 0, 0, 1, op.dx, op.dy], { scaleText: op.scale })
      break
    }
    case "lassoDelete": {
      const sel = { strokes: [pick(liveKeys(doc), op.s)].filter((x): x is string => Boolean(x)), items: [pick(itemKeys(doc), op.it)].filter((x): x is string => Boolean(x)) }
      deleteSelection(doc, sel)
      break
    }
    case "paste": {
      const sel = { strokes: [pick(liveKeys(doc), op.s)].filter((x): x is string => Boolean(x)), items: [pick(itemKeys(doc), op.it)].filter((x): x is string => Boolean(x)) }
      if (isEmptySelection(sel)) break
      const before = [...(dev.everSeen.get(pageId) ?? [])]
      const r = pasteClip(doc, copySelection(doc, sel), op.dx, 200)
      if (r.ok) {
        for (const key of r.value.strokes) {
          s.t.added.add(`${pageId}|${key}`)
          for (const x of before) s.t.seen.push([pageId, x, key])
        }
      }
      break
    }
    case "ocr":
      setPageOcr(doc, { v: 1, text: op.text, basis: "b", engine: "mlkit", lang: "en", at: "2026-11-28T10:00:00Z" })
      break
    case "derive":
      await refreshPageSearchText(dev.store, pageId, doc)
      break
    case "undo":
      pg.undo.undo()
      break
    case "redo":
      pg.undo.redo()
      break
    case "snapshot":
      await snapshotPage(dev.store, pageId, doc, "manual")
      break
    case "restore": {
      const v = pick(await pageVersionsFor(dev.store, pageId), op.i)
      if (v) await restorePageVersion(dev.store, pageId, doc, v)
      break
    }
  }
  await pg.open.saved()
}

/** Everyone online, several sync rounds, then every device derives search text and syncs again. */
async function settle(s: Setup): Promise<void> {
  for (const dv of s.devs) dv.online = true
  for (let round = 0; round < 3; round++) for (const dv of s.devs) await dv.sync()
  for (const dv of s.devs) {
    for (const pageId of s.pageIds) {
      const pg = await dv.page(s.noteId, pageId)
      if (!pg) continue
      await refreshPageSearchText(dv.store, pageId, pg.open.doc)
      await pg.open.saved()
    }
  }
  for (let round = 0; round < 3; round++) for (const dv of s.devs) await dv.sync()
}

async function checkInk(s: Setup): Promise<void> {
  const locked = await s.devs[0]!.locked(s.noteId)
  // A device that never synced before can rebuild everything from the server.
  const late = new Dev("late", s.userId, s.t)
  try {
    await late.sync()
    if (locked) late.key = await unlockNote((await late.db.notes.get(s.noteId))!, PIN)
    for (const pageId of s.pageIds) {
      const reference = pageRenderModel(s.t.ref(pageId))
      const models = []
      for (const dv of [...s.devs, late]) {
        expect(await dv.store.pendingCount()).toBe(0)
        const doc = await loadDoc(dv.store, pageId, locked ? dv.key : undefined)
        const model = pageRenderModel(doc)
        models.push(model)
        const pg = dv.pages.get(pageId)
        if (pg) expect(pageRenderModel(pg.open.doc)).toEqual(model) // the open editor agrees
        // Derived search text (plan 7.5): on the record while unlocked, in the encrypted meta while locked.
        const record = await dv.db.note_pages.get(pageId)
        if (locked) {
          expect(record?.search_text ?? "").toBe("")
          if (dv !== late) expect(pageMaps(doc).meta.get("search_text") ?? "").toBe(deriveSearchText(doc))
        } else {
          expect(record?.search_text ?? "").toBe(deriveSearchText(doc))
        }
      }
      for (const m of models) expect(m).toEqual(models[0]) // every device identical
      expect(models[0]).toEqual(reference) // (e) compacted equals uncompacted
      const present = new Set(models[0]!.strokes.map((x) => `${pageId}|${x.key}`))
      const presentCuts = new Set(models[0]!.strokes.flatMap((x) => x.cuts.map((c) => `${pageId}|${c.key}`)))
      for (const k of s.t.added) if (k.startsWith(pageId) && !s.t.deleted.has(k)) expect(present.has(k)).toBe(true) // (a)
      for (const k of s.t.deleted) if (k.startsWith(pageId) && !s.t.readded.has(k)) expect(present.has(k)).toBe(false) // (b)
      for (const [pg, x, y] of s.t.seen) {
        if (pg === pageId && present.has(`${pg}|${x}`) && present.has(`${pg}|${y}`)) expect(x < y).toBe(true) // (c)
      }
      for (const c of s.t.cutsAdded) {
        if (!c.startsWith(pageId)) continue
        const strokeKey = c.slice(0, c.indexOf("/"))
        if (!s.t.cutsDeleted.has(c) && present.has(strokeKey)) expect(presentCuts.has(c)).toBe(true) // (d)
        if (s.t.cutsDeleted.has(c) && !s.t.cutsReadded.has(c)) expect(presentCuts.has(c)).toBe(false)
      }
    }
  } finally {
    await late.dispose()
  }
}

async function runInk(locked: boolean, ops: InkOp[]): Promise<void> {
  const s = await setup(locked)
  try {
    for (const op of ops) await runInkOp(s, op)
    await settle(s)
    await checkInk(s)
  } finally {
    for (const dv of s.devs) await dv.dispose()
  }
}

// --- Page list operations -------------------------------------------------------------------

type PageOp =
  | { k: "add"; d: number; after: number; first: boolean }
  | { k: "move"; d: number; i: number; after: number; first: boolean }
  | { k: "delete"; d: number; i: number }
  | { k: "restore"; d: number; i: number }
  | { k: "bookmark"; d: number; i: number }
  | { k: "trashNotebook"; d: number }
  | { k: "restoreNotebook"; d: number }
  | { k: "offline"; d: number }
  | { k: "online"; d: number }
  | { k: "sync"; d: number; lose: boolean }

const pageOpArb: fc.Arbitrary<PageOp> = fc.oneof(
  fc.record({ k: fc.constant("add" as const), d, after: i, first: fc.boolean() }),
  fc.record({ k: fc.constant("move" as const), d, i, after: i, first: fc.boolean() }),
  fc.record({ k: fc.constantFrom("delete" as const, "restore" as const, "bookmark" as const), d, i }),
  fc.record({ k: fc.constantFrom("trashNotebook" as const, "restoreNotebook" as const), d }),
  ...(netOps as fc.Arbitrary<PageOp>[]),
)

async function runPages(ops: PageOp[]): Promise<void> {
  const s = await setup(false)
  const created = new Set(s.pageIds)
  try {
    for (const op of ops) {
      const dev = s.devs[op.d]!
      if (op.k === "offline" || op.k === "online") dev.online = op.k === "online"
      else if (op.k === "sync") {
        dev.loseNextResponse = op.lose
        await dev.sync()
      } else if (op.k === "trashNotebook" || op.k === "restoreNotebook") {
        const before = await listPages(dev.store, s.noteId, true)
        if (op.k === "trashNotebook") await dev.store.remove("notes", s.noteId)
        else await dev.store.restore("notes", s.noteId)
        // Trashing or restoring the notebook never touches its pages.
        expect(await listPages(dev.store, s.noteId, true)).toEqual(before)
      } else {
        const all = await listPages(dev.store, s.noteId, true)
        const live = all.filter((x) => !x.deleted_at)
        if (op.k === "add") {
          const r = await addPage(dev.store, s.noteId, { after: op.first ? null : (pick(live, op.after)?.id ?? null) })
          if (r.ok) created.add(r.value)
        } else if (op.k === "move") {
          const target = pick(live, op.i)
          if (target) await movePage(dev.store, target.id, op.first ? null : (pick(live, op.after)?.id ?? null))
        } else {
          const target = pick(all, op.i)
          if (!target) continue
          if (op.k === "delete") await deletePage(dev.store, target.id)
          else if (op.k === "restore") await restorePage(dev.store, target.id)
          else await setBookmark(dev.store, target.id, !target.bookmarked)
        }
      }
    }
    for (const dv of s.devs) dv.online = true
    for (let round = 0; round < 3; round++) for (const dv of s.devs) await dv.sync()
    const late = new Dev("late", s.userId, s.t)
    try {
      await late.sync()
      const views = []
      for (const dv of [...s.devs, late]) {
        const all = await listPages(dv.store, s.noteId, true)
        // Each page exactly once, and every page ever created is there (live or in Trash).
        expect(new Set(all.map((x) => x.id))).toEqual(created)
        expect(all).toHaveLength(created.size)
        views.push({
          order: (await listPages(dv.store, s.noteId)).map((x) => x.id),
          rows: all.map(({ _hlc: _h, ...rest }) => rest),
          note: (await dv.db.notes.get(s.noteId))?.deleted_at ?? null,
        })
      }
      for (const v of views) expect(v).toEqual(views[0])
    } finally {
      await late.dispose()
    }
  } finally {
    for (const dv of s.devs) await dv.dispose()
  }
}

// --- Locks with crash injection --------------------------------------------------------------

const LOCK_STEPS = ["key-derived", "note-locked", "page-encrypted", "page-blanked", "versions-blanked", "thumbnails-deleted"] as const

type LockOp =
  | { k: "secret"; d: number; p: number }
  | { k: "title"; d: number; p: number }
  | { k: "derive"; d: number; p: number }
  | { k: "stroke"; d: number; p: number }
  | { k: "thumb"; d: number; p: number }
  | { k: "lock"; d: number; crashAt: number }
  | { k: "unlock"; d: number }
  | { k: "offline"; d: number }
  | { k: "online"; d: number }
  | { k: "sync"; d: number; lose: boolean }

const lockOpArb: fc.Arbitrary<LockOp> = fc.oneof(
  fc.record({ k: fc.constantFrom("secret" as const, "title" as const, "derive" as const, "stroke" as const, "thumb" as const), d, p }),
  fc.record({ k: fc.constant("lock" as const), d, crashAt: fc.nat(LOCK_STEPS.length) }),
  fc.record({ k: fc.constant("unlock" as const), d }),
  ...(netOps as fc.Arbitrary<LockOp>[]),
)

async function runLocks(ops: LockOp[]): Promise<void> {
  const s = await setup(false)
  let secretN = 0
  const secrets: string[] = []
  const secret = () => {
    const v = `zq${s.userId.slice(-6)}${secretN++}x`
    secrets.push(v)
    return v
  }
  /**
   * Lock and the unlock sweep run only on an online device, right between a sync and a push.
   * That excludes the known lost-edit window (docs/security.md): a snapshot replaces every server
   * update of the page, so an edit another device pushed after this device's last pull would be
   * dropped. In this sequential simulation nothing can land between the pull and the push.
   */
  const lockSafely = async (dev: Dev, crashAt: number) => {
    await dev.sync()
    const note = (await dev.db.notes.get(s.noteId))!
    if (note.locked) return
    const step = LOCK_STEPS[crashAt]
    const probe = (name: string) => {
      if (step && name.startsWith(step)) throw new Error("crash")
    }
    try {
      dev.key = await lockNotebook(dev.store, note, PIN, probe)
    } catch (e) {
      if ((e as Error).message !== "crash") throw e
    }
    await dev.sync()
  }
  const unlockSafely = async (dev: Dev) => {
    await dev.sync()
    const note = (await dev.db.notes.get(s.noteId))!
    if (!note.locked) return
    dev.key = await unlockNotebook(dev.store, note, PIN)
    await dev.sync()
  }
  try {
    for (const op of ops) {
      const dev = s.devs[op.d]!
      if (op.k === "offline" || op.k === "online") dev.online = op.k === "online"
      else if (op.k === "sync") {
        dev.loseNextResponse = op.lose
        await dev.sync()
      } else if (op.k === "lock") {
        if (dev.online) await lockSafely(dev, op.crashAt)
      } else if (op.k === "unlock") {
        if (dev.online) await unlockSafely(dev)
      } else {
        const pageId = s.pageIds[op.p]!
        if (op.k === "thumb") {
          await writePageCache(dev.store, { page_id: pageId, state_hash: "h", thumb: new TextEncoder().encode(secret()), updated_at: 1 })
          continue
        }
        const pg = await dev.page(s.noteId, pageId)
        if (!pg) continue
        if (op.k === "secret") addItem(pg.open.doc, { t: "text", x: 0, y: 0, w: 1, h: 1, z: "V", text: secret() })
        else if (op.k === "stroke") addStroke(pg.open.doc, penStroke(secretN * 10, 0))
        else if (op.k === "title") await setPageTitle(dev.store, pageId, secret(), pg.open.doc)
        else await refreshPageSearchText(dev.store, pageId, pg.open.doc)
        await pg.open.saved()
      }
    }
    // Final: everyone online and synced; the notebook is locked (if no lock op finished, the owner
    // locks now); then every device unlocks once (its sweep), between syncs.
    for (const dv of s.devs) dv.online = true
    for (const dv of s.devs) await dv.sync()
    if (!(await s.devs[0]!.locked(s.noteId))) await lockSafely(s.devs[0]!, LOCK_STEPS.length)
    for (const dv of s.devs) await unlockSafely(dv)
    for (let round = 0; round < 2; round++) for (const dv of s.devs) await dv.sync()

    // The server holds only ciphertext for the pages, and no secret anywhere.
    let since = 0
    const docs: { noteId: string; update: string }[] = []
    const records: unknown[] = []
    for (;;) {
      const page = await pull(sql, s.userId, since, 1000)
      docs.push(...page.docs)
      records.push(...page.changes)
      since = page.cursor
      if (!page.hasMore) break
    }
    for (const doc of docs) if (s.pageIds.includes(doc.noteId)) expect(isEncrypted(base64ToBytes(doc.update))).toBe(true)
    const serverText = JSON.stringify(records) + docs.map((x) => new TextDecoder("utf-8", { fatal: false }).decode(base64ToBytes(x.update))).join("")
    for (const v of secrets) expect(serverText.includes(v)).toBe(false)
    for (const r of records as { table: string; data: Record<string, unknown> }[]) {
      if (r.table === "note_pages") expect([r.data.title ?? "", r.data.search_text ?? ""]).toEqual(["", ""])
    }
    // No thumbnails on any device; every device holds the same pages.
    for (const dv of s.devs) expect(await dv.db.page_cache.count()).toBe(0)
    for (const pageId of s.pageIds) {
      const models = []
      for (const dv of s.devs) models.push(pageRenderModel(await loadDoc(dv.store, pageId, dv.key)))
      for (const m of models) expect(m).toEqual(models[0])
    }
  } finally {
    for (const dv of s.devs) await dv.dispose()
  }
}

describe("notebook gate (section 10a)", () => {
  const opts = { numRuns: RUNS }
  const timeout = 6 * 3_600_000

  it(`ink converges across three devices, unlocked (${RUNS} runs)`, async () => {
    await fc.assert(fc.asyncProperty(fc.array(inkOpArb, { minLength: 4, maxLength: 30 }), (ops) => runInk(false, ops)), opts)
  }, timeout)

  it(`ink converges across three devices, locked (${RUNS} runs)`, async () => {
    await fc.assert(fc.asyncProperty(fc.array(inkOpArb, { minLength: 4, maxLength: 30 }), (ops) => runInk(true, ops)), opts)
  }, timeout)

  it(`derived search text converges (${RUNS} runs)`, async () => {
    await fc.assert(fc.asyncProperty(fc.boolean(), fc.array(searchOpArb, { minLength: 4, maxLength: 25 }), (locked, ops) => runInk(locked, ops)), opts)
  }, timeout)

  it(`page version restore concurrent with offline edits converges; offline strokes survive (${RUNS} runs)`, async () => {
    await fc.assert(fc.asyncProperty(fc.array(restoreOpArb, { minLength: 4, maxLength: 30 }), (ops) => runInk(false, ops)), opts)
  }, timeout)

  it(`the page list converges through records (${RUNS} runs)`, async () => {
    await fc.assert(fc.asyncProperty(fc.array(pageOpArb, { minLength: 4, maxLength: 30 }), runPages), opts)
  }, timeout)

  it(`locks with crashes injected leave only ciphertext after the unlock sweep (${RUNS} runs)`, async () => {
    await fc.assert(fc.asyncProperty(fc.array(lockOpArb, { minLength: 4, maxLength: 25 }), runLocks), opts)
  }, timeout)
})

describe("notebook retry and clock skew", () => {
  it("a retried push of page records and page docs applies once", async () => {
    const userId = newId()
    const noteId = newId()
    const pageId = newId()
    const now = new Date().toISOString()
    const hlc = serializeHlc({ wall: Date.now(), counter: 0, deviceId: "devA" })
    const m = (table: string, recordId: string, fields: Record<string, unknown>) => ({ id: newId(), table, recordId, op: "upsert", hlc, fields }) as Mutation
    const doc = new Y.Doc()
    addStroke(doc, penStroke(1, 2))
    const batch = {
      deviceId: "devA",
      mutations: [
        m("notes", noteId, { created_at: now, updated_at: now, title: "B", pinned: false, favourite: false, locked: false, kind: "notebook" }),
        m("note_pages", pageId, { created_at: now, updated_at: now, note_id: noteId, rank: "V", paper: "lined", bookmarked: false }),
      ],
      docUpdates: [{ id: newId(), noteId: pageId, update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64") }],
    }
    const first = await applyPush(sql, userId, batch)
    const again = await applyPush(sql, userId, batch)
    if (!first.ok || !again.ok) throw new Error("push failed")
    expect(first.response.applied).toHaveLength(3)
    expect(again.response.applied).toEqual([])
    expect(again.response.duplicates).toHaveLength(3)
    expect(again.response.serverVersion).toBe(first.response.serverVersion)
    const feed = await pull(sql, userId, 0, 1000)
    expect(feed.docs).toHaveLength(1)
    expect(feed.changes).toHaveLength(2)
  })

  it("a device clock 10 minutes fast does not permanently win a page move against a later real one", async () => {
    const userId = newId()
    const t = new Tracker()
    const fast = new Dev("fast", userId, t, 10 * 60_000)
    const honest = new Dev("honest", userId, t)
    try {
      const { noteId, pageId: p1 } = await createNotebook(fast.store)
      const p2 = await addPage(fast.store, noteId)
      const p3 = await addPage(fast.store, noteId)
      if (!p2.ok || !p3.ok) throw new Error("addPage failed")
      await movePage(fast.store, p1, p3.value) // fast: p2 p3 p1
      await fast.sync()
      await honest.sync() // honest sees the fast stamps and moves its clock past them
      await movePage(honest.store, p1, null) // later real move: p1 p2 p3
      await honest.sync()
      await fast.sync()
      const order = [p1, p2.value, p3.value]
      expect((await listPages(fast.store, noteId)).map((x) => x.id)).toEqual(order)
      expect((await listPages(honest.store, noteId)).map((x) => x.id)).toEqual(order)
    } finally {
      await fast.dispose()
      await honest.dispose()
    }
  })
})
