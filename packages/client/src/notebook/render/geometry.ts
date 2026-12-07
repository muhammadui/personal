import type * as Y from "yjs"
import { pageRenderModel, type PageRenderModel } from "../page-doc"
import { ShapeCache, type CachedStroke } from "./cache"

/**
 * The geometry of one open page doc, for any renderer: its render model (decoded again only
 * after the doc changed) and every stroke's cached shape. `version` goes up whenever the model
 * is decoded again, so a renderer can tell when to redraw.
 */
export class PageGeometry {
  readonly cache = new ShapeCache()
  private model: PageRenderModel | null = null
  private shapesOf: { model: PageRenderModel; shapes: CachedStroke[] } | null = null
  /** Set by the doc's update listener (see geometryFor). */
  dirty = true
  version = 0
  /** Called with the live stroke keys after a prune, so platform caches (paths) can drop the rest. */
  onPrune: ((live: ReadonlySet<string>) => void) | null = null

  modelOf(doc: Y.Doc): PageRenderModel {
    if (this.dirty || !this.model) {
      this.model = pageRenderModel(doc)
      this.dirty = false
      this.version++
    }
    return this.model
  }

  /** Cached geometry for every stroke of the model, in z-order. */
  shapes(model: PageRenderModel): CachedStroke[] {
    if (this.shapesOf?.model === model) return this.shapesOf.shapes
    const out = model.strokes.map((rs) => this.cache.get(rs))
    const live = new Set(out.map((s) => s.key))
    this.cache.prune(live)
    this.onPrune?.(live)
    this.shapesOf = { model, shapes: out }
    return out
  }
}

const geometries = new WeakMap<Y.Doc, PageGeometry>()

/** One geometry cache per open page doc, kept while the doc is open, so flipping back to a page does not recompute its outlines. */
export function geometryFor(doc: Y.Doc): PageGeometry {
  let g = geometries.get(doc)
  if (!g) {
    const made = new PageGeometry()
    doc.on("update", () => {
      made.dirty = true
    })
    geometries.set(doc, made)
    g = made
  }
  return g
}
