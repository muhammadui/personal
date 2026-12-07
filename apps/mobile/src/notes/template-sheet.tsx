import { NOTE_TEMPLATES, userTemplates, type Stored, type TemplateId } from "@personal/client"
import { BookOpen, CalendarCheck, CalendarClock, Columns2, FileStack, Users } from "lucide-react-native"
import type { ReactNode } from "react"
import { Text } from "react-native"
import { useLiveQuery } from "../data/use-live-query"
import { useSession } from "../session/session-provider"
import { useTheme } from "../theme/use-theme"
import { List } from "../ui/list"
import { RowButton } from "../ui/row-button"
import { SectionLabel } from "../ui/section-label"
import { Sheet } from "../ui/sheet"

const I = { size: 20, strokeWidth: 2 } as const
const ICONS: Record<Exclude<TemplateId, "blank">, (c: string) => ReactNode> = {
  meeting: (c) => <Users {...I} color={c} />,
  "weekly-review": (c) => <CalendarCheck {...I} color={c} />,
  journal: (c) => <BookOpen {...I} color={c} />,
  cornell: (c) => <Columns2 {...I} color={c} />,
  "daily-planner": (c) => <CalendarClock {...I} color={c} />,
}

type Props = {
  open: boolean
  onClose: () => void
  onPickBuiltIn: (id: Exclude<TemplateId, "blank">) => void
  onPickOwn: (id: string) => void
}

/**
 * "Start from a template" for an empty note on the phone (R0-7): the built-in templates and the
 * owner's own (made with Save as template on the web).
 */
export function TemplateSheet({ open, onClose, onPickBuiltIn, onPickOwn }: Props) {
  const t = useTheme()
  const { store } = useSession()
  const own = useLiveQuery(() => userTemplates(store.db), [store], [] as Stored<"notes">[])
  const builtIns = NOTE_TEMPLATES.filter((x): x is typeof x & { id: Exclude<TemplateId, "blank"> } => x.id !== "blank")
  return (
    <Sheet open={open} onClose={onClose} label="Start from a template" testID="template-sheet">
      <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
        Start from a template
      </Text>
      {own.length > 0 ? (
        <>
          <SectionLabel>Your templates</SectionLabel>
          <List>
            {own.map((x) => (
              <RowButton key={x.id} label={x.title || "Untitled"} chevron={false} icon={(c) => <FileStack {...I} color={c} />} onPress={() => onPickOwn(x.id)} />
            ))}
          </List>
        </>
      ) : null}
      <SectionLabel>Built in</SectionLabel>
      <List>
        {builtIns.map((x) => (
          <RowButton key={x.id} label={x.name} chevron={false} icon={ICONS[x.id]} onPress={() => onPickBuiltIn(x.id)} />
        ))}
      </List>
    </Sheet>
  )
}
