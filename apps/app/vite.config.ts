import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { VitePWA } from "vite-plugin-pwa"
import { execSync } from "node:child_process"

function buildId(): string {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()
  } catch {
    return "dev"
  }
}

export default defineConfig({
  // Shown in Settings so anyone can tell which version a device is running.
  define: { __APP_BUILD__: JSON.stringify(buildId()) },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      registerType: "autoUpdate",
      injectRegister: false,
      injectManifest: { globPatterns: ["**/*.{js,css,html,svg,png,woff2,wasm}"] },
      devOptions: { enabled: true, type: "module" },
      manifest: {
        id: "/",
        name: "Personal",
        short_name: "Personal",
        description: "Notes and tasks that work offline.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#F7F8FC",
        theme_color: "#F7F8FC",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        // Quick note (R0-6): long-press (Android) or right-click (desktop) the installed app's icon.
        shortcuts: [{ name: "New note", short_name: "New note", description: "Open a blank note, ready to type", url: "/notes/new", icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] }],
      },
    }),
  ],
  server: {
    proxy: {
      // API_PROXY_TARGET lets a second local stack run beside the usual one (another port).
      "/api": { target: process.env.API_PROXY_TARGET ?? "http://localhost:8787", changeOrigin: false, ws: true },
    },
  },
  build: { target: "es2022", sourcemap: true },
})
