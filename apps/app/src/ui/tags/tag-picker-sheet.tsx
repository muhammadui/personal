import { Button, Field, List, Sheet, TextInput } from "@personal/ui"
import { Check, Hash, Plus } from "lucide-react"
import { useState, type FormEvent } from "react"
import { addTag, normaliseTagName, tagNote, tagTask, tagsForNote, tagsForTask, untagNote, untagTask } from "@personal/client"
import { useStore } from "../../data/session"
import { useLiveQuery } from "../../data/use-live-query"
import { useTags } from "../hooks/use-tags"

type Props = { open: boolean; onClose: () => void; kind: "note" | "task"; itemId: string }

/**
 * Tag a note or task: tick existing tags, or type a new name and create it inline.
 * Every tick saves at once; unticking removes the tag from this item only.
 */
export function TagPickerSheet({ open, onClose, kind, itemId }: Props) {
  const store = useStore()
  const { tags } = useTags()
  const [query, setQuery] = useState("")
  const current = useLiveQuery(() => (kind === "note" ? tagsForNote(store.db, itemId) : tagsForTask(store.db, itemId)), [store, kind, itemId], [])
  const on = new Set(current.map((t) => t.id))
  const clean = normaliseTagName(query)
  const shown = clean ? tags.filter((t) => t.name.toLowerCase().includes(clean.toLowerCase())) : tags
  const exact = tags.find((t) => t.name.toLowerCase() === clean.toLowerCase())

  const add = (tagId: string) => (kind === "note" ? tagNote(store, itemId, tagId) : tagTask(store, itemId, tagId))
  const toggle = (tagId: string) => {
    const write = on.has(tagId) ? (kind === "note" ? untagNote(store, itemId, tagId) : untagTask(store, itemId, tagId)) : add(tagId)
    void write.catch((e: unknown) => console.error("Could not change tag", e))
  }
  const create = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!clean) return
    try {
      await add(exact?.id ?? (await addTag(store, clean)))
      setQuery("")
    } catch (err) {
      console.error("Could not add tag", err)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} label="Tags">
      <h2 className="t-title3">Tags</h2>
      <form onSubmit={(e) => void create(e)}>
        <Field label="Find or create a tag" htmlFor="tag-query">
          <TextInput id="tag-query" autoFocus value={query} maxLength={100} placeholder="family" autoCapitalize="none" autoCorrect="off" onChange={(e) => setQuery(e.target.value)} enterKeyHint="done" />
        </Field>
      </form>
      <div className="max-h-[50dvh] overflow-y-auto">
        <List>
          {clean && !exact ? (
            <button type="button" className="task row-btn" style={{ minHeight: 50, color: "var(--text-accent)" }} onClick={() => void create()}>
              <Plus size={20} strokeWidth={2} aria-hidden />
              <span className="t-body-strong truncate" style={{ fontWeight: 700, color: "inherit" }}>
                Create #{clean}
              </span>
            </button>
          ) : null}
          {shown.map((t) => (
            <button key={t.id} type="button" className="task row-btn" style={{ minHeight: 50 }} aria-pressed={on.has(t.id)} onClick={() => toggle(t.id)}>
              <span className="flex" style={{ color: "var(--ink-muted)" }}>
                <Hash size={20} strokeWidth={2} aria-hidden />
              </span>
              <span className="task-body">
                <span className="t-body-strong truncate" style={{ fontWeight: 600 }}>
                  {t.name}
                </span>
              </span>
              {on.has(t.id) ? (
                <span className="fade-in flex" style={{ color: "var(--text-accent)" }}>
                  <Check size={20} strokeWidth={2} aria-hidden />
                </span>
              ) : null}
            </button>
          ))}
          {!clean && tags.length === 0 ? (
            <p className="t-meta px-4 py-3">
              No tags yet. Type a name to create one.
            </p>
          ) : null}
        </List>
      </div>
      <Button size="xl" block onClick={onClose}>
        Done
      </Button>
    </Sheet>
  )
}
