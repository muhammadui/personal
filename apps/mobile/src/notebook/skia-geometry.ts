import type { Ring, Shape, View } from "@personal/client"

/**
 * Pure helpers between the shared ink geometry and Skia, kept free of native code so they have
 * unit tests: shapes as SVG path data (one JSI call per stroke instead of one per point), the
 * view as a transform, and hairline widths.
 */

const f = (n: number) => String(Math.round(n * 100) / 100)

function ringPath(ring: Ring, out: string[]): void {
  if (ring.length < 3) return
  out.push(`M${f(ring[0]![0])} ${f(ring[0]![1])}`)
  for (let i = 1; i < ring.length; i++) out.push(`L${f(ring[i]![0])} ${f(ring[i]![1])}`)
  out.push("Z")
}

/** SVG path data for a shape (outline minus cuts), in units; filled with the nonzero rule as on the web. */
export function shapeSvg(shape: Shape): string {
  const out: string[] = []
  for (const poly of shape) for (const ring of poly) ringPath(ring, out)
  return out.join("")
}

/** SVG path data for loose outline rings (the stroke being drawn). */
export function ringsSvg(rings: readonly Ring[]): string {
  const out: string[] = []
  for (const ring of rings) ringPath(ring, out)
  return out.join("")
}

/** The view as an RN Skia transform: screen = (point − view origin) × zoom. */
export function viewTransform(view: View): [{ translateX: number }, { translateY: number }, { scale: number }] {
  return [{ translateX: -view.x * view.zoom }, { translateY: -view.y * view.zoom }, { scale: view.zoom }]
}

/** A paper line width in points: one device pixel at this zoom, never thinner than half a point (as on the web). */
export function hairlinePt(zoom: number, pixelRatio: number): number {
  return Math.max(0.5, 1 / Math.max(0.0001, zoom * pixelRatio))
}

/** The rectangle of the page (in points) that is on screen. */
export function visibleRect(view: View, size: { w: number; h: number }): { x: number; y: number; w: number; h: number } {
  return { x: view.x, y: view.y, w: size.w / view.zoom, h: size.h / view.zoom }
}
