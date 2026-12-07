import { afterEach, describe, expect, it, vi } from "vitest"
import plugin from "../../plugins/with-app-shortcuts"
import { redirectSystemPath } from "../app/+native-intent"
import { isQuickNoteLink, onQuickNote, QUICK_NOTE_LINK, takeQuickNote } from "./quick-note"

type Manifest = { manifest: { application: { activity: { $: Record<string, string>; "intent-filter"?: unknown[]; "meta-data"?: { $: Record<string, string> }[] }[] }[] } }

afterEach(() => void takeQuickNote())

describe("quick note link (R0-6)", () => {
  it("recognises the shortcut's link however Expo Router passes it", () => {
    for (const p of [QUICK_NOTE_LINK, "personal:///new-note", "/new-note", "new-note", "/new-note/", "/new-note?from=shortcut"]) expect(isQuickNoteLink(p)).toBe(true)
    for (const p of ["/note/new-note", "/notes", "personal://note/123", "/today", ""]) expect(isQuickNoteLink(p)).toBe(false)
  })

  it("turns a cold-start link into a request and shows Today; a warm one stays put", () => {
    expect(redirectSystemPath({ path: QUICK_NOTE_LINK, initial: true })).toBe("/today")
    expect(takeQuickNote()).toBe(true)
    expect(takeQuickNote()).toBe(false) // taken once

    const seen = vi.fn()
    const off = onQuickNote(seen)
    expect(redirectSystemPath({ path: "/new-note", initial: false })).toBeNull()
    expect(seen).toHaveBeenCalledTimes(1)
    off()
    expect(takeQuickNote()).toBe(true)
  })

  it("passes every other link through unchanged", () => {
    expect(redirectSystemPath({ path: "/note/0193", initial: true })).toBe("/note/0193")
    expect(takeQuickNote()).toBe(false)
  })
})

describe("Android app shortcut (plugins/with-app-shortcuts.js)", () => {
  it("opens the quick-note link in the app's own activity", () => {
    const xml = plugin.shortcutsXml("com.muhammadbniu.personal")
    expect(plugin.LINK).toBe(QUICK_NOTE_LINK)
    expect(xml).toContain('android:shortcutId="new-note"')
    expect(xml).toContain(`android:data="${QUICK_NOTE_LINK}"`)
    expect(xml).toContain('android:targetClass="com.muhammadbniu.personal.MainActivity"')
    expect(xml).toContain('android:shortcutShortLabel="@string/shortcut_new_note"')
  })

  it("links the shortcuts from the main activity once", () => {
    const manifest: Manifest = {
      manifest: {
        application: [
          {
            activity: [
              { $: { "android:name": ".MainActivity" }, "intent-filter": [{ action: [{ $: { "android:name": "android.intent.action.MAIN" } }], category: [{ $: { "android:name": "android.intent.category.LAUNCHER" } }] }] },
            ],
          },
        ],
      },
    }
    plugin.addShortcutsMetaData(plugin.addShortcutsMetaData(manifest))
    expect(manifest.manifest.application[0]!.activity[0]!["meta-data"]).toEqual([{ $: { "android:name": "android.app.shortcuts", "android:resource": "@xml/app_shortcuts" } }])
  })
})
