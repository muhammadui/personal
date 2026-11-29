import { dueLabel, recordsForHits, relativeTime, type HitRecords, type SearchHit } from "@personal/client"
import { useRouter } from "expo-router"
import { BellRing, CircleCheck, FileText, ListTodo, Lock, Search, Settings, SquareCheck, Trash2 } from "lucide-react-native"
import { useDeferredValue, useState, type ReactNode } from "react"
import { Pressable, Text, View } from "react-native"
import { useNow, useTimeZone } from "../data/screen-hooks"
import { useLiveQuery } from "../data/use-live-query"
import { useSearch } from "../data/use-search"
import { useSession } from "../session/session-provider"
import { useTheme } from "../theme/use-theme"
import { Chip } from "../ui/chip"
import { EmptyState } from "../ui/empty-state"
import { FadeIn } from "../ui/fade-in"
import { Highlighted } from "../ui/highlighted"
import { List } from "../ui/list"
import { RowButton } from "../ui/row-button"
import { Screen } from "../ui/screen"
import { SearchBox } from "../ui/search-box"
import { SectionLabel } from "../ui/section-label"

type Filter = "all" | "notes" | "tasks"
const EMPTY: HitRecords = { notes: new Map(), tasks: new Map() }
const I = { size: 20, strokeWidth: 2 } as const

/** PhoneSearch: offline full-text search over notes, tasks and tags with the shared index, All / Notes / Tasks chips. */
export function SearchScreen() {
  const t = useTheme()
  const router = useRouter()
  const { store } = useSession()
  const timeZone = useTimeZone()
  const now = useNow()
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const q = useDeferredValue(query.trim())
  const { hits } = useSearch(q)
  const notes = hits.filter((h) => h.kind === "note").slice(0, 30)
  const tasks = hits.filter((h) => h.kind === "task").slice(0, 30)
  const shown = [...notes, ...tasks]
  const key = shown.map((h) => h.id).join(",")
  const records = useLiveQuery(() => recordsForHits(store.db, shown), [store, key], EMPTY)
  const total = notes.length + tasks.length

  const hitRow = (h: SearchHit, i: number, tile: ReactNode, navy: boolean, meta: string, snippet: string | null, onPress: () => void) => (
    <FadeIn key={h.id} index={i}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${h.title || "Untitled"}. ${meta}`}
        onPress={onPress}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 10, paddingHorizontal: 12, minHeight: 56, backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
      >
        <View style={{ width: 32, height: 32, marginTop: 2, borderRadius: t.radius.md, backgroundColor: navy ? t.color.brandNavy : t.color.surfaceSunken, alignItems: "center", justifyContent: "center" }}>{tile}</View>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Highlighted text={h.title || "Untitled"} query={q} style={[t.type.bodyStrong, { color: t.color.ink }]} />
          {snippet ? <Highlighted text={snippet} query={q} numberOfLines={2} style={{ fontFamily: t.type.body.fontFamily, fontSize: 13, lineHeight: 18, color: t.color.inkSecondary }} /> : null}
          <Text style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.inkMuted }}>{meta}</Text>
        </View>
      </Pressable>
    </FadeIn>
  )

  return (
    <Screen tabs testID="search-screen">
      <FadeIn>
        <Text accessibilityRole="header" style={[t.type.title1, { color: t.color.ink }]}>
          Search
        </Text>
      </FadeIn>
      <FadeIn index={1}>
        <SearchBox testID="search-input" label="Search everything" height={48} value={query} onChangeText={setQuery} placeholder="Search notes and tasks" />
      </FadeIn>
      {q ? (
        <>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Chip label={`All · ${total}`} on={filter === "all"} onPress={() => setFilter("all")} />
            <Chip label={`Notes · ${notes.length}`} on={filter === "notes"} onPress={() => setFilter("notes")} />
            <Chip label={`Tasks · ${tasks.length}`} on={filter === "tasks"} onPress={() => setFilter("tasks")} />
          </View>
          <Text style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.inkMuted }}>Searching on this phone · works offline</Text>
          {total === 0 ? (
            <EmptyState icon={(c) => <Search size={24} strokeWidth={2} color={c} />} title={`No results for “${q}”`}>
              Check the spelling, or try fewer words.
            </EmptyState>
          ) : null}
          {filter !== "tasks" && notes.length > 0 ? (
            <View style={{ gap: 8 }}>
              <SectionLabel>Notes</SectionLabel>
              <List testID="search-notes">
                {notes.map((h, i) => {
                  const note = records.notes.get(h.id)
                  const locked = note?.locked === true
                  return hitRow(
                    h,
                    i,
                    locked ? <Lock size={16} strokeWidth={2} color={t.color.inkOnBrand} /> : <FileText size={16} strokeWidth={2} color={t.color.inkSecondary} />,
                    locked,
                    locked ? "Locked" : note ? relativeTime(note.updated_at, now, timeZone) : "",
                    locked ? null : h.snippet,
                    () => router.push(`/note/${h.id}`),
                  )
                })}
              </List>
            </View>
          ) : null}
          {filter !== "notes" && tasks.length > 0 ? (
            <View style={{ gap: 8 }}>
              <SectionLabel>Tasks</SectionLabel>
              <List testID="search-tasks">
                {tasks.map((h, i) => {
                  const task = records.tasks.get(h.id)
                  const meta = h.done ? "Done" : task?.due_at ? dueLabel(task.due_at, task.due_has_time, now, timeZone) : "No date"
                  return hitRow(
                    h,
                    i,
                    h.done ? <CircleCheck size={16} strokeWidth={2} color={t.color.inkSecondary} /> : <SquareCheck size={16} strokeWidth={2} color={t.color.inkSecondary} />,
                    false,
                    meta,
                    h.snippet,
                    () => router.push(`/task/${h.id}`),
                  )
                })}
              </List>
            </View>
          ) : null}
        </>
      ) : (
        <FadeIn index={2}>
          <View style={{ gap: 8 }}>
            <SectionLabel>Go to</SectionLabel>
            <List>
              <RowButton icon={(c) => <BellRing {...I} color={c} />} label="Reminders" testID="goto-reminders" onPress={() => router.push("/reminders")} />
              <RowButton icon={(c) => <ListTodo {...I} color={c} />} label="Lists" testID="goto-lists" onPress={() => router.push("/lists")} />
              <RowButton icon={(c) => <Trash2 {...I} color={c} />} label="Trash" onPress={() => router.push("/trash")} />
              <RowButton icon={(c) => <Settings {...I} color={c} />} label="Settings" onPress={() => router.push("/settings")} />
            </List>
          </View>
        </FadeIn>
      )}
    </Screen>
  )
}
