import { COVERS, createNotebook, createWhiteboard, WHITEBOARD_TEMPLATES, type NotebookKind, type Paper, type WhiteboardTemplateId } from "@personal/client"
import { useEffect, useState } from "react"
import { Pressable, Text, View } from "react-native"
import { useSession } from "../session/session-provider"
import { useTheme } from "../theme/use-theme"
import { Button } from "../ui/button"
import { Field } from "../ui/field"
import { SegmentedControl } from "../ui/segmented-control"
import { Sheet } from "../ui/sheet"
import { TextField } from "../ui/text-field"
import { useToast } from "../ui/toast-provider"
import { CoverPicker } from "./cover-picker"
import { PaperPicker } from "./paper-picker"

type Props = { open: boolean; onClose: () => void; folderId: string | null; onCreated: (noteId: string) => void }

/** "New notebook" (as on the web): notebook or whiteboard, name, paper and cover, or a whiteboard template. */
export function NewNotebookSheet({ open, onClose, folderId, onCreated }: Props) {
  const t = useTheme()
  const { store } = useSession()
  const { showToast } = useToast()
  const [title, setTitle] = useState("")
  const [kind, setKind] = useState<NotebookKind>("notebook")
  const [paper, setPaper] = useState<Paper>("lined")
  const [cover, setCover] = useState(COVERS[0]!.id)
  const [template, setTemplate] = useState<WhiteboardTemplateId>("blank")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setTitle("")
    setKind("notebook")
    setPaper("lined")
    setCover(COVERS[0]!.id)
    setTemplate("blank")
    setBusy(false)
  }, [open])

  const submit = async () => {
    setBusy(true)
    try {
      const { noteId } =
        kind === "whiteboard"
          ? await createWhiteboard(store, { title: title.trim(), folderId, template })
          : await createNotebook(store, { kind, title: title.trim(), folderId, paper, cover })
      onClose()
      onCreated(noteId)
    } catch (e) {
      console.error("Could not create notebook", e)
      showToast({ message: "Couldn't create it. Try again." })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} label="New notebook" testID="new-notebook">
      <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
        {kind === "whiteboard" ? "New whiteboard" : "New notebook"}
      </Text>
      <SegmentedControl
        label="Kind"
        value={kind}
        options={[
          { value: "notebook", label: "Notebook" },
          { value: "whiteboard", label: "Whiteboard" },
        ]}
        onChange={setKind}
      />
      <Field label="Name">
        <TextField testID="notebook-title" value={title} maxLength={200} placeholder={kind === "whiteboard" ? "Untitled whiteboard" : "Untitled notebook"} onChangeText={setTitle} returnKeyType="done" />
      </Field>
      {kind === "notebook" ? (
        <>
          <Field label="Paper">
            <PaperPicker value={paper} onChange={setPaper} />
          </Field>
          <Field label="Cover">
            <CoverPicker value={cover} onChange={setCover} />
          </Field>
        </>
      ) : (
        <Field label="Start with" hint="An endless board for sticky notes, text and drawing. It syncs like any note.">
          <View accessibilityRole="radiogroup" accessibilityLabel="Start with" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {WHITEBOARD_TEMPLATES.map((x) => {
              const on = template === x.id
              return (
                <Pressable
                  key={x.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${x.label}. ${x.description}`}
                  onPress={() => setTemplate(x.id)}
                  style={{ width: "48%", gap: 2, paddingVertical: 10, paddingHorizontal: 12, borderRadius: t.radius.md, borderWidth: on ? 2 : 1, borderColor: on ? t.color.brandBlue : t.color.line, backgroundColor: t.color.surface }}
                >
                  <Text style={[t.type.bodyStrong, { color: t.color.ink }]}>{x.label}</Text>
                  <Text style={[t.type.meta, { fontSize: 12, lineHeight: 16, color: t.color.inkMuted }]}>{x.description}</Text>
                </Pressable>
              )
            })}
          </View>
        </Field>
      )}
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Button label="Cancel" variant="secondary" size="xl" onPress={onClose} style={{ flex: 1 }} />
        <Button label={kind === "whiteboard" ? "Create whiteboard" : "Create notebook"} size="xl" busy={busy} onPress={() => void submit()} style={{ flex: 2 }} testID="create-notebook" />
      </View>
    </Sheet>
  )
}
