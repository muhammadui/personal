import { completeTask, isOverdue, moveTaskToToday, reopenTask, type Stored } from "@personal/client"
import { useEffect, useRef, useState } from "react"
import { Animated, Pressable, Text, View } from "react-native"
import { useSession } from "../session/session-provider"
import { dur, ease, useReducedMotion } from "../theme/motion"
import { useTheme } from "../theme/use-theme"
import { Badge } from "../ui/badge"
import { Button } from "../ui/button"
import { Checkbox } from "../ui/checkbox"
import { haptic } from "../ui/haptics"
import { useToast } from "../ui/toast-provider"
import { TaskMeta, type TaskMetaContext } from "./task-meta"

type Props = { task: Stored<"tasks">; ctx: TaskMetaContext; onOpen: (id: string) => void }

const TICK_MS = 700

/**
 * One task row (`.task`). Completing follows motion.md: the box pops, a strike line grows across
 * the title while it fades to ink-faint, after 700ms the row collapses (height + opacity, slow),
 * the task is saved as done and an Undo toast shows for 5s. Ticking again before then cancels.
 */
export function TaskRow({ task, ctx, onOpen }: Props) {
  const t = useTheme()
  const { store } = useSession()
  const { showToast } = useToast()
  const reduced = useReducedMotion()
  const [phase, setPhase] = useState<"idle" | "ticked" | "leaving">("idle")
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const strike = useRef(new Animated.Value(task.status === "done" ? 1 : 0)).current
  const collapse = useRef(new Animated.Value(1)).current
  const [height, setHeight] = useState<number | null>(null)
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const done = task.status === "done"
  const shownDone = done || phase !== "idle"
  const overdue = !done && task.due_at ? isOverdue(task.due_at, task.due_has_time, ctx.now, ctx.timeZone) : false

  useEffect(() => {
    if (reduced) strike.setValue(shownDone ? 1 : 0)
    else Animated.timing(strike, { toValue: shownDone ? 1 : 0, duration: dur.slow, easing: ease.standard, useNativeDriver: true }).start()
  }, [shownDone, reduced, strike])

  const finish = () => {
    setPhase("leaving")
    const save = () =>
      void completeTask(store, task, ctx.timeZone)
        .then(() => showToast({ message: "Task completed", actionLabel: "Undo", onAction: () => void reopenTask(store, task) }))
        .catch((e: unknown) => {
          console.error("Could not complete task", e)
          collapse.setValue(1)
          setPhase("idle")
        })
    if (reduced) return save()
    Animated.timing(collapse, { toValue: 0, duration: dur.slow, easing: ease.exit, useNativeDriver: false }).start(save)
  }

  const toggle = () => {
    if (done) {
      void reopenTask(store, task)
      return
    }
    if (phase !== "idle") {
      if (timer.current) clearTimeout(timer.current)
      setPhase("idle")
      return
    }
    haptic("success")
    setPhase("ticked")
    timer.current = setTimeout(finish, TICK_MS)
  }

  const leaving = phase === "leaving"
  return (
    <Animated.View
      onLayout={(e) => {
        if (!leaving) setHeight(e.nativeEvent.layout.height)
      }}
      style={leaving && height !== null ? { height: collapse.interpolate({ inputRange: [0, 1], outputRange: [0, height] }), opacity: collapse, overflow: "hidden" } : null}
    >
      <View style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, paddingHorizontal: 12 }}>
        <Checkbox checked={shownDone} warn={overdue} label={done ? `Mark "${task.title}" not done` : `Mark "${task.title}" done`} onToggle={toggle} />
        <Pressable accessibilityRole="button" accessibilityLabel={`Open "${task.title || "Untitled"}"`} onPress={() => onOpen(task.id)} style={{ flex: 1, minWidth: 0, gap: 3, paddingVertical: 4 }}>
          <View style={{ alignSelf: "flex-start" }}>
            <Text style={{ fontFamily: t.type.meta.fontFamily, fontSize: 15, lineHeight: 22, color: shownDone ? t.color.inkFaint : t.color.ink }}>{task.title || "Untitled"}</Text>
            <Animated.View
              pointerEvents="none"
              style={{ position: "absolute", left: 0, right: 0, top: "52%", height: 1.5, backgroundColor: t.color.inkFaint, transformOrigin: "left", transform: [{ scaleX: strike }] }}
            />
          </View>
          <TaskMeta task={task} ctx={ctx} />
        </Pressable>
        {overdue ? (
          <Button label="Move to today" size="sm" variant="secondary" onPress={() => void moveTaskToToday(store, task, ctx.now, ctx.timeZone)} />
        ) : task.priority === "high" ? (
          <Badge tone="warn">HIGH</Badge>
        ) : task.priority === "medium" ? (
          <Badge tone="accent">MEDIUM</Badge>
        ) : null}
      </View>
    </Animated.View>
  )
}
