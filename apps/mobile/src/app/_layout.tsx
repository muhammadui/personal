import { useFonts } from "expo-font"
import { Stack } from "expo-router"
import * as SplashScreen from "expo-splash-screen"
import { StatusBar } from "expo-status-bar"
import { useEffect } from "react"
import { NativeReminders } from "../reminders/native-reminders"
import { SessionProvider } from "../session/session-provider"
import { fontAssets } from "../theme/fonts"
import { useTheme } from "../theme/use-theme"

void SplashScreen.preventAutoHideAsync()

export default function RootLayout() {
  const [loaded, error] = useFonts(fontAssets)
  const theme = useTheme()

  useEffect(() => {
    if (error) console.error("Fonts failed to load", error)
    if (loaded || error) void SplashScreen.hideAsync()
  }, [loaded, error])

  if (!loaded && !error) return null

  return (
    <SessionProvider>
      <NativeReminders />
      <StatusBar style={theme.scheme === "dark" ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.color.canvas },
        }}
      />
    </SessionProvider>
  )
}
