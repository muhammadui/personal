// Types for the CommonJS config plugin, for its tests (src/notes/quick-note.test.ts).
type ManifestActivity = { $: Record<string, string>; "meta-data"?: { $: Record<string, string> }[] }
type Manifest = { manifest: { application?: { activity?: ManifestActivity[] }[] } }

declare const withAppShortcuts: {
  (config: unknown): unknown
  shortcutsXml: (androidPackage: string) => string
  addShortcutsMetaData: <M extends Manifest>(manifest: M) => M
  LINK: string
}
export default withAppShortcuts
