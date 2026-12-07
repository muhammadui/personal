/**
 * Which backups to keep (R0-4, docs/backup.md "How long backups are kept"):
 *   - every daily backup from the last 30 days;
 *   - the last backup of each month, for the last 12 months;
 *   - and always the newest backup, however old.
 * Everything else is deleted. Backups are releases tagged `backup-YYYY-MM-DD` (UTC).
 *
 * Plain TypeScript with no imports, so the backup workflow runs it with Node's type stripping
 * and no install: `node apps/api/scripts/backup/retention.ts <today> < tags.txt` prints the
 * tags to delete, one per line.
 */

export const KEEP_DAILY_DAYS = 30
export const KEEP_MONTHLY_MONTHS = 12
const TAG = /^backup-(\d{4})-(\d{2})-(\d{2})$/

/** Day number (days since 1970-01-01 UTC) of a backup tag, or null if it is not one. */
function dayOf(tag: string): number | null {
  const m = TAG.exec(tag)
  if (!m) return null
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const d = new Date(ms)
  // Reject dates like 2026-02-31.
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return null
  return ms / 86_400_000
}

/** The tags to delete. Tags that are not backups are never touched. `today` is YYYY-MM-DD (UTC). */
export function backupsToDelete(tags: readonly string[], today: string): string[] {
  const todayDay = dayOf(`backup-${today}`)
  if (todayDay === null) throw new Error(`Not a date: ${today}`)
  const [ty, tm] = today.split("-").map(Number) as [number, number]
  const backups = tags.map((tag) => ({ tag, day: dayOf(tag) })).filter((b): b is { tag: string; day: number } => b.day !== null)

  const keep = new Set<string>()
  // The newest backup of each of the last 12 months (this month included).
  const newestByMonth = new Map<string, { tag: string; day: number }>()
  for (const b of backups) {
    const month = b.tag.slice("backup-".length, "backup-YYYY-MM".length)
    const best = newestByMonth.get(month)
    if (!best || b.day > best.day) newestByMonth.set(month, b)
  }
  for (const [month, b] of newestByMonth) {
    const [y, m] = month.split("-").map(Number) as [number, number]
    const monthsAgo = (ty - y) * 12 + (tm - m)
    if (monthsAgo >= 0 && monthsAgo < KEEP_MONTHLY_MONTHS) keep.add(b.tag)
  }
  const newest = backups.reduce<{ tag: string; day: number } | null>((best, b) => (!best || b.day > best.day ? b : best), null)
  if (newest) keep.add(newest.tag)
  for (const b of backups) {
    // Last 30 days, and anything dated in the future (a clock problem is no reason to delete).
    if (todayDay - b.day < KEEP_DAILY_DAYS) keep.add(b.tag)
  }
  return backups.filter((b) => !keep.has(b.tag)).map((b) => b.tag).sort()
}

const isMain = typeof process !== "undefined" && process.argv[1] !== undefined && import.meta.url === new URL(`file://${process.argv[1]}`).href
if (isMain) {
  const today = process.argv[2] ?? new Date().toISOString().slice(0, 10)
  let input = ""
  process.stdin.setEncoding("utf8")
  process.stdin.on("data", (chunk: string) => (input += chunk))
  process.stdin.on("end", () => {
    const tags = input.split(/\s+/).filter(Boolean)
    for (const tag of backupsToDelete(tags, today)) console.log(tag)
  })
}
