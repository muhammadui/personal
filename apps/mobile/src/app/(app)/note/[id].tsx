import { useLocalSearchParams } from "expo-router"
import { NotePlaceholderScreen } from "../../../screens/note-placeholder-screen"

export default function NotePlaceholderRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <NotePlaceholderScreen key={id} noteId={id} />
}
