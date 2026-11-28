import { Button, List, SectionLabel } from "@personal/ui"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { ChevronRight, Plus } from "lucide-react"
import { useState } from "react"
import { BackLink } from "../ui/back-link"
import { FolderIcon } from "../ui/folders/folder-icon"
import { FolderSheet } from "../ui/folders/folder-sheet"
import { useFolders } from "../ui/hooks/use-folders"
import { useLists } from "../ui/hooks/use-lists"
import { ListDot } from "../ui/lists/list-dot"
import { NewListSheet } from "../ui/lists/new-list-sheet"
import { PageHeader } from "../ui/page-header"

/** PhoneLists: task lists and note folders (nested), each with counts and a "New" button. */
export function ListsPage() {
  const { lists } = useLists()
  const search = useSearch({ from: "/lists" })
  const navigate = useNavigate()
  const [creating, setCreating] = useState(Boolean(search.new))
  const [newFolder, setNewFolder] = useState(false)
  const { tree } = useFolders()

  return (
    <>
      <BackLink to="/settings" label="Settings" />
      <PageHeader title="Lists and folders" />
      <section className="enter enter-1 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <SectionLabel>Task lists</SectionLabel>
          <Button variant="ghost" size="sm" style={{ color: "var(--text-accent)" }} onClick={() => setCreating(true)}>
            <Plus size={16} strokeWidth={2} aria-hidden />
            New list
          </Button>
        </div>
        <List>
          {lists.map((l) => (
            <Link key={l.id} to="/lists/$listId" params={{ listId: l.id }} className="task" style={{ minHeight: 52, textDecoration: "none", color: "inherit" }}>
              <ListDot colour={l.colour} inbox={l.is_inbox} size={12} />
              <span className="task-body">
                <span className="t-body-strong" style={{ fontWeight: 600 }}>
                  {l.name}
                </span>
              </span>
              {l.openCount ? <span className="t-meta">{l.openCount}</span> : null}
              <span className="flex" style={{ color: "var(--ink-faint)" }}>
                <ChevronRight size={18} strokeWidth={2} aria-hidden />
              </span>
            </Link>
          ))}
        </List>
      </section>
      <section className="enter enter-2 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <SectionLabel>Note folders</SectionLabel>
          <Button variant="ghost" size="sm" style={{ color: "var(--text-accent)" }} onClick={() => setNewFolder(true)}>
            <Plus size={16} strokeWidth={2} aria-hidden />
            New folder
          </Button>
        </div>
        {tree.length === 0 ? (
          <p className="t-meta">No folders yet. Folders keep notes together, and can sit inside other folders.</p>
        ) : (
          <List>
            {tree.map((n) => (
              <Link
                key={n.folder.id}
                to="/notes"
                search={{ folder: n.folder.id }}
                className="task"
                style={{ minHeight: 52, textDecoration: "none", color: "inherit", paddingLeft: 12 + Math.min(n.depth, 4) * 28 }}
              >
                <FolderIcon colour={n.folder.colour} size={20} />
                <span className="task-body">
                  <span className="t-body-strong truncate" style={{ fontWeight: 600 }}>
                    {n.folder.name}
                  </span>
                </span>
                {n.count ? <span className="t-meta">{n.count}</span> : null}
                <span className="flex" style={{ color: "var(--ink-faint)" }}>
                  <ChevronRight size={18} strokeWidth={2} aria-hidden />
                </span>
              </Link>
            ))}
          </List>
        )}
      </section>
      {newFolder ? <FolderSheet open onClose={() => setNewFolder(false)} onCreated={(id) => void navigate({ to: "/notes", search: { folder: id } })} /> : null}
      <NewListSheet open={creating} onClose={() => setCreating(false)} onCreated={(id) => void navigate({ to: "/lists/$listId", params: { listId: id } })} />
    </>
  )
}
