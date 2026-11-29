import type { Tabs } from "expo-router"
import { CalendarDays, FileText, Plus, Search, Sun, type LucideIcon } from "lucide-react-native"
import type { ComponentProps } from "react"
import { Pressable, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useTheme } from "../theme/use-theme"
import { haptic } from "../ui/haptics"
import { PressScale } from "../ui/press-scale"
import { useQuickAdd } from "./quick-add-provider"

type BottomTabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0]

const TABS: Record<string, { label: string; Icon: LucideIcon }> = {
  today: { label: "Today", Icon: Sun },
  notes: { label: "Notes", Icon: FileText },
  upcoming: { label: "Upcoming", Icon: CalendarDays },
  search: { label: "Search", Icon: Search },
}

/** TabBar.dc.html: Today, Notes, the centre FAB (quick add), Upcoming, Search. */
export function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const { openQuickAdd } = useQuickAdd()
  const tab = (name: string) => {
    const index = state.routes.findIndex((r) => r.name === name)
    const route = state.routes[index]
    const meta = TABS[name]
    if (!route || !meta) return null
    const active = state.index === index
    const color = active ? t.color.textAccent : t.color.inkMuted
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityLabel={meta.label}
        accessibilityState={{ selected: active }}
        testID={`tab-${route.name}`}
        onPress={() => {
          const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true })
          if (!active && !event.defaultPrevented) navigateToTab(route.key)
        }}
        style={{ width: 64, minHeight: 44, alignItems: "center", gap: 3, paddingTop: 2 }}
      >
        <meta.Icon size={24} strokeWidth={2} color={color} />
        <Text style={[t.type.caption, { color }]}>{meta.label}</Text>
      </Pressable>
    )
  }
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "flex-start",
        justifyContent: "space-around",
        paddingTop: 8,
        paddingHorizontal: 8,
        paddingBottom: Math.max(insets.bottom, 8) + 8,
        backgroundColor: t.color.surface,
        borderTopWidth: 1,
        borderTopColor: t.color.line,
      }}
    >
      {tab("today")}
      {tab("notes")}
      <PressScale
        accessibilityRole="button"
        accessibilityLabel="Quick add"
        testID="fab"
        scaleTo={0.94}
        onPress={() => {
          haptic("tap")
          openQuickAdd("task")
        }}
        style={{ width: 56, height: 56, marginTop: -28, borderRadius: t.radius.lg, backgroundColor: t.color.brandBlue, alignItems: "center", justifyContent: "center", boxShadow: t.shadow.md }}
      >
        <Plus size={26} strokeWidth={2.6} color={t.color.inkOnBrand} />
      </PressScale>
      {tab("upcoming")}
      {tab("search")}
    </View>
  )
}
