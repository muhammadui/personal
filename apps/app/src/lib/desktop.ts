/**
 * The desktop app (apps/desktop, Tauri) defines `window.personalDesktop` before the page's own
 * scripts run. Absent in browsers and the installed PWA. See docs/desktop.md.
 */
export type DesktopBridge = {
  notify(n: { title: string; body?: string; tag?: string; url?: string }): Promise<void>
  platform: "macos" | "windows" | "linux"
  version: string
}

export function desktopBridge(): DesktopBridge | null {
  if (typeof window === "undefined") return null
  return (window as { personalDesktop?: DesktopBridge }).personalDesktop ?? null
}
