import { useColorScheme } from "react-native"
import { colors, radius, shadow, spacing, type, type Palette } from "./tokens"

export type Theme = {
  scheme: "light" | "dark"
  color: Palette
  type: typeof type
  spacing: typeof spacing
  radius: typeof radius
  shadow: typeof shadow
}

/** The design tokens for the phone's current light or dark setting. Components never pick colours themselves. */
export function useTheme(): Theme {
  const scheme = useColorScheme() === "dark" ? "dark" : "light"
  return { scheme, color: colors[scheme], type, spacing, radius, shadow }
}
