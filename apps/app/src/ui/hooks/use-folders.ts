import { foldersWithCounts, type FolderRow, type Stored } from "@personal/client"
import { useStore } from "../../data/session"
import { useLiveQuery } from "../../data/use-live-query"

export type { FolderRow }

type Folders = { tree: FolderRow[]; folders: Stored<"folders">[]; loaded: boolean }

/** Live note folders: the tree in display order (with note counts, subfolders included) and the flat list. */
export function useFolders(): Folders {
  const store = useStore()
  return useLiveQuery<Folders>(async () => ({ ...(await foldersWithCounts(store.db)), loaded: true }), [store], { tree: [], folders: [], loaded: false })
}
