import type { CanvasPointer, PointerKind } from "@personal/client"

/**
 * Turns react-native-gesture-handler touch events into the shared canvas controller's pointers.
 * A manual gesture reports every finger and pen by id (so pinch and palm rejection work as on the
 * web); a pan gesture beside it reports a stylus's pressure, which the next samples use.
 */

/** RNGH's PointerType: TOUCH 0, STYLUS 1, MOUSE 2, KEY 3, OTHER 4. */
export function pointerKind(pointerType: number): PointerKind {
  return pointerType === 1 ? "pen" : pointerType === 2 ? "mouse" : "touch"
}

export type TouchPoint = { id: number; x: number; y: number }
export type TouchEventLike = { pointerType: number; changedTouches: readonly TouchPoint[]; allTouches: readonly TouchPoint[] }
export type PointerSink = { down: (p: CanvasPointer) => void; move: (p: CanvasPointer) => void; up: (p: CanvasPointer, cancelled?: boolean) => void }

export class TouchInput {
  /** The last stylus pressure reported (0..1); fingers and mice report none. */
  private pressure = 0.5
  /** The kind of each pointer, from its down event (move events carry the first pointer's kind). */
  private kinds = new Map<number, PointerKind>()

  constructor(
    private readonly sink: PointerSink,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** From the pan gesture's stylusData. */
  stylusPressure(p: number | undefined): void {
    if (typeof p === "number" && Number.isFinite(p) && p > 0) this.pressure = Math.min(1, p)
  }

  private pointer(t: TouchPoint, kind: PointerKind): CanvasPointer {
    return { id: t.id, x: t.x, y: t.y, type: kind, pressure: kind === "pen" ? this.pressure : 0.5, time: this.now() }
  }

  down(e: TouchEventLike): void {
    const kind = pointerKind(e.pointerType)
    for (const t of e.changedTouches) {
      if (kind !== "pen") this.pressure = 0.5
      this.kinds.set(t.id, kind)
      this.sink.down(this.pointer(t, kind))
    }
  }

  move(e: TouchEventLike): void {
    for (const t of e.allTouches) {
      const kind = this.kinds.get(t.id)
      if (kind) this.sink.move(this.pointer(t, kind))
    }
  }

  up(e: TouchEventLike, cancelled = false): void {
    for (const t of e.changedTouches) {
      const kind = this.kinds.get(t.id)
      if (!kind) continue
      this.kinds.delete(t.id)
      this.sink.up(this.pointer(t, kind), cancelled)
    }
  }

  /** The gesture ended for good (e.g. the view went away): release every pointer still down. */
  cancelAll(): void {
    for (const [id, kind] of this.kinds) this.sink.up({ id, x: 0, y: 0, type: kind, pressure: 0, time: this.now() }, true)
    this.kinds.clear()
  }
}
