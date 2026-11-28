/** FCM data arrives flat (all strings) or as one JSON string (`dataString`), depending on the path. */
export function pushData(raw: Record<string, unknown> | null | undefined): Record<string, unknown> {
  if (!raw) return {}
  if (typeof raw.dataString === "string") {
    try {
      return { ...raw, ...(JSON.parse(raw.dataString) as Record<string, unknown>) }
    } catch {
      return raw
    }
  }
  return raw
}

/**
 * The data of the notification a response is about. The listener gets it parsed (`content.data`);
 * the Android background task gets the content raw, where a local notification's data is a JSON
 * string (`content.dataString`) and a push's data is a flat map (`content.data`).
 */
export function responseData(content: unknown): Record<string, unknown> {
  const c = (content ?? {}) as { data?: Record<string, unknown> | null; dataString?: unknown }
  if (c.data && typeof c.data === "object" && Object.keys(c.data).length > 0) return pushData(c.data)
  if (typeof c.dataString === "string") return pushData({ dataString: c.dataString })
  return {}
}
