import type { Stored } from "@personal/client"
import { useRouter } from "expo-router"
import { useLists, useReminderTargets, useTaskTags, useUnsyncedIds } from "../data/screen-hooks"
import { FadeIn } from "../ui/fade-in"
import { List } from "../ui/list"
import { TaskRow } from "./task-row"

type Props = {
  tasks: Stored<"tasks">[]
  now: Date
  timeZone: string
  /** Show each task's list in its meta line. */
  showList?: boolean
  warn?: boolean
  testID?: string
}

/** `.list` of task rows with reminder, list, tag and "Not synced" markers. Tapping a row opens the task. */
export function TaskList({ tasks, now, timeZone, showList = false, warn = false, testID }: Props) {
  const router = useRouter()
  const reminders = useReminderTargets()
  const unsynced = useUnsyncedIds()
  const tags = useTaskTags()
  const { lists } = useLists()
  const inbox = lists.find((l) => l.is_inbox)
  const byId = new Map(lists.map((l) => [l.id, l]))
  return (
    <List warn={warn} testID={testID}>
      {tasks.map((task, i) => {
        const list = showList ? (task.list_id ? byId.get(task.list_id) : inbox) : undefined
        return (
          <FadeIn key={task.id} index={i}>
            <TaskRow
              task={task}
              onOpen={(id) => router.push(`/task/${id}`)}
              ctx={{
                now,
                timeZone,
                reminderAt: reminders.get(task.id),
                unsynced: unsynced.has(task.id),
                tags: tags.get(task.id)?.map((tag) => tag.name),
                list: list ? { name: list.name, colour: list.colour, inbox: list.is_inbox } : undefined,
              }}
            />
          </FadeIn>
        )
      })}
    </List>
  )
}
