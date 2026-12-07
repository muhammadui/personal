import { Maximize, Minus, Plus } from "lucide-react-native"
import type { ReactNode } from "react"
import { Pressable, Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"

const I = { size: 18, strokeWidth: 2 } as const

/** Zoom buttons in the whiteboard's corner (R1-8): out, the zoom level (back to 100%), in, and show everything. */
export function ZoomControls({ zoom, onZoomIn, onZoomOut, onReset, onFit }: { zoom: number; onZoomIn: () => void; onZoomOut: () => void; onReset: () => void; onFit: () => void }) {
  const t = useTheme()
  const button = (label: string, onPress: () => void, icon: (c: string) => ReactNode) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({ width: 40, height: 40, borderRadius: t.radius.md, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
    >
      {icon(t.color.inkSecondary)}
    </Pressable>
  )
  return (
    <View
      accessibilityRole="toolbar"
      accessibilityLabel="Zoom"
      style={{ position: "absolute", right: 12, bottom: 12, flexDirection: "row", alignItems: "center", gap: 2, padding: 4, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.color.line, backgroundColor: t.color.surface, boxShadow: t.shadow.md }}
    >
      {button("Zoom out", onZoomOut, (c) => <Minus {...I} color={c} />)}
      <Pressable accessibilityRole="button" accessibilityLabel={`Zoom ${Math.round(zoom * 100)}%. Back to 100%`} onPress={onReset} style={{ minWidth: 56, height: 40, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontFamily: t.type.bodyStrong.fontFamily, fontSize: 13, lineHeight: 16, color: t.color.textAccent, fontVariant: ["tabular-nums"] }}>{Math.round(zoom * 100)}%</Text>
      </Pressable>
      {button("Zoom in", onZoomIn, (c) => <Plus {...I} color={c} />)}
      {button("Show everything", onFit, (c) => <Maximize {...I} color={c} />)}
    </View>
  )
}
