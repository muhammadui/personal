import { useFonts } from "expo-font"
import { Stack } from "expo-router"
import * as SplashScreen from "expo-splash-screen"
import { StatusBar } from "expo-status-bar"
import { useEffect } from "react"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import { NativeReminders } from "../reminders/native-reminders"
import { SessionProvider } from "../session/session-provider"
import { fontAssets } from "../theme/fonts"
import { restoreTheme } from "../theme/theme-preference"
import { useTheme } from "../theme/use-theme"

void SplashScreen.preventAutoHideAsync()
// Start in the theme chosen last time; Settings → Appearance takes over once the data is open.
void restoreTheme()

export default function RootLayout() {
  const [loaded, error] = useFonts(fontAssets)
  const theme = useTheme()

  useEffect(() => {
    if (error) console.error("Fonts failed to load", error)
    if (loaded || error) void SplashScreen.hideAsync()
  }, [loaded, error])

  if (!loaded && !error) return null

  return (
    // Gesture handler (the notebook canvas's touches and stylus) needs its root at the top.
    <GestureHandlerRootView style={{ flex: 1 }}>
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
    </GestureHandlerRootView>
  )
}
