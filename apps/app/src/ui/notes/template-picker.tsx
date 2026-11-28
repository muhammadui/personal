import { BookOpen, CalendarCheck, CalendarClock, Columns2, File, Users, type LucideIcon } from "lucide-react"
import { NOTE_TEMPLATES, type TemplateId } from "./note-templates"

const ICONS: Record<TemplateId, LucideIcon> = {
  blank: File,
  meeting: Users,
  "weekly-review": CalendarCheck,
  journal: BookOpen,
  cornell: Columns2,
  "daily-planner": CalendarClock,
}

/** Shown under the title placeholder of an empty note: start blank or from a built-in template. */
export function TemplatePicker({ onPick }: { onPick: (id: TemplateId) => void }) {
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
    </div>
  )
}
