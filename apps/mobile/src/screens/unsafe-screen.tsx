import { Text, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { useTheme } from "../theme/use-theme"

/**
 * Shown when the start-up storage self-test fails (src/storage/self-test.ts). Nothing is opened
 * or written, so local data and the outbox stay as they were until a fixed version is installed.
 */
export function UnsafeScreen() {
  const t = useTheme()
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.color.canvas }}>
      <View style={{ flex: 1, justifyContent: "center", padding: t.spacing.s6, gap: t.spacing.s3 }}>
        <Text accessibilityRole="header" style={[t.type.title2, { color: t.color.ink }]}>
          This version can't save safely. Update the app.
        </Text>
        <Text style={[t.type.body, { color: t.color.inkSecondary }]}>
          Your notes and tasks on this phone have not been changed. Install the latest version, then open the app again.
        </Text>
      </View>
    </SafeAreaView>
  )
}
