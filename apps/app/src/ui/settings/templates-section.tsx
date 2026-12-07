import { IconButton, List, SectionLabel } from "@personal/ui"
import { FileStack, Pencil, Trash2 } from "lucide-react"
import { useState } from "react"
import { renameTemplate, userTemplates, type Stored } from "@personal/client"
import { useStore } from "../../data/session"
import { useLiveQuery } from "../../data/use-live-query"
import { TemplateNameSheet } from "../notes/template-name-sheet"
import { useToast } from "../shell/toast-provider"

/**
 * Settings → Templates (R0-7): the owner's own templates, made with "Save as template" on a
 * note. Rename or delete them here; deleting moves one to Trash, like a note.
 */
export function TemplatesSection() {
  const store = useStore()
  const { showToast } = useToast()
  const templates = useLiveQuery(() => userTemplates(store.db), [store], null as Stored<"notes">[] | null)
  const [renaming, setRenaming] = useState<Stored<"notes"> | null>(null)

  const remove = async (t: Stored<"notes">) => {
    await store.remove("notes", t.id)
    showToast({ message: `Deleted "${t.title}"`, actionLabel: "Undo", onAction: () => void store.restore("notes", t.id) })
  }

  return (
    <section className="flex flex-col gap-2.5" aria-label="Templates">
      <SectionLabel>Templates</SectionLabel>
      {templates && templates.length > 0 ? (
        <List>
          {templates.map((t) => (
            <div key={t.id} className="task" style={{ minHeight: 64, padding: "10px 8px 10px 16px" }}>
              <span className="tile">
                <FileStack size={18} strokeWidth={2} aria-hidden />
              </span>
              <span className="task-body min-w-0">
                <span className="t-body-strong truncate">{t.title || "Untitled"}</span>
                <span className="t-meta truncate" style={{ fontSize: 12 }}>
                  {(t.plain_text ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || "Empty"}
                </span>
              </span>
              <IconButton plain label={`Rename ${t.title}`} onClick={() => setRenaming(t)}>
                <Pencil size={18} strokeWidth={2} aria-hidden />
              </IconButton>
              <IconButton plain label={`Delete ${t.title}`} onClick={() => void remove(t)}>
                <Trash2 size={18} strokeWidth={2} aria-hidden />
              </IconButton>
            </div>
          ))}
        </List>
      ) : null}
      <p className="t-meta" style={{ fontSize: 12 }}>
        {templates && templates.length > 0
          ? "New notes offer these beside the built-in templates."
          : "Open a note, choose More, then Save as template. New notes can start from it."}
      </p>
      <TemplateNameSheet
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        title="Rename template"
        initial={renaming?.title ?? ""}
        submitLabel="Save"
        onSubmit={async (name) => {
          if (!renaming) return
          const r = await renameTemplate(store, renaming.id, name)
          setRenaming(null)
          if (!r.ok) showToast({ message: r.message })
        }}
      />
    </section>
  )
}
