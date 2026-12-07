import { INK_DESIGN_TOKEN, PEN_COLOURS, STICKY_COLOURS, type CanvasController, type RenderItem } from "@personal/client"
import { AlignLeft, Copy, CopyPlus, Pencil, Scissors, Trash2 } from "lucide-react-native"
import type { ReactNode } from "react"
import { Pressable, ScrollView, View } from "react-native"
import { useTheme } from "../theme/use-theme"
import { haptic } from "../ui/haptics"
import { tokenReader } from "./ink-colours"

type Box = { x: number; y: number; w: number; h: number }
const I = { size: 18, strokeWidth: 2 } as const
const BAR_H = 52
const GAP = 14

function BarButton({ label, onPress, icon, danger }: { label: string; onPress: () => void; icon: (c: string) => ReactNode; danger?: boolean }) {
  const t = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({ width: 40, height: 40, borderRadius: t.radius.md, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
    >
      {icon(danger ? t.color.danger : t.color.inkSecondary)}
    </Pressable>
  )
}

function Swatch({ colour, label, on, onPress }: { colour: string; label: string; on: boolean; onPress: () => void }) {
  const t = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4} style={{ width: 32, height: 40, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: 28, height: 28, borderRadius: t.radius.full, borderWidth: 2, borderColor: on ? t.color.brandBlue : "transparent", alignItems: "center", justifyContent: "center" }}>
        <View style={{ width: 22, height: 22, borderRadius: t.radius.full, backgroundColor: colour, borderWidth: 1, borderColor: t.color.line }} />
      </View>
    </Pressable>
  )
}

/**
 * The lasso selection's actions (R1-5): a floating bar kept clear of the selection with colour,
 * edit text, straighten, duplicate, copy, cut and delete. The dashed box and handles are drawn by
 * the canvas; dragging inside the box moves it, the corners resize, the side handle rewraps.
 */
export function SelectionBar({ box, bounds, controller, onEdit }: { box: Box; bounds: { w: number; h: number }; controller: CanvasController; onEdit: (key: string) => void }) {
  const t = useTheme()
  const token = tokenReader(t.color)
  const sel = controller.sel
  const byKey = new Map(controller.items().map((i) => [i.key, i]))
  const picked = sel.items.map((k) => byKey.get(k)).filter((x): x is RenderItem => Boolean(x))
  const stickies = picked.filter((i) => i.t === "sticky")
  const inkLike = sel.strokes.length > 0 || picked.some((i) => i.t === "text" || i.t === "sticker")
  const editable = sel.strokes.length === 0 && picked.length === 1 && (picked[0]!.t === "sticky" || picked[0]!.t === "text") ? picked[0]! : null
  const handwriting = sel.strokes.length >= 2

  const above = box.y - BAR_H - GAP >= 0
  const top = above ? box.y - BAR_H - GAP : Math.min(bounds.h - BAR_H, box.y + box.h + GAP)
  const act = (a: "delete" | "copy" | "duplicate" | "straighten" | "cut") => {
    haptic("tap")
    controller.action(a)
  }

  return (
    <View
      accessibilityRole="toolbar"
      accessibilityLabel="Selection"
      style={{ position: "absolute", left: Math.max(4, Math.min(box.x, bounds.w - 300)), right: 4, top: Math.max(0, top), alignItems: "flex-start" }}
      pointerEvents="box-none"
    >
      <View style={{ maxWidth: "100%", borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.color.line, backgroundColor: t.color.surface, boxShadow: t.shadow.md }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ alignItems: "center", gap: 2, padding: 6 }}>
          {inkLike ? PEN_COLOURS.map((c) => <Swatch key={c.token} label={`Colour: ${c.label}`} colour={token(INK_DESIGN_TOKEN[c.token])} on={false} onPress={() => controller.recolour(c.token, null)} />) : null}
          {stickies.length
            ? STICKY_COLOURS.map((c) => <Swatch key={c.token} label={`Note colour: ${c.label}`} colour={token(c.token)} on={stickies.every((s) => s.colour === c.token)} onPress={() => controller.recolour(null, c.token)} />)
            : null}
          {inkLike || stickies.length ? <View style={{ width: 1, height: 28, marginHorizontal: 2, backgroundColor: t.color.line }} /> : null}
          {editable ? <BarButton label="Edit text" onPress={() => onEdit(editable.key)} icon={(c) => <Pencil {...I} color={c} />} /> : null}
          {handwriting ? <BarButton label="Straighten lines" onPress={() => act("straighten")} icon={(c) => <AlignLeft {...I} color={c} />} /> : null}
          <BarButton label="Duplicate" onPress={() => act("duplicate")} icon={(c) => <CopyPlus {...I} color={c} />} />
          <BarButton label="Copy" onPress={() => act("copy")} icon={(c) => <Copy {...I} color={c} />} />
          <BarButton label="Cut" onPress={() => act("cut")} icon={(c) => <Scissors {...I} color={c} />} />
          <BarButton label="Delete" danger onPress={() => act("delete")} icon={(c) => <Trash2 {...I} color={c} />} />
        </ScrollView>
      </View>
    </View>
  )
}
