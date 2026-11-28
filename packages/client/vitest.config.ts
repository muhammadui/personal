import { defineConfig } from "vitest/config"

// Node, not jsdom: the data layer must run without a browser. Tests of the browser adapter opt
// in to jsdom with a `@vitest-environment jsdom` comment at the top of the file.
export default defineConfig({
  test: { environment: "node", setupFiles: ["./src/test-setup.ts"], include: ["src/**/*.test.ts"] },
})
