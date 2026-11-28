// Generated from docs/design/tokens.json by scripts/generate-theme.mjs. Do not edit by hand.
// Run `pnpm --filter mobile theme` after changing the tokens.

export const colors = {
  light: {
    "brandBlue": "#3640DB",
    "brandBlueHover": "#2A33B8",
    "brandNavy": "#0E1446",
    "brandLavender": "#B9BEF7",
    "tintBlue": "#EEF0FD",
    "textAccent": "#3640DB",
    "canvas": "#F7F8FC",
    "surface": "#FFFFFF",
    "surfaceSunken": "#F1F2F8",
    "line": "#E4E6F0",
    "lineControl": "#868CA6",
    "ink": "#12152B",
    "inkSecondary": "#33384F",
    "inkMuted": "#5B6078",
    "inkFaint": "#6B7089",
    "inkOnBrand": "#FFFFFF",
    "warn": "#B45309",
    "warnTint": "#FDF1E4",
    "warnInk": "#8A4A0B",
    "success": "#1F7A4D",
    "successTint": "#E6F4EC",
    "danger": "#C2262E",
    "dangerTint": "#FDECEC",
    "noteLilac": "#EEF0FD",
    "noteSand": "#FBF0E2",
    "noteMint": "#E5F3EB",
    "scrim": "rgba(11,14,36,0.48)"
  },
  dark: {
    "brandBlue": "#4F58EC",
    "brandBlueHover": "#6870F2",
    "brandNavy": "#1B2048",
    "brandLavender": "#B9BEF7",
    "tintBlue": "#1F2560",
    "textAccent": "#A9AFF7",
    "canvas": "#0B0E24",
    "surface": "#141838",
    "surfaceSunken": "#1B2048",
    "line": "#272D5C",
    "lineControl": "#6F76A3",
    "ink": "#F2F3FA",
    "inkSecondary": "#C9CCE0",
    "inkMuted": "#A3A8C6",
    "inkFaint": "#8A90B3",
    "inkOnBrand": "#FFFFFF",
    "warn": "#F2A65A",
    "warnTint": "#3A2614",
    "warnInk": "#F7C48E",
    "success": "#5CC98E",
    "successTint": "#12301F",
    "danger": "#F07178",
    "dangerTint": "#3A1418",
    "noteLilac": "#1F2560",
    "noteSand": "#2E2318",
    "noteMint": "#14291E",
    "scrim": "rgba(0,0,0,0.6)"
  },
} as const

export type ColorName = keyof typeof colors.light
export type Palette = Record<ColorName, string>

/** Type styles. letterSpacing is in points (em x font size), as React Native expects. */
export const type = {
  "display": {
    "fontFamily": "PlusJakartaSans_800ExtraBold",
    "fontSize": 40,
    "lineHeight": 44,
    "letterSpacing": -1.2
  },
  "title1": {
    "fontFamily": "PlusJakartaSans_800ExtraBold",
    "fontSize": 32,
    "lineHeight": 38,
    "letterSpacing": -0.8
  },
  "title2": {
    "fontFamily": "PlusJakartaSans_800ExtraBold",
    "fontSize": 24,
    "lineHeight": 30,
    "letterSpacing": -0.48
  },
  "title3": {
    "fontFamily": "PlusJakartaSans_700Bold",
    "fontSize": 18,
    "lineHeight": 24,
    "letterSpacing": -0.18
  },
  "bodyLg": {
    "fontFamily": "PlusJakartaSans_400Regular",
    "fontSize": 17,
    "lineHeight": 28
  },
  "body": {
    "fontFamily": "PlusJakartaSans_500Medium",
    "fontSize": 15,
    "lineHeight": 22
  },
  "bodyStrong": {
    "fontFamily": "PlusJakartaSans_700Bold",
    "fontSize": 15,
    "lineHeight": 22
  },
  "meta": {
    "fontFamily": "PlusJakartaSans_600SemiBold",
    "fontSize": 13,
    "lineHeight": 18
  },
  "label": {
    "fontFamily": "PlusJakartaSans_700Bold",
    "fontSize": 12,
    "lineHeight": 16,
    "letterSpacing": 0.72
  },
  "caption": {
    "fontFamily": "PlusJakartaSans_700Bold",
    "fontSize": 11,
    "lineHeight": 14
  },
  "kbd": {
    "fontFamily": "JetBrainsMono_600SemiBold",
    "fontSize": 11,
    "lineHeight": 14
  },
  "code": {
    "fontFamily": "JetBrainsMono_400Regular",
    "fontSize": 14,
    "lineHeight": 22
  }
} as const

export type TypeStyle = keyof typeof type

/** spacing.s4 = space-4 = 16. */
export const spacing = {
  "s1": 4,
  "s2": 8,
  "s3": 12,
  "s4": 16,
  "s5": 20,
  "s6": 24,
  "s8": 32,
  "s10": 40,
  "s12": 48,
  "s16": 64
} as const

export const radius = {
  "xs": 2,
  "sm": 4,
  "md": 6,
  "lg": 8,
  "xl": 12,
  "full": 999
} as const

/** CSS box-shadow strings; React Native supports the boxShadow style prop. */
export const shadow = {
  "sm": "0 1px 2px rgba(14,20,70,0.06)",
  "md": "0 4px 14px rgba(14,20,70,0.08)",
  "lg": "0 16px 40px rgba(14,20,70,0.18)"
} as const

/** Every font family the type styles use; each must be loaded at start. */
export const fontFamilies = [
  "PlusJakartaSans_400Regular",
  "PlusJakartaSans_500Medium",
  "PlusJakartaSans_600SemiBold",
  "PlusJakartaSans_700Bold",
  "PlusJakartaSans_800ExtraBold",
  "JetBrainsMono_400Regular",
  "JetBrainsMono_600SemiBold"
] as const
