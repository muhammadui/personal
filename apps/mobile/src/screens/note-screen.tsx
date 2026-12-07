import type { EditorCommand, EditorFormatState } from "@personal/core"
import {
  activeReminderFor,
  cancelReminder,
  docPlainText,
  dueLabel,
  fillFromBuiltIn,
  fillFromTemplate,
  templateById,
  editedLabel,
  folderPath,
  isNotebook,
  isOpenableNote,
  PHONE_NOTE_KINDS,
  moveNoteToFolder,
  setReminder,
  tagsForNote,
  unlockedKey,
  unlockNotebook,
  type Stored,
  type TemplateId,
} from "@personal/client"
import { useRouter } from "expo-router"
import { Bell, CloudOff, Ellipsis, FileStack, FileText, FolderInput, Hash, Lock, Pin, PinOff, Trash2 } from "lucide-react-native"
import { useCallback, useEffect, useRef, useState } from "react"
import { AppState, BackHandler, Keyboard, KeyboardAvoidingView, Platform, Pressable, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useFolders, useNow, useTimeZone } from "../data/screen-hooks"
import { useLiveQuery } from "../data/use-live-query"
import { FormatBar } from "../editor/format-bar"
import { NoteWebEditor, type NoteWebEditorHandle } from "../editor/note-web-editor"
import { useNoteDoc } from "../editor/use-note-doc"
import { NotebookScreen } from "../notebook/notebook-screen"
import { LockedNoteScreen } from "../notes/locked-note-screen"
import { TemplateSheet } from "../notes/template-sheet"
import { DueSheet } from "../pickers/due-sheet"
import { FolderPickerSheet } from "../pickers/folder-picker-sheet"
import { TagPickerSheet } from "../pickers/tag-picker-sheet"
import { useSession, useSyncStatus } from "../session/session-provider"
import { useTheme } from "../theme/use-theme"
import { BackHeader } from "../ui/back-header"
import { EmptyState } from "../ui/empty-state"
import { haptic } from "../ui/haptics"
import { IconButton } from "../ui/icon-button"
import { List } from "../ui/list"
import { RowButton } from "../ui/row-button"
import { Screen } from "../ui/screen"
import { Sheet } from "../ui/sheet"
import { useToast } from "../ui/toast-provider"

const I = { size: 20, strokeWidth: 2 } as const

/** PhoneEditor, with PhoneLocked in front of locked notes. */
export function NoteScreen({ noteId }: { noteId: string }) {
  const { store } = useSession()
  const router = useRouter()
  const note = useLiveQuery<Stored<"notes"> | null | undefined>(async () => (await store.db.notes.get(noteId)) ?? null, [store, noteId], undefined)
  /** The note key while a locked note is open; forgotten when the app goes to the background. */
  const [key, setKey] = useState<CryptoKey | undefined>(() => unlockedKey(noteId))
  const back = useCallback(() => (router.canGoBack() ? router.back() : router.replace("/notes")), [router])

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") setKey(undefined)
    })
    return () => sub.remove()
  }, [])

  useEffect(() => {
    if (note && !note.deleted_at && isOpenableNote(note, PHONE_NOTE_KINDS)) void store.update("notes", note.id, { last_opened_at: new Date().toISOString() })
    // Only when a note is opened, not on every change to it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, note?.id])

  if (note === undefined) return <View style={{ flex: 1 }} />
  if (note === null || note.deleted_at) {
    return (
      <Screen header={<BackHeader label="Notes" />}>
        <EmptyState icon={(c) => <FileText size={24} strokeWidth={2} color={c} />} title={note === null ? "This note is not on this phone" : "This note was deleted"}>
          {note === null ? "It may still be syncing." : "Restore it from Trash if you need it back."}
        </EmptyState>
      </Screen>
    )
  }
  // A kind of note from a newer version of the app: not opened here.
  if (!isOpenableNote(note, PHONE_NOTE_KINDS)) {
    return (
      <Screen header={<BackHeader label="Notes" />}>
        <EmptyState icon={(c) => <FileText size={24} strokeWidth={2} color={c} />} title={note.title || "Untitled"}>
          Update the app to open this note.
        </EmptyState>
      </Screen>
    )
  }
  const book = isNotebook(note)
  if (note.locked && !key) {
    const noun = note.kind === "whiteboard" ? "whiteboard" : book ? "notebook" : "note"
    return <LockedNoteScreen note={note} onUnlock={setKey} onBack={back} noun={noun} {...(book ? { unlock: (n: Stored<"notes">, pin: string) => unlockNotebook(store, n, pin) } : {})} />
  }
  if (book) return <NotebookScreen note={note} cryptoKey={note.locked ? key : undefined} onBack={back} />
  return <NoteEditorScreen note={note} cryptoKey={note.locked ? key : undefined} onBack={back} />
}

type OpenSheet = null | "menu" | "tags" | "folder" | "reminder" | "template"

function NoteEditorScreen({ note, cryptoKey, onBack }: { note: Stored<"notes">; cryptoKey: CryptoKey | undefined; onBack: () => void }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const { store } = useSession()
  const sync = useSyncStatus()
  const timeZone = useTimeZone()
  const now = useNow()
  const { folders } = useFolders()
  const { showToast } = useToast()
  const { state, flush: flushTitle } = useNoteDoc(store, note.id, cryptoKey)
  const editor = useRef<NoteWebEditorHandle>(null)
  const [format, setFormat] = useState<EditorFormatState | null>(null)
  const [keyboard, setKeyboard] = useState(false)
  const [sheet, setSheet] = useState<OpenSheet>(null)
  const reminder = useLiveQuery(() => activeReminderFor(store.db, note.id), [store, note.id], undefined)
  const tags = useLiveQuery(() => tagsForNote(store.db, note.id), [store, note.id], [] as Stored<"tags">[])
  /** An empty note offers the templates (R0-7); a locked note never does. */
  const [docEmpty, setDocEmpty] = useState(false)
  const doc = state.status === "ready" ? state.doc : null
  useEffect(() => {
    if (!doc) return
    const check = () => setDocEmpty(docPlainText(doc) === "")
    check()
    doc.on("update", check)
    return () => doc.off("update", check)
  }, [doc])
  const canTemplate = docEmpty && !note.locked

  /** Every typed edit is in the store and the title is written: before leaving or backgrounding. */
  const flush = useCallback(async () => {
    await editor.current?.flush()
    await flushTitle()
  }, [flushTitle])
  const leave = useCallback(() => {
    void flush().finally(onBack)
  }, [flush, onBack])

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () => setKeyboard(true))
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setKeyboard(false))
    const app = AppState.addEventListener("change", (s) => {
      if (s !== "active") void flush()
    })
    const hardwareBack = BackHandler.addEventListener("hardwareBackPress", () => {
      leave()
      return true
    })
    return () => {
      show.remove()
      hide.remove()
      app.remove()
      hardwareBack.remove()
    }
  }, [flush, leave])

  const command = (c: EditorCommand) => editor.current?.command(c)
  const path = folderPath(folders, note.folder_id)
  const pathText = path.map((f) => f.name).join(" / ")
  const offline = !sync.online || sync.needsSignIn

  const pickTemplate = async (pick: { builtIn: Exclude<TemplateId, "blank"> } | { own: string }) => {
    setSheet(null)
    if (!doc) return
    const r = "builtIn" in pick ? fillFromBuiltIn(doc, templateById(pick.builtIn).build(new Date(), timeZone)!) : await fillFromTemplate(store, pick.own, doc)
    if (!r.ok) showToast({ message: r.message })
    else haptic("tap")
  }

  const remove = async () => {
    setSheet(null)
    haptic("warning")
    await flush()
    if (reminder) await cancelReminder(store, reminder.id)
    await store.remove("notes", note.id)
    showToast({ message: "Moved to Trash", actionLabel: "Undo", onAction: () => void store.restore("notes", note.id) })
    onBack()
  }

  const header = (
    <BackHeader
      label="Notes"
      onBack={leave}
      actions={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
          <View accessibilityRole="text" style={{ flexDirection: "row", alignItems: "center", gap: 4, marginRight: 4 }}>
            {offline ? <CloudOff size={16} strokeWidth={2} color={t.color.warn} /> : null}
            <Text style={[t.type.meta, { fontSize: 12, color: offline ? t.color.warnInk : t.color.success }]}>{offline ? "Saved on this phone" : "Saved"}</Text>
          </View>
          {note.locked ? (
            <View accessible accessibilityLabel="Locked note" style={{ paddingHorizontal: 4 }}>
              <Lock size={18} strokeWidth={2} color={t.color.inkMuted} />
            </View>
          ) : null}
          <IconButton
            plain
            label={note.pinned ? "Unpin" : "Pin"}
            testID="note-pin"
            onPress={() => {
              haptic("tap")
              void store.update("notes", note.id, { pinned: !note.pinned })
            }}
            icon={(c) => (note.pinned ? <Pin {...I} color={t.color.textAccent} /> : <PinOff {...I} color={c} />)}
          />
          <IconButton plain label="Reminder" onPress={() => setSheet("reminder")} icon={(c) => <Bell {...I} color={reminder ? t.color.textAccent : c} />} />
          <IconButton plain label="More" testID="note-more" onPress={() => setSheet("menu")} icon={(c) => <Ellipsis {...I} color={c} />} />
        </View>
      }
    />
  )

  return (
    <View testID="note-screen" style={{ flex: 1, backgroundColor: t.color.surface }}>
      {header}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        {keyboard ? null : (
          <View style={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8, gap: 8, borderTopWidth: 1, borderTopColor: t.color.line }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={[t.type.meta, { color: t.color.inkMuted }]}>{editedLabel(note.updated_at, now, timeZone)}</Text>
              {pathText ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`In ${pathText}. Move to another folder`} onPress={() => setSheet("folder")} style={{ flexShrink: 1 }}>
                  <Text numberOfLines={1} style={[t.type.meta, { color: t.color.inkMuted }]}>
                    · {pathText}
                  </Text>
                </Pressable>
              ) : null}
            </View>
            {reminder ? (
              <Text style={[t.type.meta, { color: t.color.textAccent }]}>Reminder {dueLabel(reminder.fire_at, true, now, timeZone)}</Text>
            ) : null}
            {canTemplate ? (
              <Pressable
                accessibilityRole="button"
                testID="note-template"
                onPress={() => setSheet("template")}
                hitSlop={10}
                style={({ pressed }) => ({ height: 24, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, marginLeft: -6, borderRadius: t.radius.sm, backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
              >
                <FileStack size={14} strokeWidth={2} color={t.color.textAccent} />
                <Text style={[t.type.meta, { fontSize: 13, fontFamily: t.type.bodyStrong.fontFamily, color: t.color.textAccent }]}>Start from a template</Text>
              </Pressable>
            ) : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              {tags.map((tag) => (
                <View key={tag.id} style={{ height: 24, paddingHorizontal: 8, borderRadius: t.radius.sm, backgroundColor: t.color.tintBlue, justifyContent: "center" }}>
                  <Text style={[t.type.meta, { fontSize: 12, fontFamily: t.type.bodyStrong.fontFamily, color: t.color.textAccent }]}>#{tag.name}</Text>
                </View>
              ))}
              <Pressable
                accessibilityRole="button"
                testID="note-tags"
                onPress={() => setSheet("tags")}
                hitSlop={10}
                style={({ pressed }) => ({ height: 24, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, borderRadius: t.radius.sm, backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
              >
                <Hash size={14} strokeWidth={2} color={t.color.textAccent} />
                <Text style={[t.type.meta, { fontSize: 13, fontFamily: t.type.bodyStrong.fontFamily, color: t.color.textAccent }]}>{tags.length ? "Edit tags" : "Add tag"}</Text>
              </Pressable>
            </View>
          </View>
        )}
        <View style={{ flex: 1 }}>
          {state.status === "ready" ? (
            <NoteWebEditor ref={editor} doc={state.doc} focus={state.empty} onState={setFormat} />
          ) : state.status === "failed" ? (
            <Text style={[t.type.body, { color: t.color.inkFaint, padding: 20 }]}>This note couldn't be opened on this phone.</Text>
          ) : null}
        </View>
        <View style={{ paddingBottom: keyboard ? 0 : insets.bottom, backgroundColor: t.color.surface }}>
          <FormatBar state={format} keyboard={keyboard} onCommand={command} />
        </View>
      </KeyboardAvoidingView>

      <Sheet open={sheet === "menu"} onClose={() => setSheet(null)} label="Note options">
        <Text accessibilityRole="header" numberOfLines={1} style={[t.type.title3, { color: t.color.ink }]}>
          {note.title || "Untitled"}
        </Text>
        <List>
          <RowButton label={note.pinned ? "Unpin" : "Pin to top"} icon={(c) => (note.pinned ? <PinOff {...I} color={c} /> : <Pin {...I} color={c} />)} chevron={false} onPress={() => {
            setSheet(null)
            void store.update("notes", note.id, { pinned: !note.pinned })
          }} />
          {canTemplate ? <RowButton label="Start from a template" icon={(c) => <FileStack {...I} color={c} />} onPress={() => setSheet("template")} /> : null}
          <RowButton label="Move to folder" testID="note-move" value={pathText || "None"} icon={(c) => <FolderInput {...I} color={c} />} onPress={() => setSheet("folder")} />
          <RowButton label="Tags" value={tags.length ? tags.map((x) => `#${x.name}`).join(" ") : "None"} icon={(c) => <Hash {...I} color={c} />} onPress={() => setSheet("tags")} />
          <RowButton label="Move to Trash" danger chevron={false} icon={(c) => <Trash2 {...I} color={c} />} onPress={() => void remove()} />
        </List>
      </Sheet>
      <TemplateSheet open={sheet === "template"} onClose={() => setSheet(null)} onPickBuiltIn={(id) => void pickTemplate({ builtIn: id })} onPickOwn={(id) => void pickTemplate({ own: id })} />
      {sheet === "tags" ? <TagPickerSheet open onClose={() => setSheet(null)} kind="note" itemId={note.id} /> : null}
      <FolderPickerSheet
        open={sheet === "folder"}
        onClose={() => setSheet(null)}
        title="Move to folder"
        value={note.folder_id ?? null}
        noneLabel="Not in a folder"
        onPick={(folderId) => void moveNoteToFolder(store, note.id, folderId).catch((e: unknown) => console.error("Could not move note", e))}
      />
      {sheet === "reminder" ? (
        <DueSheet
          open
          mode="reminder"
          onClose={() => setSheet(null)}
          timeZone={timeZone}
          initial={{ dueAt: reminder?.fire_at ?? null, hasTime: true, reminder: "at" }}
          onSave={(v) => {
            const title = note.title || "Note"
            const write = v.dueAt ? setReminder(store, { type: "note", id: note.id, title }, v.dueAt, timeZone) : reminder ? cancelReminder(store, reminder.id) : Promise.resolve()
            void write.catch((e: unknown) => console.error("Could not save reminder", e))
          }}
        />
      ) : null}
    </View>
  )
}
