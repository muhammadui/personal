/**
 * Calendar link (Settings → Calendar). Account-level like the Devices list: these calls go to
 * the server directly because the link lives only there (docs/reminders.md "Calendar link").
 * The feed itself is fetched by the calendar app, never by this app.
 */

export type CalendarLinkStatus = { exists: boolean; createdAt: string | null }
export type CalendarLinkResult<T> = { ok: true; value: T } | { ok: false; message: string }

const PATH = "/api/calendar/link"

function failure(res: Response | null): { ok: false; message: string } {
  if (!res) return { ok: false, message: "Couldn't reach the server. Check your connection and try again." }
  if (res.status === 401) return { ok: false, message: "Sign in again to manage your calendar link." }
  if (res.status === 429) return { ok: false, message: "Too many tries. Wait a minute and try again." }
  return { ok: false, message: "Something went wrong. Try again." }
}

async function call<T>(method: "GET" | "POST" | "DELETE", fetcher: typeof fetch): Promise<CalendarLinkResult<T>> {
  let res: Response
  try {
    res = await fetcher(PATH, { method, credentials: "same-origin", headers: { accept: "application/json" } })
  } catch (e) {
    console.error("Calendar link request failed", e)
    return failure(null)
  }
  if (!res.ok) return failure(res)
  try {
    return { ok: true, value: (await res.json()) as T }
  } catch (e) {
    console.error("Calendar link response was not JSON", e)
    return failure(res)
  }
}

export const getCalendarLink = (fetcher: typeof fetch = fetch) => call<CalendarLinkStatus>("GET", fetcher)

/** Creates a new link, replacing any old one. The URL is only ever returned here. */
export const createCalendarLink = (fetcher: typeof fetch = fetch) => call<{ url: string; createdAt: string }>("POST", fetcher)

export const turnOffCalendarLink = (fetcher: typeof fetch = fetch) => call<{ ok: true }>("DELETE", fetcher)
