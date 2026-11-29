import { useEffect } from "react"
import { useSettings } from "../data/screen-hooks"
import { applyTheme } from "../theme/theme-preference"

/** Follows Settings → Appearance (synced across devices) and applies it to the app. Renders nothing. */
export function ThemeSync() {
  const { settings } = useSettings()
  const theme = settings?.theme
  useEffect(() => {
    if (theme === "light" || theme === "dark" || theme === "system") applyTheme(theme)
  }, [theme])
  return null
}
