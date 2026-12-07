import "@fontsource-variable/plus-jakarta-sans"
import "@fontsource/jetbrains-mono/400.css"
import { forgetUnlockedKeysWhenHidden } from "@personal/client"
import { browserEnvironment } from "@personal/client/browser"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { registerSW } from "virtual:pwa-register"
import { App } from "./app"
import { applyTheme, storedTheme } from "./ui/settings/theme"
import "./styles.css"

// Unlocked note keys are forgotten whenever the app is hidden (docs/security.md).
forgetUnlockedKeysWhenHidden(browserEnvironment)
applyTheme(storedTheme())
document.body.classList.add("p-app")

const root = document.getElementById("root")
if (!root) throw new Error("Missing #root element")

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// The browser only looks for a new version when a page loads. A tab or installed app left open
// for days would keep the old one, so also check when the app comes back into view and every hour.
// A new version installs, takes over and reloads the page (registerType "autoUpdate").
const UPDATE_CHECK_MS = 60 * 60 * 1000
registerSW({
  immediate: true,
  onRegisteredSW(_url, registration) {
    if (!registration) return
    const check = () => {
      if (!navigator.onLine) return
      registration.update().catch((error: unknown) => console.warn("update check failed", error))
    }
    setInterval(check, UPDATE_CHECK_MS)
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") check()
    })
  },
})
