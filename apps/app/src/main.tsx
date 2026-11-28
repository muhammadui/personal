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

registerSW({ immediate: true })
