import { buildExport, type Store } from "@personal/client"

/** Trigger a browser download of the export (built from local data by @personal/client). */
export async function downloadExport(store: Store): Promise<void> {
  const data = await buildExport(store)
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `personal-export-${data.exported_at.slice(0, 10)}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
