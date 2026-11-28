import { Children, Fragment, isValidElement, type ReactNode } from "react"
import { View, type StyleProp, type ViewStyle } from "react-native"
import { useTheme } from "../theme/use-theme"

type Props = { children: ReactNode; warn?: boolean; style?: StyleProp<ViewStyle>; testID?: string }

/** `.list`: surface, 1px line, radius-lg; rows divided by a 1px line. `warn` tints the border for Overdue. */
export function List({ children, warn = false, style, testID }: Props) {
  const t = useTheme()
  const rows = Children.toArray(children).filter(isValidElement)
  return (
    <View
      testID={testID}
      style={[
        // `.list-warn` uses a raw hex in personal.css; the nearest token is warn-tint.
        { backgroundColor: t.color.surface, borderWidth: 1, borderColor: warn ? t.color.warnTint : t.color.line, borderRadius: t.radius.lg, overflow: "hidden" },
        style,
      ]}
    >
      {rows.map((row, i) => (
        <Fragment key={row.key ?? i}>
          {i > 0 ? <View style={{ height: 1, backgroundColor: t.color.line }} /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  )
}
