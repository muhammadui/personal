import { defineConfig } from "vite"

/**
 * The phone editor page (N-B4): one script and one stylesheet with the fonts inlined, which
 * apps/mobile/scripts/build-editor-page.mjs puts into a single HTML file bundled with the app,
 * so the editor works offline and never loads the live site.
 */
export default defineConfig({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  publicDir: false,
  build: {
    target: "es2020",
    outDir: "native-editor-dist",
    emptyOutDir: true,
    minify: true,
    sourcemap: false,
    cssCodeSplit: false,
    // Library mode inlines every asset (the font files) as data URLs.
    lib: { entry: "src/native-editor/main.ts", formats: ["iife"], name: "PersonalEditor", fileName: () => "editor.js", cssFileName: "editor" },
  },
})
