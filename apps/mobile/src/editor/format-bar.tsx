import type { EditorCommand, EditorFormatState } from "@personal/core"
import {
  BetweenHorizontalEnd,
  BetweenHorizontalStart,
  BetweenVerticalEnd,
  BetweenVerticalStart,
  Bold,
  Code,
  Heading1,
  Heading2,
  Italic,
  KeyboardOff,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  PanelTop,
  Table,
  Trash2,
} from "lucide-react-native"
import type { ReactNode } from "react"
import { ScrollView, Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"
import { haptic } from "../ui/haptics"
import { PressScale } from "../ui/press-scale"

type Tool = { command: EditorCommand; label: string; icon: (c: string) => ReactNode; active?: boolean; disabled?: boolean }
const I = { size: 20, strokeWidth: 2 } as const
const S = { size: 16, strokeWidth: 2 } as const

type Props = {
  state: EditorFormatState | null
  keyboard: boolean
  onCommand: (command: EditorCommand) => void
}

/**
 * The formatting bar under the note (PhoneEditor), with the same tools as the web toolbar
 * (editor-toolbar.tsx): headings, bold, italic, lists, checklist, code, table. While the cursor
 * is in a table, the table controls show as a row above it (table-bar.tsx). Native buttons: a tap
 * does not take the focus from the note, so the keyboard stays up.
 */
export function FormatBar({ state, keyboard, onCommand }: Props) {
  const t = useTheme()
  const s = state
  const tools: Tool[] = [
    { command: "heading", label: "Heading", icon: (c) => <Heading1 {...I} color={c} />, active: s?.heading },
    { command: "subheading", label: "Subheading", icon: (c) => <Heading2 {...I} color={c} />, active: s?.subheading },
    { command: "bold", label: "Bold", icon: (c) => <Bold {...I} color={c} />, active: s?.bold },
    { command: "italic", label: "Italic", icon: (c) => <Italic {...I} color={c} />, active: s?.italic },
    { command: "checklist", label: "Checklist", icon: (c) => <ListChecks {...I} color={c} />, active: s?.checklist },
    { command: "bulletList", label: "Bulleted list", icon: (c) => <List {...I} color={c} />, active: s?.bulletList },
    { command: "orderedList", label: "Numbered list", icon: (c) => <ListOrdered {...I} color={c} />, active: s?.orderedList },
    { command: "codeBlock", label: "Code block", icon: (c) => <Code {...I} color={c} />, active: s?.codeBlock },
    { command: "insertTable", label: "Insert table", icon: (c) => <Table {...I} color={c} />, disabled: s?.table },
  ]
  if (keyboard) tools.push({ command: "blur", label: "Hide keyboard", icon: (c) => <KeyboardOff {...I} color={c} /> })

  const run = (command: EditorCommand) => {
    haptic("tap")
    onCommand(command)
  }

  return (
    <View style={{ borderTopWidth: 1, borderTopColor: t.color.line, backgroundColor: t.color.surface }}>
      {s?.table ? <TableBar headerRow={s.headerRow} onCommand={run} /> : null}
      <ScrollView
        horizontal
        accessibilityRole="toolbar"
        accessibilityLabel="Formatting"
        keyboardShouldPersistTaps="always"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, justifyContent: "space-between", paddingHorizontal: 8, paddingTop: 6, paddingBottom: 6 }}
      >
        {tools.map((tool) => {
          const ink = tool.active ? t.color.textAccent : t.color.inkSecondary
          return (
            <PressScale
              key={tool.command}
              accessibilityRole="button"
              accessibilityLabel={tool.label}
              accessibilityState={{ selected: tool.active ?? false, disabled: tool.disabled ?? false }}
              disabled={tool.disabled}
              onPress={() => run(tool.command)}
              scaleTo={0.94}
              style={{
                width: 44,
                height: 44,
                borderRadius: t.radius.md,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: tool.active ? t.color.tintBlue : "transparent",
                opacity: tool.disabled ? 0.4 : 1,
              }}
              pressedStyle={{ backgroundColor: tool.active ? t.color.tintBlue : t.color.surfaceSunken }}
            >
              {tool.icon(ink)}
            </PressScale>
          )
        })}
      </ScrollView>
    </View>
  )
}

/** Table controls with labels, as on the web: rows, columns, header row, delete table. Scrolls sideways. */
function TableBar({ headerRow, onCommand }: { headerRow: boolean; onCommand: (c: EditorCommand) => void }) {
  const t = useTheme()
  const actions: { command: EditorCommand; label: string; icon: (c: string) => ReactNode; pressed?: boolean }[] = [
    { command: "addRowBefore", label: "Row above", icon: (c) => <BetweenHorizontalStart {...S} color={c} /> },
    { command: "addRowAfter", label: "Row below", icon: (c) => <BetweenHorizontalEnd {...S} color={c} /> },
    { command: "addColumnBefore", label: "Column left", icon: (c) => <BetweenVerticalStart {...S} color={c} /> },
    { command: "addColumnAfter", label: "Column right", icon: (c) => <BetweenVerticalEnd {...S} color={c} /> },
    { command: "deleteRow", label: "Delete row", icon: (c) => <Minus {...S} color={c} /> },
    { command: "deleteColumn", label: "Delete column", icon: (c) => <Minus {...S} color={c} /> },
    { command: "toggleHeaderRow", label: "Header row", icon: (c) => <PanelTop {...S} color={c} />, pressed: headerRow },
    { command: "deleteTable", label: "Delete table", icon: (c) => <Trash2 {...S} color={c} /> },
  ]
  return (
    <ScrollView
      horizontal
      accessibilityRole="toolbar"
      accessibilityLabel="Table"
      keyboardShouldPersistTaps="always"
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 2, paddingHorizontal: 8, paddingTop: 6 }}
    >
      {actions.map((a) => (
        <PressScale
          key={a.command}
          accessibilityRole="button"
          accessibilityLabel={a.label}
          accessibilityState={a.pressed === undefined ? undefined : { selected: a.pressed }}
          onPress={() => onCommand(a.command)}
          style={{
            height: 44,
            paddingHorizontal: 12,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            borderRadius: t.radius.md,
            backgroundColor: a.pressed ? t.color.tintBlue : "transparent",
          }}
          pressedStyle={{ backgroundColor: a.pressed ? t.color.tintBlue : t.color.surfaceSunken }}
        >
          {a.icon(t.color.textAccent)}
          <Text style={[t.type.bodyStrong, { fontSize: 14, color: t.color.textAccent }]}>{a.label}</Text>
        </PressScale>
      ))}
    </ScrollView>
  )
}
