// Turns docs/design/tokens.json into the source of src/theme/tokens.ts.
// Shared by scripts/generate-theme.mjs (writes the file) and the test (checks it is current).
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
export const tokensPath = resolve(here, "../../../docs/design/tokens.json")
export const outputPath = resolve(here, "../src/theme/tokens.ts")

const px = (value) => {
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(value)
  if (!match) throw new Error(`Expected a px value, got ${value}`)
  return Number(match[1])
}

const camel = (name) => name.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase())

// React Native needs one font family per weight (static font files), named as expo-google-fonts exports them.
const familyFiles = {
  sans: {
    400: "PlusJakartaSans_400Regular",
    500: "PlusJakartaSans_500Medium",
    600: "PlusJakartaSans_600SemiBold",
    700: "PlusJakartaSans_700Bold",
    800: "PlusJakartaSans_800ExtraBold",
  },
  mono: {
    400: "JetBrainsMono_400Regular",
    600: "JetBrainsMono_600SemiBold",
  },
}

/** The tokens.ts currently on disk (for the up-to-date test). */
export function readCurrentTheme() {
  return readFileSync(outputPath, "utf8")
}

export function buildThemeSource() {
  const tokens = JSON.parse(readFileSync(tokensPath, "utf8"))

  const light = {}
  const dark = {}
  for (const t of tokens.color.tokens) {
    light[camel(t.name)] = t.value.light
    dark[camel(t.name)] = t.value.dark
  }

  const type = {}
  for (const group of tokens.type.groups) {
    for (const s of group.styles) {
      const fontSize = px(s.fontSize)
      const fontFamily = familyFiles[group.family]?.[s.fontWeight]
      if (!fontFamily) throw new Error(`No bundled font for ${group.family} ${s.fontWeight}`)
      const style = { fontFamily, fontSize, lineHeight: px(s.lineHeight) }
      if (s.letterSpacing) {
        const em = Number(String(s.letterSpacing).replace("em", ""))
        style.letterSpacing = Math.round(em * fontSize * 100) / 100
      }
      type[camel(s.name)] = style
    }
  }

  const spacing = {}
  for (const t of tokens.spacing.tokens) spacing[camel(t.name.replace(/^space-/, "s"))] = px(t.value)
  const radius = {}
  for (const t of tokens.radius.tokens) radius[camel(t.name.replace(/^radius-/, ""))] = px(t.value)
  const shadow = {}
  for (const t of tokens.shadow.tokens) shadow[camel(t.name.replace(/^shadow-/, ""))] = t.value

  const fonts = [...new Set(Object.values(familyFiles).flatMap((f) => Object.values(f)))]
  const json = (v) => JSON.stringify(v, null, 2)

  return `// Generated from docs/design/tokens.json by scripts/generate-theme.mjs. Do not edit by hand.
// Run \`pnpm --filter mobile theme\` after changing the tokens.

export const colors = {
  light: ${json(light).replace(/\n/g, "\n  ")},
  dark: ${json(dark).replace(/\n/g, "\n  ")},
} as const

export type ColorName = keyof typeof colors.light
export type Palette = Record<ColorName, string>

/** Type styles. letterSpacing is in points (em x font size), as React Native expects. */
export const type = ${json(type)} as const

export type TypeStyle = keyof typeof type

/** spacing.s4 = space-4 = 16. */
export const spacing = ${json(spacing)} as const

export const radius = ${json(radius)} as const

/** CSS box-shadow strings; React Native supports the boxShadow style prop. */
export const shadow = ${json(shadow)} as const

/** Every font family the type styles use; each must be loaded at start. */
export const fontFamilies = ${json(fonts)} as const
`
}
