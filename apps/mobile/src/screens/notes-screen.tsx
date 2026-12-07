import {
  addFolder,
  addNote,
  filterNotes,
  folderPath,
  listColourToken,
  noteFolderLabel,
  notesInFolder,
  notesList,
  notesWithTag,
  openTasksWithTag,
  type Stored,
} from "@personal/client"
import { useLocalSearchParams, useRouter } from "expo-router"
import { BookOpen, ChevronLeft, FileText, Folder, FolderPlus, Hash, Plus, Search, Trash2 } from "lucide-react-native"
import { useEffect, useState } from "react"
import { ScrollView, Text, View } from "react-native"
import { useFolders, useNoteTags, useNow, useTags, useTimeZone } from "../data/screen-hooks"
import { useLiveQuery } from "../data/use-live-query"
import { NameColourSheet } from "../lists/name-colour-sheet"
import { NewNotebookSheet } from "../notebook/new-notebook-sheet"
import { NoteCard } from "../notes/note-card"
import { NoteRow } from "../notes/note-row"
import { useSession } from "../session/session-provider"
import { TaskList } from "../tasks/task-list"
import { tokenColour } from "../theme/token-colour"
import { useTheme } from "../theme/use-theme"
import { Button } from "../ui/button"
import { Chip } from "../ui/chip"
import { EmptyState } from "../ui/empty-state"
import { FadeIn } from "../ui/fade-in"
import { IconButton } from "../ui/icon-button"
import { List } from "../ui/list"
import { PressScale } from "../ui/press-scale"
import { Screen } from "../ui/screen"
import { SearchBox } from "../ui/search-box"
import { SectionLabel } from "../ui/section-label"

const I = { size: 20, strokeWidth: 2 } as const

/**
 * PhoneNotes: search, filter chips (All, Pinned, folders, tags), pinned cards, then recent notes.
 * `?folder=` shows one folder with its subfolders; `?tag=` shows the notes and open tasks with that tag.
 */
export function NotesScreen() {
  const t = useTheme()
  const router = useRouter()
  const { store } = useSession()
  const timeZone = useTimeZone()
  const now = useNow()
  const params = useLocalSearchParams<{ folder?: string; tag?: string }>()
  const folderId = params.folder || undefined
  const tagId = params.tag || undefined
  const [query, setQuery] = useState("")
  const [pinnedOnly, setPinnedOnly] = useState(false)
  const [newFolder, setNewFolder] = useState(false)
  const [newNotebook, setNewNotebook] = useState(false)
  const { tree, folders, loaded: foldersLoaded } = useFolders()
  const { tags, loaded: tagsLoaded } = useTags()
  const noteTags = useNoteTags()
  const notes = useLiveQuery(() => (folderId ? notesInFolder(store.db, folderId) : tagId ? notesWithTag(store.db, tagId) : notesList(store.db)), [store, folderId, tagId], null)
  const tagTasks = useLiveQuery(async () => (tagId ? openTasksWithTag(store.db, tagId) : []), [store, tagId], [] as Stored<"tasks">[])
  useEffect(() => {
    setPinnedOnly(false)
    setQuery("")
  }, [folderId, tagId])

  const folder = folderId ? folders.find((f) => f.id === folderId) : undefined
  const tag = tagId ? tags.find((x) => x.id === tagId) : undefined
  const path = folder ? folderPath(folders, folder.id) : []
  const parent = path.length > 1 ? path[path.length - 2] : undefined

  const openFolder = (id: string) => router.setParams({ folder: id, tag: "" })
  const openTag = (id: string) => router.setParams({ tag: id, folder: "" })
  const backToParent = () => router.setParams({ folder: parent?.id ?? "", tag: "" })
  const create = async () => {
    const id = await addNote(store, folder?.id ?? null)
    router.push(`/note/${id}`)
  }

  const back =
    folderId || tagId ? (
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={`Back to ${parent?.name ?? "Notes"}`}
        onPress={backToParent}
        style={{ flexDirection: "row", alignItems: "center", gap: 2, height: 44, alignSelf: "flex-start", marginLeft: -12, paddingHorizontal: 8, borderRadius: t.radius.md }}
      >
        <ChevronLeft size={20} strokeWidth={2} color={t.color.textAccent} />
        <Text style={[t.type.bodyStrong, { fontSize: 14, color: t.color.textAccent }]}>{parent?.name ?? "Notes"}</Text>
      </PressScale>
    ) : null

  if ((folderId && foldersLoaded && !folder) || (tagId && tagsLoaded && !tag)) {
    return (
      <Screen tabs>
        {back}
        <EmptyState icon={(c) => <FileText size={24} strokeWidth={2} color={c} />} title={folderId ? "This folder was deleted" : "This tag was deleted"}>
          {folderId ? "Restore it from Trash if you need it back." : "Its notes and tasks are still in your notes and lists."}
        </EmptyState>
      </Screen>
    )
  }

  const filtered = filterNotes(notes ?? [], { query, pinnedOnly, noteTags })
  const pinned = filtered.filter((n) => n.pinned)
  const rest = filtered.filter((n) => !n.pinned)
  const subfolders = tree.filter((n) => (folder ? n.parentAlive && n.folder.parent_id === folder.id : n.depth === 0))
  const usedTags = tags.filter((x) => x.notes > 0)
  const empty = notes !== null && notes.length === 0 && (!tagId || tagTasks.length === 0)
  const title = folder ? folder.name : tag ? `#${tag.name}` : "Notes"
  const label = (n: Stored<"notes">) => noteFolderLabel(n, folders, folder)
  const pairs = Array.from({ length: Math.ceil(pinned.length / 2) }, (_, i) => pinned.slice(i * 2, i * 2 + 2))

  return (
    <Screen tabs testID="notes-screen">
      {back}
      <FadeIn>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text accessibilityRole="header" numberOfLines={1} style={[t.type.title1, { flex: 1, color: t.color.ink }]}>
            {title}
          </Text>
          {!folder && !tag ? <IconButton label="Trash" testID="open-trash" onPress={() => router.push("/trash")} icon={(c) => <Trash2 {...I} color={c} />} /> : null}
          {!tag ? <IconButton label={folder ? "New folder inside" : "New folder"} onPress={() => setNewFolder(true)} icon={(c) => <FolderPlus {...I} color={c} />} /> : null}
          {!tag ? <IconButton label="New notebook" testID="new-notebook" onPress={() => setNewNotebook(true)} icon={(c) => <BookOpen {...I} color={c} />} /> : null}
          {!tag ? <IconButton label="New note" testID="new-note" onPress={() => void create()} icon={(c) => <Plus {...I} color={c} />} /> : null}
        </View>
      </FadeIn>
      {empty && !folder && !tag ? (
        <EmptyState icon={(c) => <FileText size={24} strokeWidth={2} color={c} />} title="No notes yet" action={<Button label="New note" size="sm" onPress={() => void create()} icon={(c) => <Plus size={14} strokeWidth={2} color={c} />} />}>
          Write anything: lists, ideas, meeting notes. It saves as you type.
        </EmptyState>
      ) : notes ? (
        <>
          {notes.length > 0 ? (
            <FadeIn index={1}>
              <SearchBox testID="notes-search" label="Search notes" value={query} onChangeText={setQuery} placeholder={`Search ${notes.length} ${notes.length === 1 ? "note" : "notes"}`} />
            </FadeIn>
          ) : null}
          {!tag ? (
            <FadeIn index={2}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ marginHorizontal: -20 }}>
                <View style={{ width: 12 }} />
                <Chip label={`All · ${notes.length}`} on={!pinnedOnly} onPress={() => setPinnedOnly(false)} />
                <Chip label={`Pinned · ${notes.filter((n) => n.pinned).length}`} on={pinnedOnly} onPress={() => setPinnedOnly(true)} />
                {subfolders.map((n) => (
                  <Chip
                    key={n.folder.id}
                    label={`${n.folder.name}${n.count ? ` · ${n.count}` : ""}`}
                    accessibilityLabel={`Folder ${n.folder.name}${n.count ? `, ${n.count} notes` : ""}`}
                    icon={() => <Folder size={14} strokeWidth={2} color={tokenColour(t.color, listColourToken(n.folder.colour))} />}
                    onPress={() => openFolder(n.folder.id)}
                  />
                ))}
                {!folder
                  ? usedTags.map((x) => <Chip key={x.id} label={x.name} accessibilityLabel={`Tag ${x.name}`} icon={(c) => <Hash size={14} strokeWidth={2} color={c} />} onPress={() => openTag(x.id)} />)
                  : null}
                <View style={{ width: 12 }} />
              </ScrollView>
            </FadeIn>
          ) : null}
          {empty && folder ? (
            <EmptyState
              icon={() => <Folder size={24} strokeWidth={2} color={tokenColour(t.color, listColourToken(folder.colour))} />}
              title={`Nothing in ${folder.name} yet`}
              action={<Button label="New note" variant="secondary" size="sm" onPress={() => void create()} />}
            >
              Add a note here, or move one in from its More menu.
            </EmptyState>
          ) : null}
          {empty && tag ? (
            <EmptyState icon={(c) => <Hash size={24} strokeWidth={2} color={c} />} title={`Nothing tagged #${tag.name}`}>
              Add this tag to a note or task from its Tags button.
            </EmptyState>
          ) : null}
          {notes.length > 0 && filtered.length === 0 ? (
            <EmptyState icon={(c) => <Search size={24} strokeWidth={2} color={c} />} title={query.trim() ? `No results for “${query.trim()}”` : "No pinned notes here"}>
              {query.trim() ? "Check the spelling, or try fewer words." : "Pin a note from its top bar to see it here."}
            </EmptyState>
          ) : null}
          {pinned.length > 0 ? (
            <View style={{ gap: 8 }}>
              <SectionLabel>Pinned</SectionLabel>
              {pairs.map((pair, i) => (
                <FadeIn key={pair[0]!.id} index={i + 3}>
                  <View style={{ flexDirection: "row", gap: 12 }}>
                    {pair.map((n) => (
                      <NoteCard key={n.id} note={n} now={now} timeZone={timeZone} folder={label(n)} tags={noteTags.get(n.id)} />
                    ))}
                    {pair.length === 1 ? <View style={{ flex: 1 }} /> : null}
                  </View>
                </FadeIn>
              ))}
            </View>
          ) : null}
          {rest.length > 0 ? (
            <View style={{ gap: 8 }}>
              <SectionLabel>{tag ? "Notes" : "Recent"}</SectionLabel>
              <List testID="recent-notes">
                {rest.map((n, i) => (
                  <FadeIn key={n.id} index={i + 5}>
                    <NoteRow note={n} now={now} timeZone={timeZone} folder={label(n)} tags={noteTags.get(n.id)} />
                  </FadeIn>
                ))}
              </List>
            </View>
          ) : null}
          {tag && tagTasks.length > 0 ? (
            <View style={{ gap: 8 }}>
              <SectionLabel>Tasks</SectionLabel>
              <TaskList tasks={tagTasks} now={now} timeZone={timeZone} showList />
            </View>
          ) : null}
        </>
      ) : null}
      <NewNotebookSheet open={newNotebook} onClose={() => setNewNotebook(false)} folderId={folder?.id ?? null} onCreated={(id) => router.push(`/note/${id}`)} />
      <NameColourSheet
        open={newFolder}
        onClose={() => setNewFolder(false)}
        title={folder ? `New folder in ${folder.name}` : "New folder"}
        submitLabel="Create folder"
        onSubmit={async (name, colour) => {
          const id = await addFolder(store, name, { parentId: folder?.id ?? null, colour })
          openFolder(id)
        }}
      />
    </Screen>
  )
}
