import { SENSITIVITY_OPTIONS, type PenState, type Stored } from "@personal/client"
import { FolderInput, Star, Trash2 } from "lucide-react-native"
import { Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"
import { Field } from "../ui/field"
import { SegmentedControl } from "../ui/segmented-control"
import { Sheet } from "../ui/sheet"
import { Switch } from "../ui/switch"
import { CoverPicker } from "./cover-picker"
import { SheetRow } from "./sheet-row"

const I = { size: 20, strokeWidth: 2 } as const

type Props = {
  open: boolean
  onClose: () => void
  note: Stored<"notes">
  folderLabel: string
  pen: PenState
  onPenChange: (change: Partial<PenState>) => void
  onCover: (id: string) => void
  onMove: () => void
  onToggleFavourite: () => void
  onDelete: () => void
}

function SwitchRow({ label, detail, checked, onChange }: { label: string; detail: string; checked: boolean; onChange: (v: boolean) => void }) {
  const t = useTheme()
  return (
    <View style={{ minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[t.type.bodyStrong, { color: t.color.ink }]}>{label}</Text>
        <Text style={[t.type.meta, { fontSize: 12, lineHeight: 16, color: t.color.inkMuted }]}>{detail}</Text>
      </View>
      <Switch checked={checked} label={label} onChange={onChange} />
    </View>
  )
}

/**
 * The notebook's More menu on the phone: cover, folder, favourite, delete, pen pressure
 * sensitivity, and the shape and scribble switches. (Export to PDF, Present and locking are on the
 * web; a notebook locked there opens here with its PIN.)
 */
export function NotebookActionsSheet({ open, onClose, note, folderLabel, pen, onPenChange, onCover, onMove, onToggleFavourite, onDelete }: Props) {
  const t = useTheme()
  const whiteboard = note.kind === "whiteboard"
  const noun = whiteboard ? "whiteboard" : "notebook"
  return (
    <Sheet open={open} onClose={onClose} label={`${whiteboard ? "Whiteboard" : "Notebook"} actions`} testID="notebook-actions">
      <Text accessibilityRole="header" numberOfLines={1} style={[t.type.title3, { color: t.color.ink }]}>
        {note.title || `Untitled ${noun}`}
      </Text>
      {!whiteboard ? (
        <Field label="Cover">
          <CoverPicker value={note.cover ?? "cover-navy"} onChange={onCover} />
        </Field>
      ) : null}
      <View>
        <SheetRow icon={(c) => <FolderInput {...I} color={c} />} label="Move to folder" detail={folderLabel || "Not in a folder"} onPress={onMove} />
        <SheetRow icon={(c) => <Star {...I} color={c} />} label={note.favourite ? "Remove from favourites" : "Add to favourites"} onPress={onToggleFavourite} />
        <SheetRow icon={(c) => <Trash2 {...I} color={c} />} label={`Delete ${noun}`} detail="Moves to Trash for 30 days" danger onPress={onDelete} />
      </View>
      <Field label="Pen pressure sensitivity" hint="For pens that sense pressure. This phone only.">
        <SegmentedControl label="Pen pressure sensitivity" value={pen.sensitivity} options={[...SENSITIVITY_OPTIONS]} onChange={(v) => onPenChange({ sensitivity: v })} />
      </Field>
      <SwitchRow label="Hold to make shapes" detail="Draw a line, box, circle, triangle or arrow and hold still at the end to tidy it." checked={pen.shapeSnap} onChange={(on) => onPenChange({ shapeSnap: on })} />
      <SwitchRow label="Scribble to erase" detail="Scribble back and forth over ink with the pen to rub it out." checked={pen.scribbleErase} onChange={(on) => onPenChange({ scribbleErase: on })} />
    </Sheet>
  )
}
