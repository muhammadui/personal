import { useLocalSearchParams } from "expo-router"
import { ListScreen } from "../../../screens/list-screen"

export default function ListRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <ListScreen key={id} listId={id} />
}
