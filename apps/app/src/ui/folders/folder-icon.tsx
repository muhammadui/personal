import { Folder } from "lucide-react"
import { listColourVar } from "../lists/list-colours"

/** A folder icon in the folder's colour (a token name, as for lists). */
export function FolderIcon({ colour, size = 18 }: { colour: string | null | undefined; size?: 14 | 16 | 18 | 20 }) {
  return (
    <span className="flex shrink-0" style={{ color: listColourVar(colour) }}>
      <Folder size={size} strokeWidth={2} aria-hidden />
    </span>
  )
}
