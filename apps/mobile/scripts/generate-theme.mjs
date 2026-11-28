import { writeFileSync } from "node:fs"
import { buildThemeSource, outputPath } from "./theme-source.mjs"

writeFileSync(outputPath, buildThemeSource())
console.log(`Wrote ${outputPath}`)
