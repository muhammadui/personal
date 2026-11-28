import { relativeTime, summariseUserAgent } from "@personal/client"
import { Laptop, Smartphone } from "lucide-react-native"
import { useCallback, useEffect, useState } from "react"
import { Text, View } from "react-native"
import { authClient } from "../auth/auth-client"
import { useTheme } from "../theme/use-theme"
import { Badge } from "../ui/badge"
import { Button } from "../ui/button"
import { haptic } from "../ui/haptics"
import { List } from "../ui/list"
import { SectionLabel } from "../ui/section-label"

type DeviceSession = { token: string; userAgent?: string | null; updatedAt: Date | string; createdAt: Date | string }

/** Signed-in devices from the auth server, with Sign out per device (the web's Settings → Devices). */
export function DevicesSection({ now, timeZone }: { now: Date; timeZone: string }) {
  const t = useTheme()
  const [sessions, setSessions] = useState<DeviceSession[] | null>(null)
  const [currentToken, setCurrentToken] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [list, current] = await Promise.all([authClient.listSessions(), authClient.getSession()])
      if (list.error) {
        setError(list.error.status ? "Could not load your devices." : "Devices show when you're online.")
        return
      }
      setError(null)
      setSessions((list.data ?? []) as DeviceSession[])
      setCurrentToken(current.data?.session.token ?? null)
    } catch {
      setError("Devices show when you're online.")
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const revoke = async (token: string) => {
    haptic("warning")
    try {
      const res = await authClient.revokeSession({ token })
      if (res.error) setError("Could not sign that device out. Try again.")
      else void load()
    } catch {
      setError("Could not sign that device out. Try again.")
    }
  }

  const sorted = [...(sessions ?? [])].sort((a, b) => Number(b.token === currentToken) - Number(a.token === currentToken) || String(b.updatedAt).localeCompare(String(a.updatedAt)))

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
        <SectionLabel>Devices</SectionLabel>
        {sessions ? <Text style={[t.type.meta, { color: t.color.inkMuted }]}>{`${sessions.length} signed in`}</Text> : null}
      </View>
      {error ? <Text style={[t.type.meta, { color: t.color.inkMuted }]}>{error}</Text> : null}
      {sessions ? (
        <List testID="devices">
          {sorted.map((s) => {
            const name = summariseUserAgent(s.userAgent)
            const mobile = /iPhone|Android|iPad|okhttp|Expo|Darwin/.test(s.userAgent ?? "")
            const isThis = s.token === currentToken
            const when = isThis ? "Active now" : `Last active ${relativeTime(new Date(s.updatedAt).toISOString(), now, timeZone).replace(/^Just now$/, "just now")}`
            return (
              <View key={s.token} style={{ minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, paddingHorizontal: 16 }}>
                <View style={{ width: 36, height: 36, borderRadius: t.radius.md, backgroundColor: t.color.surfaceSunken, alignItems: "center", justifyContent: "center" }}>
                  {mobile ? <Smartphone size={18} strokeWidth={2} color={t.color.inkSecondary} /> : <Laptop size={18} strokeWidth={2} color={t.color.inkSecondary} />}
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <Text style={[t.type.bodyStrong, { color: t.color.ink }]}>{name}</Text>
                    {isThis ? <Badge tone="accent">THIS DEVICE</Badge> : null}
                  </View>
                  <Text style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.inkMuted }}>{when}</Text>
                </View>
                {!isThis ? <Button label="Sign out" accessibilityLabel={`Sign out ${name}`} variant="secondary" size="sm" onPress={() => void revoke(s.token)} /> : null}
              </View>
            )
          })}
        </List>
      ) : null}
      <Text style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.inkMuted }}>
        Signing a device out stops it syncing. Its copy of your notes is removed when it next signs out.
      </Text>
    </View>
  )
}
