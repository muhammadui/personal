import { highlightParts } from "@personal/client"
import { Text, type StyleProp, type TextStyle } from "react-native"
import { useTheme } from "../theme/use-theme"

/** Text with the query words marked (PhoneSearch `<mark>`: tint-blue background, accent text). */
export function Highlighted({ text, query, style, numberOfLines }: { text: string; query: string; style?: StyleProp<TextStyle>; numberOfLines?: number }) {
  const t = useTheme()
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {highlightParts(text, query).map((p, i) =>
        p.hit ? (
          <Text key={i} style={{ backgroundColor: t.color.tintBlue, color: t.color.textAccent }}>
            {p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </Text>
  )
}
