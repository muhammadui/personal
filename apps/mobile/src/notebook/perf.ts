/**
 * Timings for the notebook performance budget (docs/plans/notebooks-data-model.md section 11),
 * written to the log as one line per measurement ("[notebook-perf] first-paint 84.2ms strokes=2000"),
 * readable with `adb logcat -s ReactNativeJS`. Nothing is stored or sent anywhere.
 */

export const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now())

export function perfLog(name: string, ms: number, extra: Record<string, string | number> = {}): void {
  const rest = Object.entries(extra)
    .map(([k, v]) => ` ${k}=${v}`)
    .join("")
  console.log(`[notebook-perf] ${name} ${ms.toFixed(1)}ms${rest}`)
}

/** When the person asked for another page (a tap in the page strip), to time the flip. */
export const flip = { startedAt: 0 }

/** Pen-up to saved, per stroke: summarised when the page closes, so drawing never waits on the log. */
export class SaveTimes {
  private values: number[] = []
  add(ms: number): void {
    this.values.push(ms)
  }
  summary(): { n: number; median: number; max: number } | null {
    if (!this.values.length) return null
    const s = [...this.values].sort((a, b) => a - b)
    return { n: s.length, median: s[Math.floor(s.length / 2)]!, max: s[s.length - 1]! }
  }
}
