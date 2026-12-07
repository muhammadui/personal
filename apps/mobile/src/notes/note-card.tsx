import { editedLabel, firstLine, isNotebook, snippet, type Stored } from "@personal/client"
import { useRouter } from "expo-router"
import { Lock, Pin, Star } from "lucide-react-native"
import { Pressable, Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"

type Props = { note: Stored<"notes">; now: Date; timeZone: string; folder?: string | undefined; tags?: Stored<"tags">[] | undefined }

/**
 * A pinned note as a `.note-card` in the two-column grid (PhoneNotes): folder and pin on top,
 * title, up to three lines of preview, edited time at the bottom. Locked notes are navy with no
 * preview. Colours follow the web card: the note's colour, else lilac when pinned.
 */
export function NoteCard({ note, now, timeZone, folder, tags }: Props) {
  const t = useTheme()
  const router = useRouter()
  const locked = note.locked
  const bg = locked
    ? t.color.brandNavy
    : ({ lilac: t.color.noteLilac, sand: t.color.noteSand, mint: t.color.noteMint, blue: t.color.brandBlue, navy: t.color.brandNavy } as Record<string, string>)[note.colour ?? ""] ??
      (note.pinned ? t.color.noteLilac : t.color.surface)
  const onBrand = locked || note.colour === "blue" || note.colour === "navy"
  const ink = onBrand ? t.color.inkOnBrand : t.color.ink
  const soft = onBrand ? t.color.brandLavender : t.color.inkMuted
  const book = isNotebook(note)
  const whiteboard = note.kind === "whiteboard"
  const noun = whiteboard ? "whiteboard" : book ? "notebook" : "note"
  const title = locked ? note.title || `Locked ${noun}` : note.title || (book ? `Untitled ${noun}` : firstLine(note.plain_text ?? "") || "Untitled")
  const tagLine = (tags ?? []).map((x) => `#${x.name}`).join(" ")
  const meta = locked ? "Locked · unlock with PIN" : tagLine ? `${editedLabel(note.updated_at, now, timeZone)} · ${tagLine}` : editedLabel(note.updated_at, now, timeZone)
  const preview = locked ? "" : book ? (whiteboard ? "Whiteboard" : "Notebook") : snippet(note.plain_text ?? "", 220)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${meta}`}
      onPress={() => router.push(`/note/${note.id}`)}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 150,
        padding: 14,
        gap: 8,
        borderRadius: t.radius.lg,
        borderWidth: 1,
        borderColor: bg === t.color.surface ? t.color.line : "transparent",
        backgroundColor: bg,
        opacity: pressed ? 0.9 : 1,
      })}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 16 }}>
        <Text numberOfLines={1} style={[t.type.caption, { flex: 1, color: soft }]}>
          {folder ?? ""}
        </Text>
        {locked ? <Lock size={16} strokeWidth={2} color={t.color.inkOnBrand} /> : note.pinned ? <Pin size={16} strokeWidth={2} color={onBrand ? t.color.inkOnBrand : t.color.textAccent} /> : note.favourite ? <Star size={16} strokeWidth={2} color={soft} /> : null}
      </View>
      <Text numberOfLines={2} style={[t.type.bodyStrong, { color: ink }]}>
        {title}
      </Text>
      {preview ? (
        <Text numberOfLines={3} style={{ fontFamily: t.type.body.fontFamily, fontSize: 12, lineHeight: 18, color: onBrand ? t.color.brandLavender : t.color.inkSecondary }}>
          {preview}
        </Text>
      ) : null}
      <Text numberOfLines={1} style={{ marginTop: "auto", fontFamily: t.type.meta.fontFamily, fontSize: 12, lineHeight: 16, color: soft }}>
        {meta}
      </Text>
    </Pressable>
  )
}
