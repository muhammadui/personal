import { firstLine, relativeTime, snippet, type Stored } from "@personal/client"
import { useRouter } from "expo-router"
import { FileText, Lock, Pin } from "lucide-react-native"
import { Pressable, Text, View } from "react-native"
import { useTheme } from "../theme/use-theme"

type Props = { note: Stored<"notes">; now: Date; timeZone: string; folder?: string | undefined; tags?: Stored<"tags">[] | undefined }

/** A note in the Recent list (PhoneNotes): a 36px tile, title, folder · tags · preview, and when it was edited. */
export function NoteRow({ note, now, timeZone, folder, tags }: Props) {
  const t = useTheme()
  const router = useRouter()
  const title = note.title || firstLine(note.plain_text ?? "") || "Untitled"
  const preview = note.locked ? "Locked" : snippet(note.plain_text ?? "") || "No text yet"
  const tagLine = (tags ?? []).map((x) => `#${x.name}`).join(" ")
  const when = relativeTime(note.updated_at, now, timeZone)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${note.locked ? "Locked. " : ""}Edited ${when}`}
      onPress={() => router.push(`/note/${note.id}`)}
      style={({ pressed }) => ({ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: pressed ? t.color.surfaceSunken : "transparent" })}
    >
      <View style={{ width: 36, height: 36, borderRadius: t.radius.md, backgroundColor: note.locked ? t.color.brandNavy : t.color.surfaceSunken, alignItems: "center", justifyContent: "center" }}>
        {note.locked ? (
          <Lock size={18} strokeWidth={2} color={t.color.inkOnBrand} />
        ) : note.pinned ? (
          <Pin size={18} strokeWidth={2} color={t.color.inkSecondary} />
        ) : (
          <FileText size={18} strokeWidth={2} color={t.color.inkSecondary} />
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
