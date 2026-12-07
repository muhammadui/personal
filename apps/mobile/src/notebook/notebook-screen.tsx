import { addPage, applyTemplate, deleteItem, deletePage, folderPath, listPages, moveNoteToFolder, movePage, restorePage, setBookmark, templateSize, type Stored, type WhiteboardTemplateId } from "@personal/client"
import { UNITS_PER_PT } from "@personal/core"
import { Bookmark, BookmarkCheck, CloudOff, Ellipsis, Lock, Redo2, Settings2, Undo2 } from "lucide-react-native"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AppState, BackHandler, KeyboardAvoidingView, Text, TextInput, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useFolders } from "../data/screen-hooks"
import { useLiveQuery } from "../data/use-live-query"
import { FolderPickerSheet } from "../pickers/folder-picker-sheet"
import { useSession, useSyncStatus } from "../session/session-provider"
import { useTheme } from "../theme/use-theme"
import { BackHeader } from "../ui/back-header"
import { Button } from "../ui/button"
import { haptic } from "../ui/haptics"
import { IconButton } from "../ui/icon-button"
import { useToast } from "../ui/toast-provider"
import { NotebookActionsSheet } from "./notebook-actions-sheet"
import { PageCanvas, type CanvasApi } from "./page-canvas"
import { PageSheet } from "./page-sheet"
import { PageStrip } from "./page-strip"
import { usePageThumbs } from "./page-thumbs"
import { PenToolbar } from "./pen-toolbar"
import { flip, now } from "./perf"
import { SelectionBar } from "./selection-bar"
import { StickerSheet } from "./sticker-sheet"
import { TextEditBar } from "./text-edit-bar"
import { TOOL_HINTS } from "./tool-hints"
import { usePageDocs } from "./use-page-docs"
import { usePenState } from "./use-pen"
import { ZoomControls } from "./zoom-controls"

const I = { size: 20, strokeWidth: 2 } as const
type OpenSheet = null | "menu" | "page" | "stickers" | "folder"

/**
 * A notebook or whiteboard on the phone (R1-2..R1-8; Notebook.md): header with undo and redo, the
 * pen toolbar, the page to draw on, and the page strip. Every change goes through
 * @personal/client (records through the Store, ink through the page's Yjs doc); nothing here talks
 * to the network.
 */
export function NotebookScreen({ note, cryptoKey, onBack }: { note: Stored<"notes">; cryptoKey: CryptoKey | undefined; onBack: () => void }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const { store } = useSession()
  const sync = useSyncStatus()
  const { showToast } = useToast()
  const { folders } = useFolders()
  const [pen, setPen] = usePenState()
  const whiteboard = note.kind === "whiteboard"
  const noun = whiteboard ? "whiteboard" : "notebook"

  const [sheet, setSheet] = useState<OpenSheet>(null)
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false)
  const [title, setTitle] = useState(note.title)
  const [undoState, setUndoState] = useState({ undo: false, redo: false })
  const [editing, setEditing] = useState<string | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const canvasApi = useRef<CanvasApi | null>(null)

  useEffect(() => setTitle(note.title), [note.title])

  const pages = useLiveQuery(() => listPages(store, note.id), [store, note.id], null as Stored<"note_pages">[] | null)
  const list = useMemo(() => pages ?? [], [pages])
  const currentId = chosen && list.some((p) => p.id === chosen) ? chosen : (list[0]?.id ?? null)
  const index = list.findIndex((p) => p.id === currentId)
  const page = index >= 0 ? list[index]! : null

  const docs = usePageDocs(
    store,
    list.map((p) => p.id),
    currentId,
    note.locked ? cryptoKey : undefined,
  )
  const thumbs = usePageThumbs(store, note, list)
  const select = useCallback((id: string) => {
    if (id === currentId) return
    flip.startedAt = now()
    setEditing(null)
    setChosen(id)
  }, [currentId])

  // Undo / redo availability for the current page.
  useEffect(() => {
    const um = docs.undo
    if (!um) {
      setUndoState({ undo: false, redo: false })
      return
    }
    const update = () => setUndoState({ undo: um.undoStack.length > 0, redo: um.redoStack.length > 0 })
    update()
    um.on("stack-item-added", update)
    um.on("stack-item-popped", update)
    um.on("stack-cleared", update)
    return () => {
      um.off("stack-item-added", update)
      um.off("stack-item-popped", update)
      um.off("stack-cleared", update)
    }
  }, [docs.undo])

  // Thumbnails follow local ink a moment after drawing stops.
  useEffect(() => {
    const doc = docs.doc
    if (!doc) return
    const onUpdate = () => thumbs.changed()
    doc.on("update", onUpdate)
    return () => doc.off("update", onUpdate)
  }, [docs.doc, thumbs])

  const saveTitle = useCallback(() => {
    const clean = title.trim().slice(0, 200)
    if (clean !== note.title) void store.update("notes", note.id, { title: clean })
  }, [title, note.title, note.id, store])

  /** Everything drawn is in the store and the name is written: before leaving or backgrounding. */
  const flush = useCallback(async () => {
    saveTitle()
    await docs.flush()
  }, [saveTitle, docs])
  const leave = useCallback(() => void flush().finally(onBack), [flush, onBack])

  useEffect(() => {
    const app = AppState.addEventListener("change", (s) => {
      if (s !== "active") void flush()
    })
    const hardwareBack = BackHandler.addEventListener("hardwareBackPress", () => {
      if (editing) {
        setEditing(null)
        return true
      }
      leave()
      return true
    })
    return () => {
      app.remove()
      hardwareBack.remove()
    }
  }, [flush, leave, editing])

  const path = folderPath(folders, note.folder_id)
  const pathText = path.map((f) => f.name).join(" / ")
  const offline = !sync.online || sync.needsSignIn
  const pageLabel = whiteboard ? "Whiteboard" : `Page ${index + 1} of ${list.length}`

  const add = async () => {
    const r = await addPage(store, note.id, { after: currentId })
    if (r.ok) select(r.value)
    else showToast({ message: r.message })
  }
  const move = async (id: string, after: string | null) => {
    const r = await movePage(store, id, after)
    if (!r.ok) showToast({ message: r.message })
  }
  const removePage = async () => {
    if (!page || list.length <= 1) return
    setSheet(null)
    haptic("warning")
    const next = list[index + 1] ?? list[index - 1]
    await deletePage(store, page.id)
    if (next) select(next.id)
    const id = page.id
    showToast({ message: `Page ${index + 1} moved to Trash`, actionLabel: "Undo", onAction: () => void restorePage(store, id).then(() => select(id)) })
  }
  const remove = async () => {
    setSheet(null)
    haptic("warning")
    await flush()
    await store.remove("notes", note.id)
    showToast({ message: "Moved to Trash", actionLabel: "Undo", onAction: () => void store.restore("notes", note.id) })
    onBack()
  }
  const addTemplate = (id: WhiteboardTemplateId) => {
    const doc = docs.doc
    const centre = canvasApi.current?.centre()
    if (!doc || !centre) return
    const size = templateSize(id)
    applyTemplate(doc, id, { x: Math.round(centre.x - (size.w * UNITS_PER_PT) / 2), y: Math.round(centre.y - (size.h * UNITS_PER_PT) / 2) })
  }
  const finishEdit = (empty: boolean) => {
    const doc = docs.doc
    const it = editing ? canvasApi.current?.controller.items().find((i) => i.key === editing) : undefined
    if (doc && it && empty && it.t === "text") deleteItem(doc, it.key)
    setEditing(null)
  }
  const editItem = editing ? canvasApi.current?.controller.items().find((i) => i.key === editing) : undefined

  const header = (
    <BackHeader
      label="Notes"
      onBack={leave}
      actions={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 0 }}>
          <View accessibilityRole="text" style={{ flexDirection: "row", alignItems: "center", gap: 4, marginRight: 2 }}>
            {offline ? <CloudOff size={16} strokeWidth={2} color={t.color.warn} /> : null}
            <Text style={[t.type.meta, { fontSize: 12, color: offline ? t.color.warnInk : t.color.success }]}>{offline ? "On this phone" : "Saved"}</Text>
          </View>
          {note.locked ? (
            <View accessible accessibilityLabel={`Locked ${noun}`} style={{ paddingHorizontal: 2 }}>
              <Lock size={16} strokeWidth={2} color={t.color.inkMuted} />
            </View>
          ) : null}
          <IconButton plain label="Undo" testID="nb-undo" onPress={() => docs.undo?.undo()} icon={(c) => <Undo2 {...I} color={undoState.undo ? c : t.color.line} />} />
          <IconButton plain label="Redo" testID="nb-redo" onPress={() => docs.undo?.redo()} icon={(c) => <Redo2 {...I} color={undoState.redo ? c : t.color.line} />} />
          {page && !whiteboard ? (
            <IconButton
              plain
              label={page.bookmarked ? "Remove bookmark" : "Bookmark page"}
              onPress={() => {
                haptic("tap")
                void setBookmark(store, page.id, !page.bookmarked)
              }}
              icon={(c) => (page.bookmarked ? <BookmarkCheck {...I} color={t.color.textAccent} /> : <Bookmark {...I} color={c} />)}
            />
          ) : null}
          <IconButton plain label={whiteboard ? "Board options" : "Page options"} testID="nb-page-options" onPress={() => page && setSheet("page")} icon={(c) => <Settings2 {...I} color={c} />} />
          <IconButton plain label="More" testID="nb-more" onPress={() => setSheet("menu")} icon={(c) => <Ellipsis {...I} color={c} />} />
        </View>
      }
    />
  )

  return (
    <View testID="notebook-screen" style={{ flex: 1, backgroundColor: t.color.canvas }}>
      <View style={{ backgroundColor: t.color.surface }}>
        {header}
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, paddingHorizontal: 20, paddingBottom: 6 }}>
          <TextInput
            accessibilityLabel={whiteboard ? "Whiteboard name" : "Notebook name"}
            testID="notebook-name"
            value={title}
            maxLength={200}
            placeholder={whiteboard ? "Untitled whiteboard" : "Untitled notebook"}
            placeholderTextColor={t.color.inkFaint}
            cursorColor={t.color.brandBlue}
            onChangeText={setTitle}
            onBlur={saveTitle}
            onSubmitEditing={saveTitle}
            returnKeyType="done"
            style={[t.type.title3, { flex: 1, padding: 0, color: t.color.ink }]}
          />
          {page ? <Text style={[t.type.meta, { fontSize: 12, color: t.color.inkMuted }]}>{pageLabel}</Text> : null}
        </View>
        <PenToolbar pen={pen} onChange={setPen} whiteboard={whiteboard} onStickers={() => setSheet("stickers")} />
        <Text numberOfLines={2} accessibilityLiveRegion="polite" testID="tool-hint" style={[t.type.meta, { fontSize: 12, lineHeight: 16, color: t.color.inkMuted, textAlign: "center", paddingHorizontal: 16, paddingVertical: 4 }]}>
          {TOOL_HINTS[pen.tool]}
        </Text>
      </View>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={{ flex: 1 }}>
          {docs.failed ? (
            <Text style={[t.type.body, { color: t.color.inkFaint, padding: 20 }]}>This page can't be opened on this phone.</Text>
          ) : page && docs.doc ? (
            <PageCanvas
              key={page.id}
              doc={docs.doc}
              saved={docs.flush}
              page={page}
              pen={pen}
              onPenChange={setPen}
              label={pageLabel}
              editing={editing}
              onEdit={setEditing}
              onError={(message) => showToast({ message })}
              apiRef={canvasApi}
            >
              {(overlay, api) => (
                <>
                  {overlay.box && !editing ? <SelectionBar box={overlay.box} bounds={overlay.size} controller={api.controller} onEdit={setEditing} /> : null}
                  {!overlay.box && pen.tool === "lasso" && overlay.canPaste ? (
                    <View style={{ position: "absolute", left: 8, top: 8 }}>
                      <Button label="Paste" variant="secondary" size="md" onPress={() => api.controller.action("paste")} testID="nb-paste" />
                    </View>
                  ) : null}
                  {whiteboard ? (
                    <ZoomControls zoom={overlay.zoom} onZoomIn={() => api.controller.zoomBy(1.25)} onZoomOut={() => api.controller.zoomBy(0.8)} onReset={() => api.controller.zoomReset()} onFit={() => api.controller.fit()} />
                  ) : null}
                </>
              )}
            </PageCanvas>
          ) : (
            <View style={{ flex: 1 }} accessibilityState={{ busy: true }} />
          )}
        </View>
        {editItem && docs.doc ? (
          <TextEditBar key={editItem.key} doc={docs.doc} item={editItem} latest={() => canvasApi.current?.controller.items().find((i) => i.key === editItem.key)} onDone={finishEdit} />
        ) : !whiteboard ? (
          <View style={{ paddingBottom: insets.bottom }}>
            <PageStrip pages={list} currentId={currentId} thumbs={thumbs.uris} bookmarkedOnly={bookmarkedOnly} onBookmarkedOnly={setBookmarkedOnly} onSelect={select} onAdd={() => void add()} locked={Boolean(note.locked)} />
          </View>
        ) : (
          <View style={{ height: insets.bottom, backgroundColor: t.color.surface }} />
        )}
      </KeyboardAvoidingView>

      {page ? (
        <PageSheet
          open={sheet === "page"}
          onClose={() => setSheet(null)}
          page={page}
          number={index + 1}
          count={list.length}
          whiteboard={whiteboard}
          onMoveEarlier={() => void move(page.id, list[index - 2]?.id ?? null)}
          onMoveLater={() => list[index + 1] && void move(page.id, list[index + 1]!.id)}
          onDelete={() => void removePage()}
          {...(whiteboard ? { onTemplate: addTemplate } : {})}
        />
      ) : null}
      <NotebookActionsSheet
        open={sheet === "menu"}
        onClose={() => setSheet(null)}
        note={note}
        folderLabel={pathText}
        pen={pen}
        onPenChange={setPen}
        onCover={(id) => void store.update("notes", note.id, { cover: id })}
        onMove={() => setSheet("folder")}
        onToggleFavourite={() => {
          void store.update("notes", note.id, { favourite: !note.favourite })
          setSheet(null)
        }}
        onDelete={() => void remove()}
      />
      <StickerSheet open={sheet === "stickers"} onClose={() => setSheet(null)} value={pen.sticker} onPick={(id) => setPen({ sticker: id, tool: "sticker" })} />
      <FolderPickerSheet
        open={sheet === "folder"}
        onClose={() => setSheet(null)}
        title="Move to folder"
        value={note.folder_id ?? null}
        noneLabel="Not in a folder"
        onPick={(folderId) => void moveNoteToFolder(store, note.id, folderId).catch((e: unknown) => console.error("Could not move notebook", e))}
      />
    </View>
  )
}
