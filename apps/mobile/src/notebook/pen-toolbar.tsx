import { HIGHLIGHTER_COLOURS, INK_DESIGN_TOKEN, PEN_COLOURS, STICKY_COLOURS, THICKNESS_LABELS, stickerFor, type CanvasTool, type PenState, type Thickness } from "@personal/client"
import { Eraser, Hand, Highlighter, LassoSelect, Pen, Ruler, Sticker, StickyNote, Type } from "lucide-react-native"
import type { ReactNode } from "react"
import { Pressable, ScrollView, Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"
import { haptic } from "../ui/haptics"
import { tokenReader } from "./ink-colours"
import { StickerIcon } from "./sticker-icon"

const I = { size: 20, strokeWidth: 2 } as const
type ToolDef = { id: CanvasTool; label: string; icon: (c: string) => ReactNode }

const WRITE: ToolDef[] = [
  { id: "pen", label: "Pen", icon: (c) => <Pen {...I} color={c} /> },
  { id: "highlighter", label: "Highlighter", icon: (c) => <Highlighter {...I} color={c} /> },
  { id: "eraser", label: "Eraser", icon: (c) => <Eraser {...I} color={c} /> },
  { id: "ruler", label: "Ruler", icon: (c) => <Ruler {...I} color={c} /> },
  { id: "lasso", label: "Select", icon: (c) => <LassoSelect {...I} color={c} /> },
]
const ADD: ToolDef[] = [
  { id: "sticky", label: "Sticky note", icon: (c) => <StickyNote {...I} color={c} /> },
  { id: "text", label: "Text box", icon: (c) => <Type {...I} color={c} /> },
  { id: "sticker", label: "Sticker", icon: (c) => <Sticker {...I} color={c} /> },
]
const HAND: ToolDef = { id: "hand", label: "Hand", icon: (c) => <Hand {...I} color={c} /> }
const DOT_PX: Record<Thickness, number> = { 1: 4, 2: 8, 3: 12 }

function Divider() {
  const t = useTheme()
  return <View style={{ width: 1, height: 28, marginHorizontal: 2, backgroundColor: t.color.line }} />
}

function Swatch({ colour, label, on, onPress, border }: { colour: string; label: string; on: boolean; onPress: () => void; border: string }) {
  const t = useTheme()
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={label} onPress={onPress} hitSlop={6} style={{ width: 36, height: 44, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: 32, height: 32, borderRadius: t.radius.full, borderWidth: 2, borderColor: on ? t.color.brandBlue : "transparent", alignItems: "center", justifyContent: "center" }}>
        <View style={{ width: 24, height: 24, borderRadius: t.radius.full, backgroundColor: colour, borderWidth: 1, borderColor: border }} />
      </View>
    </Pressable>
  )
}

/**
 * The notebook toolbar on the phone (Notebook.md; the web's bar laid out as rows): writing tools,
 * Select, things to add and on a whiteboard the hand; under them, the chosen tool's options
 * (colour, thickness, eraser part or whole, note colour, sticker).
 */
export function PenToolbar({ pen, onChange, whiteboard, onStickers }: { pen: PenState; onChange: (change: Partial<PenState>) => void; whiteboard: boolean; onStickers: () => void }) {
  const t = useTheme()
  const token = tokenReader(t.color)
  const inking = pen.tool === "pen" || pen.tool === "highlighter" || pen.tool === "ruler" || pen.tool === "text"
  const colours = pen.tool === "highlighter" ? HIGHLIGHTER_COLOURS : PEN_COLOURS
  const colour = pen.tool === "highlighter" ? pen.highlighterColour : pen.penColour
  const thickness = pen.tool === "highlighter" ? pen.highlighterThickness : pen.tool === "eraser" ? pen.eraserThickness : pen.penThickness
  const sized = pen.tool === "pen" || pen.tool === "highlighter" || pen.tool === "eraser" || pen.tool === "ruler"
  const setThickness = (v: Thickness) => onChange(pen.tool === "highlighter" ? { highlighterThickness: v } : pen.tool === "eraser" ? { eraserThickness: v } : { penThickness: v })

  const tool = (d: ToolDef) => {
    const on = pen.tool === d.id
    return (
      <Pressable
        key={d.id}
        accessibilityRole="button"
        accessibilityLabel={d.label}
        accessibilityState={{ selected: on }}
        testID={`tool-${d.id}`}
        onPress={() => {
          haptic("tap")
          onChange({ tool: d.id })
          if (d.id === "sticker") onStickers()
        }}
        style={({ pressed }) => ({ width: 44, height: 44, borderRadius: t.radius.md, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.color.tintBlue : pressed ? t.color.surfaceSunken : "transparent" })}
      >
        {d.icon(on ? t.color.textAccent : t.color.inkSecondary)}
      </Pressable>
    )
  }

  const options: ReactNode[] = []
  if (pen.tool === "eraser")
    options.push(
      <View key="eraser" accessibilityRole="radiogroup" accessibilityLabel="Eraser" style={{ flexDirection: "row", gap: 4 }}>
        {(
          [
            ["partial", "Part", "Erase part of a stroke"],
            ["stroke", "Whole", "Erase whole strokes"],
          ] as const
        ).map(([mode, text, label]) => (
          <Pressable
            key={mode}
            accessibilityRole="radio"
            accessibilityState={{ checked: pen.eraserMode === mode }}
            accessibilityLabel={label}
            onPress={() => onChange({ eraserMode: mode })}
            style={{ minWidth: 52, height: 36, paddingHorizontal: 8, borderRadius: t.radius.md, alignItems: "center", justifyContent: "center", backgroundColor: pen.eraserMode === mode ? t.color.surfaceSunken : "transparent" }}
          >
            <Text style={{ fontFamily: t.type.bodyStrong.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.inkSecondary }}>{text}</Text>
          </Pressable>
        ))}
      </View>,
    )
  if (inking)
    options.push(
      <View key="colour" accessibilityRole="radiogroup" accessibilityLabel="Colour" style={{ flexDirection: "row" }}>
        {colours.map((c) => (
          <Swatch
            key={c.token}
            label={c.label}
            colour={token(INK_DESIGN_TOKEN[c.token])}
            border={t.color.line}
            on={colour === c.token}
            onPress={() => onChange(pen.tool === "highlighter" ? { highlighterColour: c.token } : { penColour: c.token })}
          />
        ))}
      </View>,
    )
  if (pen.tool === "sticky")
    options.push(
      <View key="sticky" accessibilityRole="radiogroup" accessibilityLabel="Note colour" style={{ flexDirection: "row" }}>
        {STICKY_COLOURS.map((c) => (
          <Swatch key={c.token} label={c.label} colour={token(c.token)} border={t.color.lineControl} on={pen.stickyColour === c.token} onPress={() => onChange({ stickyColour: c.token })} />
        ))}
      </View>,
    )
  if (pen.tool === "sticker") {
    const s = stickerFor(pen.sticker)
    options.push(
      <Pressable key="sticker" accessibilityRole="button" accessibilityLabel={`Sticker: ${s.label}. Choose another`} onPress={onStickers} style={{ height: 44, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 8 }}>
        <StickerIcon id={s.id} size={26} />
        <Text style={[t.type.meta, { color: t.color.textAccent }]}>Choose sticker</Text>
      </Pressable>,
    )
  }
  if (sized)
    options.push(
      <View key="size" accessibilityRole="radiogroup" accessibilityLabel={pen.tool === "eraser" ? "Eraser size" : "Thickness"} style={{ flexDirection: "row", gap: 2 }}>
        {([1, 2, 3] as const).map((v) => (
          <Pressable
            key={v}
            accessibilityRole="radio"
            accessibilityState={{ checked: thickness === v }}
            accessibilityLabel={THICKNESS_LABELS[v]}
            onPress={() => setThickness(v)}
            style={{ width: 40, height: 36, borderRadius: t.radius.md, alignItems: "center", justifyContent: "center", backgroundColor: thickness === v ? t.color.surfaceSunken : "transparent" }}
          >
            <View style={{ width: DOT_PX[v], height: DOT_PX[v], borderRadius: t.radius.full, backgroundColor: t.color.ink }} />
          </Pressable>
        ))}
      </View>,
    )

  return (
    <View accessibilityRole="toolbar" accessibilityLabel="Pen tools" style={{ backgroundColor: t.color.surface, borderBottomWidth: 1, borderBottomColor: t.color.line }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 4 }}>
        {WRITE.map(tool)}
        <Divider />
        {ADD.map(tool)}
        {whiteboard ? tool(HAND) : null}
      </ScrollView>
      {options.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ alignItems: "center", gap: 6, paddingHorizontal: 8, paddingBottom: 4 }}>
          {options.flatMap((o, i) => (i ? [<Divider key={`d${i}`} />, o] : [o]))}
        </ScrollView>
      ) : null}
    </View>
  )
}
