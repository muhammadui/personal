import { firstLine, type Stored } from "@personal/client"
import { FileText } from "lucide-react-native"
import { Text } from "react-native"
import { useLiveQuery } from "../data/use-live-query"
import { useSession } from "../session/session-provider"
import { useTheme } from "../theme/use-theme"
import { BackHeader } from "../ui/back-header"
import { EmptyState } from "../ui/empty-state"
import { FadeIn } from "../ui/fade-in"
import { Screen } from "../ui/screen"

/** Opening a note on the phone, until the editor lands (N-B4). */
export function NotePlaceholderScreen({ noteId }: { noteId: string }) {
  const t = useTheme()
  const { store } = useSession()
  const note = useLiveQuery<Stored<"notes"> | null | undefined>(async () => (await store.db.notes.get(noteId)) ?? null, [store, noteId], undefined)
  const title = note ? note.title || firstLine(note.plain_text ?? "") || "Untitled" : ""
  return (
    <Screen header={<BackHeader label="Notes" />} testID="note-placeholder">
      {note ? (
        <FadeIn>
          <Text accessibilityRole="header" style={[t.type.title1, { color: t.color.ink }]}>
            {title}
          </Text>
        </FadeIn>
      ) : null}
      <EmptyState icon={(c) => <FileText size={24} strokeWidth={2} color={c} />} title="Editor coming next">
        {note === null ? "This note is not on this phone." : "Notes open here in the next update. Your note is safe and syncing."}
      </EmptyState>
    </Screen>
  )
}
