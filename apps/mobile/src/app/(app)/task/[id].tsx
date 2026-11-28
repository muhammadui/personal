import { useLocalSearchParams } from "expo-router"
import { TaskScreen } from "../../../screens/task-screen"

export default function TaskRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <TaskScreen key={id} taskId={id} />
}
