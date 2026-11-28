import { allFolders, buildFolderTree, folderNoteCounts, type FolderNode, type Stored } from "@personal/client"
import { useStore } from "../../data/session"
import { useLiveQuery } from "../../data/use-live-query"

export type FolderRow = FolderNode & { count: number }

type Folders = { tree: FolderRow[]; folders: Stored<"folders">[]; loaded: boolean }

/** Live note folders: the tree in display order (with note counts, subfolders included) and the flat list. */
export function useFolders(): Folders {
  const store = useStore()
  return useLiveQuery<Folders>(
    async () => {
      const [folders, counts] = await Promise.all([allFolders(store.db), folderNoteCounts(store.db)])
      return { folders, tree: buildFolderTree(folders).map((n) => ({ ...n, count: counts.get(n.folder.id) ?? 0 })), loaded: true }
    },
    [store],
    { tree: [], folders: [], loaded: false },
  )
}
