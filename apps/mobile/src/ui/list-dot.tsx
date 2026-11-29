import { listColourToken } from "@personal/client"
import { View } from "react-native"
import { tokenColour } from "../theme/token-colour"
import { useTheme } from "../theme/use-theme"

/** `.ldot`: the small square colour marker for a list. */
export function ListDot({ colour, inbox = false, size = 8 }: { colour: string | null | undefined; inbox?: boolean; size?: 8 | 12 }) {
  const t = useTheme()
  return <View accessibilityElementsHidden importantForAccessibility="no" style={{ width: size, height: size, borderRadius: t.radius.xs, backgroundColor: tokenColour(t.color, listColourToken(colour, inbox)) }} />
}
