import { Tabs } from "expo-router"
import { TabBar } from "../../../shell/tab-bar"
import { useTheme } from "../../../theme/use-theme"

/** The phone shell: four tabs and the quick add FAB (TabBar.dc.html). */
export default function TabsLayout() {
  const t = useTheme()
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.color.canvas } }}>
      <Tabs.Screen name="today" />
      <Tabs.Screen name="notes" />
      <Tabs.Screen name="upcoming" />
      <Tabs.Screen name="search" />
    </Tabs>
  )
}
