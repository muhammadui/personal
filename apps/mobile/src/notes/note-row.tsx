import { coverFor, firstLine, isNotebook, relativeTime, snippet, type Stored } from "@personal/client"
import { useRouter } from "expo-router"
import { BookOpen, FileText, Lock, Pin, Presentation } from "lucide-react-native"
import { Pressable, Text, View } from "react-native"
import { tokenColour } from "../theme/token-colour"
import { useTheme } from "../theme/use-theme"

type Props = { note: Stored<"notes">; now: Date; timeZone: string; folder?: string | undefined; tags?: Stored<"tags">[] | undefined }

/** A note in the Recent list (PhoneNotes): a 36px tile, title, folder · tags · preview, and when it was edited. */
export function NoteRow({ note, now, timeZone, folder, tags }: Props) {
  const t = useTheme()
  const router = useRouter()
  const book = isNotebook(note)
  const whiteboard = note.kind === "whiteboard"
  const title = note.title || (book ? (whiteboard ? "Untitled whiteboard" : "Untitled notebook") : firstLine(note.plain_text ?? "") || "Untitled")
  const preview = note.locked ? "Locked" : book ? (whiteboard ? "Whiteboard" : "Notebook") : snippet(note.plain_text ?? "") || "No text yet"
  // A notebook's tile is its cover colour, as on the web.
  const cover = book && !whiteboard && !note.locked ? coverFor(note.cover) : null
  const tileInk = cover ? tokenColour(t.color, cover.text) : note.locked ? t.color.inkOnBrand : t.color.inkSecondary
  const tagLine = (tags ?? []).map((x) => `#${x.name}`).join(" ")
  const when = relativeTime(note.updated_at, now, timeZone)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${note.locked ? "Locked. " : ""}Edited ${when}`}
      onPress={() => router.push(`/note/${note.id}`)}
      style={({ pressed }) => ({ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
    >
      <View style={{ width: 36, height: 36, borderRadius: t.radius.md, backgroundColor: cover ? tokenColour(t.color, cover.token) : note.locked ? t.color.brandNavy : t.color.surfaceSunken, alignItems: "center", justifyContent: "center" }}>
        {note.locked ? (
          <Lock size={18} strokeWidth={2} color={tileInk} />
        ) : note.pinned ? (
          <Pin size={18} strokeWidth={2} color={tileInk} />
        ) : whiteboard ? (
          <Presentation size={18} strokeWidth={2} color={tileInk} />
        ) : book ? (
          <BookOpen size={18} strokeWidth={2} color={tileInk} />
        ) : (
          <FileText size={18} strokeWidth={2} color={tileInk} />
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text numberOfLines={1} style={[t.type.bodyStrong, { color: t.color.ink }]}>
          {title}
        </Text>
        <Text numberOfLines={1} style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.inkMuted }}>
          {folder ? `${folder} · ` : ""}
          {tagLine ? <Text style={{ color: t.color.textAccent }}>{`${tagLine} · `}</Text> : null}
          {preview}
        </Text>
      </View>
      <Text style={{ fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: t.color.inkMuted }}>{when}</Text>
    </Pressable>
  )
}
