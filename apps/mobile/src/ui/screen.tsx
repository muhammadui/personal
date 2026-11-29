import type { ReactNode } from "react"
import { ScrollView, View, type ScrollViewProps } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useTheme } from "../theme/use-theme"

type Props = {
  children: ReactNode
  /** A header above the scrolling content (BackHeader on pushed screens). */
  header?: ReactNode
  /** surface for the task detail, canvas elsewhere. */
  background?: "canvas" | "surface"
  /** Tab screens leave room for the tab bar. */
  tabs?: boolean
  testID?: string
  keyboardShouldPersistTaps?: ScrollViewProps["keyboardShouldPersistTaps"]
}

/** A phone screen: canvas background, 20px side padding, 16px between blocks, scrolling. */
export function Screen({ children, header, background = "canvas", tabs = false, testID, keyboardShouldPersistTaps = "handled" }: Props) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: t.color[background] }}>
      {header ?? <View style={{ height: insets.top }} />}
      <ScrollView
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        contentContainerStyle={{ paddingHorizontal: t.spacing.s5, paddingTop: header ? 4 : 12, paddingBottom: tabs ? 24 : insets.bottom + 24, gap: t.spacing.s4, flexGrow: 1 }}
      >
        {children}
      </ScrollView>
    </View>
  )
}
