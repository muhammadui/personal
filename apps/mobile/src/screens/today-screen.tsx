import { longDateLabel, timeLabel, todayOverview, type TodayOverview } from "@personal/client"
import { useRouter } from "expo-router"
import { CalendarCheck, CircleCheck, CloudOff, Settings } from "lucide-react-native"
import { Text, View } from "react-native"
import { useNow, useTimeZone } from "../data/screen-hooks"
import { useLiveQuery } from "../data/use-live-query"
import { useSession, useSyncStatus } from "../session/session-provider"
import { useAppPrompts } from "../shell/app-prompts"
import { syncBanner, syncLabel } from "../sync/sync-label"
import { TaskList } from "../tasks/task-list"
import { useTheme } from "../theme/use-theme"
import { Banner } from "../ui/banner"
import { Button } from "../ui/button"
import { EmptyState } from "../ui/empty-state"
import { FadeIn } from "../ui/fade-in"
import { IconButton } from "../ui/icon-button"
import { Progress } from "../ui/progress"
import { Screen } from "../ui/screen"
import { SectionLabel } from "../ui/section-label"

/** PhoneToday / FirstToday: overdue and today's tasks from the shared query, kept live. */
export function TodayScreen() {
  const t = useTheme()
  const router = useRouter()
  const { store, user } = useSession()
  const status = useSyncStatus()
  const { openVerify, openSignIn } = useAppPrompts()
  const timeZone = useTimeZone()
  const now = useNow()
  const dayKey = longDateLabel(now, timeZone)
  const data = useLiveQuery<TodayOverview | null>(() => todayOverview(store.db, new Date(), timeZone), [store, timeZone, dayKey], null)
  const banner = syncBanner(status)

  const total = data ? data.overdue.length + data.today.length + data.doneToday.length : 0
  const doneCount = data?.doneToday.length ?? 0
  const nextReminder = data?.reminders[0]
  const nothingOpen = data ? data.overdue.length === 0 && data.today.length === 0 : false

  return (
    <Screen tabs testID="today-screen">
      <FadeIn>
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" }}>
          <View style={{ gap: 2 }}>
            <Text style={[t.type.meta, { color: t.color.inkMuted }]}>
              {dayKey}
            </Text>
            <Text accessibilityRole="header" style={[t.type.title1, { color: t.color.ink }]}>
              Today
            </Text>
          </View>
          <IconButton label="Settings" testID="open-settings" onPress={() => router.push("/settings")} icon={(c) => <Settings size={20} strokeWidth={2} color={c} />} />
        </View>
      </FadeIn>
      {banner ? (
        <FadeIn index={1}>
          <Banner tone="warn" icon={(c) => <CloudOff size={18} strokeWidth={2} color={c} />} action={status.needsSignIn ? <Button label="Sign in" variant="secondary" size="sm" onPress={openSignIn} /> : undefined}>
            {`${banner.title}. ${banner.body}`}
          </Banner>
        </FadeIn>
      ) : null}
      {!user.emailVerified ? (
        <Banner tone="info" action={<Button label="Confirm" variant="secondary" size="sm" onPress={openVerify} />}>
          Confirm your email to keep syncing.
        </Banner>
      ) : null}
      {!data ? null : !data.hasAnything ? (
        <EmptyState icon={(c) => <CalendarCheck size={24} strokeWidth={2} color={c} />} title="Nothing due today">
          Add a task or write a note. Tap + any time.
        </EmptyState>
      ) : (
        <>
          {total > 0 ? (
            <FadeIn index={2}>
              <View style={{ gap: 10, padding: 16, borderRadius: t.radius.lg, backgroundColor: t.color.brandBlue }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
                  <Text style={{ fontFamily: t.type.title1.fontFamily, fontSize: 15, lineHeight: 20, color: t.color.inkOnBrand }}>
                    {doneCount} of {total} done
                  </Text>
                  {nextReminder ? (
                    <Text style={{ fontFamily: t.type.bodyStrong.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.brandLavender }}>Next reminder {timeLabel(nextReminder.fire_at, timeZone)}</Text>
                  ) : null}
                </View>
                <Progress value={total ? doneCount / total : 0} label="Done today" />
              </View>
            </FadeIn>
          ) : null}
          {data.overdue.length > 0 ? (
            <View style={{ gap: 8 }}>
              <SectionLabel warn>Overdue</SectionLabel>
              <TaskList testID="overdue-list" tasks={data.overdue} now={now} timeZone={timeZone} showList warn />
            </View>
          ) : null}
          {data.today.length > 0 ? (
            <View style={{ gap: 8 }}>
              <SectionLabel>Up next</SectionLabel>
              <TaskList testID="today-list" tasks={data.today} now={now} timeZone={timeZone} showList />
            </View>
          ) : null}
          {nothingOpen ? (
            doneCount > 0 ? (
              <EmptyState
                tone="success"
                icon={(c) => <CircleCheck size={24} strokeWidth={2} color={c} />}
                title="You're all set"
                action={<Button label="See upcoming" variant="secondary" size="sm" onPress={() => router.navigate("/upcoming")} />}
              >
                {`Everything for today is done.${data.upcomingWeek ? ` Upcoming has ${data.upcomingWeek} ${data.upcomingWeek === 1 ? "task" : "tasks"} this week.` : ""}`}
              </EmptyState>
            ) : (
              <EmptyState icon={(c) => <CalendarCheck size={24} strokeWidth={2} color={c} />} title="Nothing due today">
                Add a task or write a note. Tap + any time.
              </EmptyState>
            )
          ) : null}
          {data.doneToday.length > 0 ? (
            <View style={{ gap: 8 }}>
              <SectionLabel>Done</SectionLabel>
              <TaskList tasks={data.doneToday} now={now} timeZone={timeZone} showList />
            </View>
          ) : null}
        </>
      )}
      <Text testID="sync-label" style={[t.type.caption, { color: t.color.inkFaint, textAlign: "center" }]}>{syncLabel(status, now.getTime())}</Text>
    </Screen>
  )
}
