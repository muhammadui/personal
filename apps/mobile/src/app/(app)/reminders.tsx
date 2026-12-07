import { useLocalSearchParams } from "expo-router"
import { RemindersScreen } from "../../screens/reminders-screen"

export default function RemindersRoute() {
  // `?edit=<id>`: a tapped reminder notification opens that reminder's edit sheet.
  const { edit } = useLocalSearchParams<{ edit?: string }>()
  return <RemindersScreen key={edit ?? "list"} initialEdit={edit || undefined} />
}
