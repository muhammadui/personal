import * as SecureStore from "expo-secure-store"
import { Appearance } from "react-native"

export type ThemeChoice = "system" | "light" | "dark"

const KEY = "personal.theme"

/**
 * Apply Settings → Appearance to the whole app (useColorScheme follows it), and remember it so the
 * next launch starts in the right theme before the settings record is read.
 */
export function applyTheme(choice: ThemeChoice): void {
  Appearance.setColorScheme(choice === "system" ? "unspecified" : choice)
  SecureStore.setItemAsync(KEY, choice).catch((e: unknown) => console.warn("Could not remember the theme", e))
}

/** Re-apply the theme chosen last time, at start-up. */
export async function restoreTheme(): Promise<void> {
  try {
    const v = await SecureStore.getItemAsync(KEY)
    if (v === "light" || v === "dark") Appearance.setColorScheme(v)
  } catch (e) {
    console.warn("Could not read the theme", e)
  }
}
