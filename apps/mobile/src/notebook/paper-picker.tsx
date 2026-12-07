import { PAPERS, paperGeometry, type Paper } from "@personal/client"
import { Pressable, Text, View } from "react-native"
import Svg, { Circle, Line } from "react-native-svg"
import { useTheme } from "../theme/use-theme"

const W = 42
const H = 56

/** A small preview of a paper style, from the same geometry the page draws (an A4 page, spacing doubled so lines show). */
function PaperPreview({ paper }: { paper: Paper }) {
  const t = useTheme()
  const pw = 595.28
  const ph = 841.89
  const geo = paperGeometry(paper, pw, ph, paper === "blank" ? null : (paper === "grid" || paper === "dotted" ? 17 : 22) * 2.4)
  const k = W / pw
  return (
    <View style={{ width: W, height: H, borderWidth: 1, borderColor: t.color.line, borderRadius: t.radius.sm, backgroundColor: t.color.surface, overflow: "hidden" }}>
      <Svg width={W} height={H}>
        {geo.lines.map((l, i) => (
          <Line key={i} x1={l.x1 * k} y1={l.y1 * k} x2={l.x2 * k} y2={l.y2 * k} stroke={t.color.lineControl} strokeOpacity={l.strong ? 0.9 : 0.45} strokeWidth={l.strong ? 1 : 0.75} />
        ))}
        {geo.dots.map((d, i) => (
          <Circle key={i} cx={d.x * k} cy={d.y * k} r={0.8} fill={t.color.lineControl} />
        ))}
      </Svg>
    </View>
  )
}

/** Paper choice for a page or a new notebook: blank, lined, grid, dotted and the rest, each with a preview. */
export function PaperPicker({ value, onChange, label = "Paper" }: { value: Paper; onChange: (p: Paper) => void; label?: string }) {
  const t = useTheme()
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {PAPERS.map((p) => {
        const on = value === p.value
        return (
          <Pressable
            key={p.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={p.label}
            onPress={() => onChange(p.value)}
            style={{ width: 60, alignItems: "center", gap: 6, padding: 6, borderRadius: t.radius.md, borderWidth: on ? 2 : 1, borderColor: on ? t.color.brandBlue : t.color.line, backgroundColor: t.color.surface }}
          >
            <PaperPreview paper={p.value} />
            <Text style={{ fontFamily: t.type.bodyStrong.fontFamily, fontSize: 12, lineHeight: 16, color: on ? t.color.textAccent : t.color.inkSecondary }}>{p.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}
