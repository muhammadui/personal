import { useLocalSearchParams } from "expo-router"
import { NoteScreen } from "../../../screens/note-screen"

export default function NoteRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <NoteScreen key={id} noteId={id} />
}
