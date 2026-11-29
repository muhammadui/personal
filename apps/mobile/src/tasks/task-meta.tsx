import { dayDiff, dueLabel, isOverdue, repeatShort, timeLabel, type Stored } from "@personal/client"
import { Bell, Clock, CloudOff, Flag, Repeat } from "lucide-react-native"
import type { ReactNode } from "react"
import { Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"
import { ListDot } from "../ui/list-dot"

export type TaskMetaContext = {
  now: Date
  timeZone: string
  reminderAt?: string | undefined
  list?: { name: string; colour: string | null | undefined; inbox: boolean } | undefined
  unsynced?: boolean
  /** Tag names, shown as "#name". */
  tags?: string[] | undefined
}

/** The meta line of a task row (`.task-meta`): due, reminder, list, repeat, tags, flag, unsynced. Same rules as the web row. */
export function TaskMeta({ task, ctx }: { task: Stored<"tasks">; ctx: TaskMetaContext }) {
  const t = useTheme()
  const { now, timeZone } = ctx
  const done = task.status === "done"
  const overdue = !done && task.due_at ? isOverdue(task.due_at, task.due_has_time, now, timeZone) : false
  const sameDay = task.due_at ? dayDiff(new Date(task.due_at), now, timeZone) === 0 : false
  const items: ReactNode[] = []
  const item = (key: string, text: string, tone: "muted" | "warn" | "accent" = "muted", icon?: (c: string) => ReactNode) => {
    const color = tone === "warn" ? t.color.warn : tone === "accent" ? t.color.textAccent : t.color.inkMuted
    items.push(
      <View key={key} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        {icon?.(color)}
        <Text style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color }}>{text}</Text>
      </View>,
    )
  }
  const I = { size: 13, strokeWidth: 2 } as const

  if (task.due_at) {
    if (overdue) item("due", dueLabel(task.due_at, task.due_has_time, now, timeZone), "warn")
    else if (sameDay && task.due_has_time) item("due", timeLabel(task.due_at, timeZone), "muted", (c) => <Clock {...I} color={c} />)
    else if (!sameDay) item("due", dueLabel(task.due_at, task.due_has_time, now, timeZone))
  }
  if (ctx.reminderAt && !done) item("rem", timeLabel(ctx.reminderAt, timeZone), "accent", (c) => <Bell {...I} color={c} />)
  if (ctx.list) {
    const list = ctx.list
    items.push(
      <View key="list" style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <ListDot colour={list.colour} inbox={list.inbox} />
        <Text style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.inkMuted }}>{list.name}</Text>
      </View>,
    )
  }
  if (task.recurrence_rule) item("rep", repeatShort(task.recurrence_rule), "muted", (c) => <Repeat {...I} color={c} />)
  for (const name of ctx.tags ?? []) item(`tag-${name}`, `#${name}`, "accent")
  if (task.flagged && !done) item("flag", "Flagged", "accent", (c) => <Flag {...I} color={c} />)
  if (ctx.unsynced) item("sync", "Not synced", "warn", (c) => <CloudOff {...I} color={c} />)

  if (items.length === 0) return null
  return <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 4 }}>{items}</View>
}
