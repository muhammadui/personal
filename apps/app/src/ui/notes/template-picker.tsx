import { BookOpen, CalendarCheck, CalendarClock, Columns2, File, FileStack, Users, type LucideIcon } from "lucide-react"
import { NOTE_TEMPLATES, type TemplateId } from "./note-templates"

const ICONS: Record<TemplateId, LucideIcon> = {
  blank: File,
  meeting: Users,
  "weekly-review": CalendarCheck,
  journal: BookOpen,
  cornell: Columns2,
  "daily-planner": CalendarClock,
}

type Props = {
  onPick: (id: TemplateId) => void
  /** The owner's own templates (R0-7), by name. */
  own?: readonly { id: string; title: string }[]
  onPickOwn?: (id: string) => void
}

/** Shown under the title placeholder of an empty note: start blank, from a built-in template or from one of your own. */
export function TemplatePicker({ onPick, own = [], onPickOwn }: Props) {
  return (
    <div role="group" aria-label="Start from a template" className="flex flex-col gap-2">
      <span className="t-label">Start from a template</span>
      <div className="flex gap-2 overflow-x-auto pb-1 md:flex-wrap md:overflow-visible">
        {NOTE_TEMPLATES.map((t) => {
          const Icon = ICONS[t.id]
          return (
            <button key={t.id} type="button" className="chip shrink-0" onClick={() => onPick(t.id)}>
              <Icon size={16} strokeWidth={2} aria-hidden />
              {t.name}
            </button>
          )
        })}
      </div>
      {own.length > 0 && onPickOwn ? (
        <div role="group" aria-label="Your templates" className="flex flex-col gap-2 pt-1">
          <span className="t-label">Your templates</span>
          <div className="flex gap-2 overflow-x-auto pb-1 md:flex-wrap md:overflow-visible">
            {own.map((t) => (
              <button key={t.id} type="button" className="chip shrink-0" onClick={() => onPickOwn(t.id)}>
                <FileStack size={16} strokeWidth={2} aria-hidden />
                {t.title || "Untitled"}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
