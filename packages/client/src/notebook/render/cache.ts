import { inkColourToken, IDENTITY, type Affine, type InkColourToken } from "@personal/core"
import type { RenderStroke } from "../page-doc"
import { outlineOptions, shapeBounds, strokeOutlines, subtractCuts, transformShape, type Bounds, type Ring, type Shape } from "./outline"

/**
 * Per-stroke geometry cache for a page renderer. A stroke's bytes never change under its key,
 * so its outline is computed once; the outline minus its cuts is recomputed only when its set
 * of cuts changes; a move or resize (patch) only re-transforms. `prune` forgets erased strokes.
 */

export type StrokeLook = {
  /** Palette token (resolved to a design-token colour by the renderer), unless `rgba` is set. */
  colour: InkColourToken
  rgba: readonly [number, number, number, number] | null
  /** 0..1. */
  opacity: number
  /** Highlighter: multiply blending. */
  multiply: boolean
}

export type CachedStroke = {
  key: string
  /** In page units, patch applied. Fill with the nonzero rule. */
  shape: Shape
  bounds: Bounds
  look: StrokeLook
  /** True when at least one cut is subtracted. */
  cut: boolean
  /** Changes whenever `shape` or `look` changes, so platform caches (Path2D) can key on it. */
  version: number
}

type Entry = {
  widthScale: number
  outline: Ring[]
  cutSig: string
  local: Shape
  cut: boolean
  affineSig: string
  result: CachedStroke
}

const affineSig = (m: Affine) => m.join(",")

export function strokeLook(rs: RenderStroke): StrokeLook {
  const colour = inkColourToken(rs.patch?.colour ?? rs.stroke.colour)
  return {
    colour,
    rgba: rs.patch?.colour !== undefined && rs.patch?.colour !== null ? null : (rs.stroke.rgba ?? null),
    opacity: Math.max(0, Math.min(1, rs.stroke.opacity / 255)),
    multiply: outlineOptions(rs.stroke).multiply,
  }
}

export class ShapeCache {
  private entries = new Map<string, Entry>()
  private nextVersion = 1
  /** Counters for tests and the timing overlay. */
  readonly stats = { outlines: 0, cuts: 0, transforms: 0, hits: 0 }

  get size(): number {
    return this.entries.size
  }

  /** Geometry for one stroke of the render model, computing only what changed. */
  get(rs: RenderStroke): CachedStroke {
    const widthScale = rs.patch?.widthScale ?? 1
    const affine = rs.patch?.affine ?? IDENTITY
    const cutSig = rs.cuts.map((c) => c.key).join("|")
    const aSig = affineSig(affine)
    const look = strokeLook(rs)
    let e = this.entries.get(rs.key)

    if (!e || e.widthScale !== widthScale) {
      this.stats.outlines++
      const outline = strokeOutlines(rs.stroke, widthScale)
      e = { widthScale, outline, cutSig: "\u0000", local: [], cut: false, affineSig: "\u0000", result: undefined as unknown as CachedStroke }
      this.entries.set(rs.key, e)
    }
    let changed = false
    if (e.cutSig !== cutSig) {
      this.stats.cuts++
      const sub = subtractCuts(
        e.outline,
        rs.cuts.map((c) => c.cut),
      )
      e.local = sub ?? e.outline.map((r) => [r])
      e.cut = sub !== null
      e.cutSig = cutSig
      e.affineSig = "\u0000"
      changed = true
    }
    if (e.affineSig !== aSig) {
      this.stats.transforms++
      const shape = transformShape(e.local, affine)
      e.affineSig = aSig
      e.result = { key: rs.key, shape, bounds: shapeBounds(shape), look, cut: e.cut, version: this.nextVersion++ }
      changed = true
    }
    if (!changed) {
      if (!sameLook(e.result.look, look)) e.result = { ...e.result, look, version: this.nextVersion++ }
      else this.stats.hits++
    } else if (!sameLook(e.result.look, look)) {
      e.result = { ...e.result, look }
    }
    return e.result
  }

  /** Forget strokes that are no longer on the page. */
  prune(liveKeys: Iterable<string>): void {
    const live = new Set(liveKeys)
    for (const k of this.entries.keys()) if (!live.has(k)) this.entries.delete(k)
  }

  clear(): void {
    this.entries.clear()
  }
}

function sameLook(a: StrokeLook, b: StrokeLook): boolean {
  return a.colour === b.colour && a.opacity === b.opacity && a.multiply === b.multiply && (a.rgba ?? []).join() === (b.rgba ?? []).join()
}
