import { Button, EmptyState, List, RowButton, SectionLabel, Sheet } from "@personal/ui"
import { CalendarDays, Check, ChevronDown } from "lucide-react"
import { useState } from "react"
import { upcomingTasks, upcomingView } from "@personal/client"
import { useStore } from "../data/session"
import { useLiveQuery } from "../data/use-live-query"
import { dateLabel, longDateLabel, monthLabel } from "@personal/client"
import { HeaderStatus } from "../ui/header-status"
import { useNow } from "../ui/hooks/use-now"
import { useTimeZone } from "../ui/hooks/use-time-zone"
import { PageHeader } from "../ui/page-header"
import { todayYmd, toUtcIso, weekdayOf } from "@personal/client"
import { TaskList } from "../ui/tasks/task-list"

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

/** PhoneUpcoming / Upcoming: a 7-day strip, then open tasks grouped by day. */
export function UpcomingPage() {
  const store = useStore()
  const timeZone = useTimeZone()
  const now = useNow()
  const dayKey = longDateLabel(now, timeZone)
  const [picked, setPicked] = useState<number | null>(null)
  /** Months ahead of this one (0 = this month), from the month dropdown. */
  const [monthOffset, setMonthOffset] = useState(0)
  const [choosingMonth, setChoosingMonth] = useState(false)
  const tasks = useLiveQuery(() => upcomingTasks(store.db, new Date(), timeZone), [store, timeZone, dayKey], null)

  const today = todayYmd(now, timeZone)
  const { months, shown, strip, sections } = upcomingView(tasks ?? [], now, timeZone, monthOffset, picked)

  return (
    <>
      <PageHeader
        title="Upcoming"
        actions={
          <>
            <Button size="sm" aria-haspopup="dialog" onClick={() => setChoosingMonth(true)}>
              {monthLabel(shown.year, shown.month).replace(` ${today.year}`, "")}
              <ChevronDown size={16} strokeWidth={2} aria-hidden />
            </Button>
            <span className="hidden md:contents">
              <HeaderStatus />
            </span>
          </>
        }
      />
      <div className="enter enter-1 flex gap-1.5">
        {strip.map(({ date: d, diff, hasTasks }) => {
          const on = picked === diff
          return (
            <button key={diff} type="button" aria-pressed={on} aria-label={dateLabel(toUtcIso(d, { hour: 12, minute: 0 }, timeZone), now, timeZone)} className={`strip-day ${on ? "is-on" : ""}`} onClick={() => setPicked(on ? null : diff)}>
              <span className="strip-dow">{DOW[weekdayOf(d)]}</span>
              <span className="strip-n">{d.day}</span>
              <span className={`strip-dot ${hasTasks ? "has" : ""}`} />
            </button>
          )
        })}
      </div>
      {tasks && sections.length === 0 ? (
        <EmptyState icon={<CalendarDays size={24} strokeWidth={2} aria-hidden />} title={picked === null ? "Nothing coming up" : "Nothing that day"}>
          {picked === null ? "Tasks with a date after today show up here." : "Pick another day, or tap it again to see everything."}
        </EmptyState>
      ) : null}
      <Sheet open={choosingMonth} onClose={() => setChoosingMonth(false)} label="Choose a month">
        <h2 className="t-title3">Choose a month</h2>
        <List>
          {months.map((m, i) => (
            <RowButton
              key={`${m.year}-${m.month}`}
              label={monthLabel(m.year, m.month)}
              chevron={false}
              accent={i === monthOffset}
              value={i === monthOffset ? <Check size={18} strokeWidth={2} aria-label="Selected" /> : undefined}
              onClick={() => {
                setMonthOffset(i)
                setPicked(null)
                setChoosingMonth(false)
              }}
            />
          ))}
        </List>
      </Sheet>
      {sections.map(({ diff, label, tasks: list }, i) => (
        <section key={diff} className={`flex flex-col gap-2 ${i < 6 ? `enter enter-${i + 2}` : ""}`}>
          <SectionLabel>{label}</SectionLabel>
          <TaskList tasks={list} now={now} timeZone={timeZone} showList />
        </section>
      ))}
    </>
  )
}
