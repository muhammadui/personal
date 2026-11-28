import { clockLabel, parseClock, saveSettings, timeZoneLabel, TIME_CHOICES, formatClock24 } from "@personal/client"
import { useRouter } from "expo-router"
import { ChevronRight, Clock, CloudCheck, CloudOff, Globe, LogOut, RefreshCw } from "lucide-react-native"
import { useState } from "react"
import { Alert, Text, View } from "react-native"
import { useNow, useSettings } from "../data/screen-hooks"
import { TimeField } from "../pickers/time-field"
import { useSession, useSessionContext, useSyncStatus } from "../session/session-provider"
import { DevicesSection } from "../settings/devices-section"
import { TimeZoneSheet } from "../settings/time-zone-sheet"
import { syncLabel } from "../sync/sync-label"
import { applyTheme, type ThemeChoice } from "../theme/theme-preference"
import { useTheme } from "../theme/use-theme"
import { Avatar } from "../ui/avatar"
import { BackHeader } from "../ui/back-header"
import { Badge } from "../ui/badge"
import { Button } from "../ui/button"
import { Chip } from "../ui/chip"
import { FadeIn } from "../ui/fade-in"
import { List } from "../ui/list"
import { RowButton } from "../ui/row-button"
import { Screen } from "../ui/screen"
import { SectionLabel } from "../ui/section-label"
import { SegmentedControl } from "../ui/segmented-control"
import { Sheet } from "../ui/sheet"

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
]

/** PhoneSettings: account, theme, time zone, default reminder time, lists, devices with remote sign-out, sign out. */
export function SettingsScreen() {
  const t = useTheme()
  const router = useRouter()
  const { user, store } = useSession()
  const { signOut } = useSessionContext()
  const status = useSyncStatus()
  const { settings, timeZone } = useSettings()
  const now = useNow()
  const [picker, setPicker] = useState<null | "zone" | "time">(null)
  const [signingOut, setSigningOut] = useState(false)
  const theme = (settings?.theme ?? "system") as ThemeChoice
  const defaultTime = parseClock(settings?.default_reminder_time ?? "09:00")
  const save = (fields: Parameters<typeof saveSettings>[3]) => void saveSettings(store, user.id, settings, fields).catch((e: unknown) => console.error("Could not save settings", e))

  const syncOk = status.online && !status.needsSignIn && !status.syncing && status.pending === 0
  const syncText = syncOk ? "Synced" : syncLabel(status, now.getTime())
  const syncColor = syncOk ? t.color.success : status.syncing ? t.color.textAccent : t.color.warn

  const runSignOut = () => {
    setSigningOut(true)
    void signOut()
  }
  const confirmSignOut = () => {
    const waiting = status.pending
    if (waiting === 0) return runSignOut()
    Alert.alert("Sign out anyway?", `${waiting} ${waiting === 1 ? "change hasn't" : "changes haven't"} synced yet. Sign out anyway? They will be lost.`, [
      { text: "Stay signed in", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: runSignOut },
    ])
  }

  return (
    <Screen header={<BackHeader label="Back" />} testID="settings-screen">
      <FadeIn>
        <Text accessibilityRole="header" style={[t.type.title1, { color: t.color.ink }]}>
          Settings
        </Text>
      </FadeIn>
      <FadeIn index={1}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.color.line, backgroundColor: t.color.surface }}>
          <Avatar name={user.name || user.email} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text numberOfLines={1} style={[t.type.bodyStrong, { color: t.color.ink }]}>
              {user.name || "Your account"}
            </Text>
            <Text numberOfLines={1} style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.inkMuted }}>
              {user.email}
            </Text>
            {user.emailVerified ? <Badge tone="success">VERIFIED</Badge> : <Badge tone="warn">NOT VERIFIED</Badge>}
          </View>
          <View accessibilityLabel={`Sync: ${syncText}`} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {syncOk ? <CloudCheck size={15} strokeWidth={2} color={syncColor} /> : status.syncing ? <RefreshCw size={15} strokeWidth={2} color={syncColor} /> : <CloudOff size={15} strokeWidth={2} color={syncColor} />}
            <Text style={{ fontFamily: t.type.bodyStrong.fontFamily, fontSize: 12, lineHeight: 16, color: syncColor }}>{syncText}</Text>
          </View>
        </View>
      </FadeIn>
      <FadeIn index={2}>
        <View style={{ gap: 8 }}>
          <SectionLabel>Appearance</SectionLabel>
          <SegmentedControl
            label="Theme"
            value={theme}
            options={THEMES}
            onChange={(value) => {
              applyTheme(value)
              save({ theme: value })
            }}
          />
        </View>
      </FadeIn>
      <FadeIn index={3}>
        <View style={{ gap: 8 }}>
          <SectionLabel>Time and reminders</SectionLabel>
          <List>
            <RowButton testID="row-time-zone" icon={(c) => <Globe size={20} strokeWidth={2} color={c} />} label="Time zone" value={timeZoneLabel(timeZone)} onPress={() => setPicker("zone")} />
            <RowButton testID="row-default-time" icon={(c) => <Clock size={20} strokeWidth={2} color={c} />} label="Default reminder time" value={clockLabel(defaultTime.hour, defaultTime.minute)} onPress={() => setPicker("time")} />
          </List>
          <Text style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.inkMuted }}>Due dates and reminders use this time zone.</Text>
        </View>
      </FadeIn>
      <FadeIn index={4}>
        <Button
          label="Lists and folders"
          variant="secondary"
          size="lg"
          style={{ flexDirection: "row-reverse", justifyContent: "space-between" }}
          icon={(c) => <ChevronRight size={18} strokeWidth={2} color={c} />}
          onPress={() => router.push("/lists")}
        />
      </FadeIn>
      <FadeIn index={5}>
        <View style={{ gap: 8 }}>
          <SectionLabel>Sync and devices</SectionLabel>
          <DevicesSection now={now} timeZone={timeZone} />
        </View>
      </FadeIn>
      <Button label="Sign out of this phone" testID="sign-out" variant="ghost" tone="danger" size="lg" busy={signingOut} icon={(c) => <LogOut size={18} strokeWidth={2} color={c} />} onPress={confirmSignOut} />

      <TimeZoneSheet open={picker === "zone"} onClose={() => setPicker(null)} value={timeZone} onPick={(zone) => save({ timezone: zone })} />
      <Sheet open={picker === "time"} onClose={() => setPicker(null)} label="Default reminder time">
        <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
          Default reminder time
        </Text>
        <Text style={[t.type.meta, { color: t.color.inkMuted }]}>Used when you pick a day without a time, like Tomorrow or Next week.</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {TIME_CHOICES.map((x) => (
            <Chip key={x.hour} label={clockLabel(x.hour, x.minute)} on={x.hour === defaultTime.hour && x.minute === defaultTime.minute} onPress={() => save({ default_reminder_time: formatClock24(x) })} />
          ))}
        </View>
        <TimeField label="Default reminder time" value={defaultTime} onChange={(x) => save({ default_reminder_time: formatClock24(x) })} />
        <Button label="Done" variant="secondary" size="xl" onPress={() => setPicker(null)} />
      </Sheet>
    </Screen>
  )
}
