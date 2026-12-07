import { STICKER_GRID, STICKER_STROKE, stickerFor } from "@personal/client"
import Svg, { Path } from "react-native-svg"
import { useTheme } from "../theme/use-theme"
import { tokenReader } from "./ink-colours"

/** A built-in sticker drawn from the same paths the canvas, the web and the PDF use. */
export function StickerIcon({ id, size = 32, colour }: { id: string; size?: number; colour?: string }) {
  const t = useTheme()
  const s = stickerFor(id)
  const c = tokenReader(t.color)(colour ?? s.colour)
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${STICKER_GRID} ${STICKER_GRID}`} fill={s.fill ? c : "none"} stroke={c} strokeWidth={STICKER_STROKE} strokeLinecap="round" strokeLinejoin="round">
      {s.paths.map((d, i) => (
        <Path key={i} d={d} />
      ))}
    </Svg>
  )
}
