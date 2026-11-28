import { describe, expect, it } from "vitest"
import { buildThemeSource, readCurrentTheme } from "../../scripts/theme-source.mjs"
import { colors, fontFamilies, radius, spacing, type } from "./tokens"

describe("theme tokens", () => {
  it("are up to date with docs/design/tokens.json", () => {
    expect(readCurrentTheme()).toBe(buildThemeSource())
  })

  it("has every colour in both themes", () => {
    expect(Object.keys(colors.dark).sort()).toEqual(Object.keys(colors.light).sort())
    expect(colors.light.brandBlue).toBe("#3640DB")
    expect(colors.dark.canvas).toBe("#0B0E24")
  })

  it("converts sizes to numbers and letter-spacing to points", () => {
    expect(spacing.s4).toBe(16)
    expect(radius.xl).toBe(12)
    expect(type.title1).toMatchObject({ fontFamily: "PlusJakartaSans_800ExtraBold", fontSize: 32, lineHeight: 38, letterSpacing: -0.8 })
    expect(type.code.fontFamily).toBe("JetBrainsMono_400Regular")
  })

  it("lists every font family a type style uses", () => {
    for (const style of Object.values(type)) expect(fontFamilies).toContain(style.fontFamily)
  })
})
