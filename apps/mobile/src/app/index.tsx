import { router } from "expo-router"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { useTheme } from "../theme/use-theme"

/** Placeholder home screen until the real screens arrive (N-B3). */
export default function Home() {
  const t = useTheme()
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: t.color.canvas }]}>
      <View style={{ padding: t.spacing.s5, gap: t.spacing.s4 }}>
        <Text style={[t.type.label, { color: t.color.inkMuted, textTransform: "uppercase" }]}>
          Personal
        </Text>
        <Text style={[t.type.title1, { color: t.color.ink }]}>Notes and tasks</Text>
        <View
          style={{
            backgroundColor: t.color.surface,
            borderColor: t.color.line,
            borderWidth: 1,
            borderRadius: t.radius.lg,
            padding: t.spacing.s5,
            gap: t.spacing.s2,
            boxShadow: t.shadow.sm,
          }}
        >
          <Text style={[t.type.bodyStrong, { color: t.color.ink }]}>
            The phone app is on its way
          </Text>
          <Text style={[t.type.body, { color: t.color.inkSecondary }]}>
            This early build checks the fonts, colours and storage on your phone.
          </Text>
          <Text style={[t.type.code, { color: t.color.inkMuted }]}>build: development</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push("/storage-test")}
          style={({ pressed }) => ({
            backgroundColor: pressed ? t.color.brandBlueHover : t.color.brandBlue,
            borderRadius: t.radius.md,
            minHeight: 44,
            paddingHorizontal: t.spacing.s4,
            alignItems: "center",
            justifyContent: "center",
          })}
        >
          <Text style={[t.type.bodyStrong, { color: t.color.inkOnBrand }]}>Run storage test</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
