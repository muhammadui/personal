import { Banner, Button, Card, Field, List, SectionLabel, TextInput } from "@personal/ui"
import { CalendarDays, Copy, RefreshCw, TriangleAlert } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { createCalendarLink, getCalendarLink, turnOffCalendarLink, type CalendarLinkStatus } from "../../lib/calendar-link"
import { dateLabel } from "@personal/client"
import { useToast } from "../shell/toast-provider"

type Confirm = "replace" | "off" | null

/**
 * Settings → Calendar (R0-5): a private, read-only link for Google Calendar, Apple Calendar or
 * Outlook. The server keeps only a hash, so the link is shown once, right after it is made.
 */
export function CalendarSection({ now, timeZone }: { now: Date; timeZone: string }) {
  const { showToast } = useToast()
  const [status, setStatus] = useState<CalendarLinkStatus | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<Confirm>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await getCalendarLink()
    if (res.ok) {
      setStatus(res.value)
      setError(null)
    } else setError(navigator.onLine ? res.message : "Your calendar link shows when you're online.")
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const create = async () => {
    setBusy(true)
    setError(null)
    const res = await createCalendarLink()
    setBusy(false)
    setConfirm(null)
    if (!res.ok) return setError(res.message)
    setUrl(res.value.url)
    setStatus({ exists: true, createdAt: res.value.createdAt })
  }

  const turnOff = async () => {
    setBusy(true)
    setError(null)
    const res = await turnOffCalendarLink()
    setBusy(false)
    setConfirm(null)
    if (!res.ok) return setError(res.message)
    setUrl(null)
    setStatus({ exists: false, createdAt: null })
    showToast({ message: "Calendar link turned off" })
  }

  const copy = async () => {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      showToast({ message: "Link copied" })
    } catch (e) {
      console.error("Copy failed", e)
      showToast({ message: "Couldn't copy. Select the link and copy it instead." })
    }
  }

  const detail = !status
    ? error
      ? "Not available right now."
      : "Checking…"
    : status.exists
      ? `On. Made ${status.createdAt ? dateLabel(status.createdAt, now, timeZone) : "earlier"}.`
      : "Off."

  return (
    <section className="flex flex-col gap-2">
      <SectionLabel>Calendar</SectionLabel>
      <List>
        <div className="task" style={{ minHeight: 52 }}>
          <span className="flex" style={{ color: "var(--ink-muted)" }}>
            <CalendarDays size={20} strokeWidth={2} aria-hidden />
          </span>
          <span className="task-body">
            <span className="t-body-strong" style={{ fontWeight: 600 }}>
              Calendar link
            </span>
            <span className="task-meta">{detail}</span>
          </span>
          {status && !status.exists ? (
            <Button size="sm" busy={busy} onClick={() => void create()}>
              {busy ? "Creating…" : "Create link"}
            </Button>
          ) : null}
        </div>
      </List>

      {url ? (
        <Card className="enter flex flex-col gap-3 p-4">
          <Field label="Your calendar link" htmlFor="calendar-url" hint="Shown only now. Anyone with this link can see your reminder and task titles, so keep it private.">
            <div className="flex gap-2">
              <TextInput id="calendar-url" readOnly value={url} className="min-w-0 flex-1" onFocus={(e) => e.currentTarget.select()} />
              <Button size="lg" onClick={() => void copy()}>
                <Copy size={18} strokeWidth={2} aria-hidden />
                Copy
              </Button>
            </div>
          </Field>
          <div className="flex flex-col gap-1.5">
            <span className="t-body-strong">Add it to Google Calendar</span>
            <ol className="t-body flex flex-col gap-1" style={{ paddingLeft: 20, listStyle: "decimal", color: "var(--ink-secondary)" }}>
              <li>Open Google Calendar on a computer.</li>
              <li>Next to Other calendars, select + and then From URL.</li>
              <li>Paste the link and select Add calendar.</li>
            </ol>
          </div>
          <p className="t-meta">Apple Calendar: File, then New Calendar Subscription. Outlook: Add calendar, then Subscribe from web.</p>
          <p className="t-meta">Google refreshes subscribed calendars every few hours, so changes can take a while to show.</p>
        </Card>
      ) : null}

      {status?.exists && confirm === null ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setConfirm("replace")}>
            <RefreshCw size={18} strokeWidth={2} aria-hidden />
            Replace link
          </Button>
          <Button variant="ghost" style={{ color: "var(--danger)" }} onClick={() => setConfirm("off")}>
            Turn off
          </Button>
        </div>
      ) : null}

      {confirm ? (
        <Banner tone="warn" icon={<TriangleAlert aria-hidden />} title={confirm === "replace" ? "Replace the link?" : "Turn off the link?"}>
          <span className="flex flex-col gap-2.5">
            <span>
              {confirm === "replace"
                ? "The current link stops working. Add the new link to your calendar app again."
                : "The link stops working and your calendar app stops updating."}
            </span>
            <span className="flex flex-wrap gap-2">
              <Button size="sm" variant={confirm === "off" ? "danger" : "secondary"} busy={busy} onClick={() => void (confirm === "replace" ? create() : turnOff())}>
                {confirm === "replace" ? (busy ? "Replacing…" : "Replace link") : busy ? "Turning off…" : "Turn off"}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm(null)}>
                Cancel
              </Button>
            </span>
          </span>
        </Banner>
      ) : null}

      {error && status ? <p className="t-meta" role="alert" style={{ color: "var(--danger)" }}>{error}</p> : null}
      {error && !status ? <p className="t-meta">{error}</p> : null}

      <p className="t-meta" style={{ fontSize: 12 }}>
        A private, read-only link that shows your reminders and dated tasks in Google Calendar, Apple Calendar or Outlook. Only titles are shared. Nothing from locked notes is included.
      </p>
    </section>
  )
}
