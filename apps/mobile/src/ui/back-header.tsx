import { useRouter } from "expo-router"
import { ChevronLeft } from "lucide-react-native"
import type { ReactNode } from "react"
import { Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useTheme } from "../theme/use-theme"
import { PressScale } from "./press-scale"

type Props = {
  /** Where Back goes, e.g. "Settings". */
  label: string
  /** Defaults to going back in the stack. */
  onBack?: () => void
  /** Buttons at the right. */
  actions?: ReactNode
}

/** The top bar of pushed screens (PhoneLists, PhoneTrash, PhoneTask): a ghost "‹ Back" in the accent colour. */
export function BackHeader({ label, onBack, actions }: Props) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const back = onBack ?? (() => (router.canGoBack() ? router.back() : router.replace("/today")))
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingTop: insets.top + 4, paddingHorizontal: 8, paddingBottom: 8 }}>
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={`Back to ${label}`}
        onPress={back}
        style={{ flexDirection: "row", alignItems: "center", gap: 2, height: 44, paddingHorizontal: 8, borderRadius: t.radius.md }}
        pressedStyle={{ backgroundColor: t.color.surfaceSunken }}
      >
        <ChevronLeft size={20} strokeWidth={2} color={t.color.textAccent} />
        <Text style={[t.type.bodyStrong, { fontSize: 14, color: t.color.textAccent }]}>{label}</Text>
      </PressScale>
      <View style={{ flex: 1 }} />
      {actions}
    </View>
  )
}
