import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./sign-in"

/**
 * Notebook performance (plan section 11, "Playwright with 4× CPU throttling: reported, not
 * gated"). Opens a generated notebook whose first page has 2,000 strokes and prints first paint,
 * full draw and page-flip times at 1× and 4× CPU. Skipped unless NOTEBOOK_BENCH=1, because it adds
 * a large notebook to the e2e account each run.
 */
const canvas = (page: Page) => page.getByTestId("page-canvas")

test("notebook performance budget (reported)", async ({ browser }) => {
  test.skip(!process.env.NOTEBOOK_BENCH, "Set NOTEBOOK_BENCH=1 to run")
  test.setTimeout(300_000)
  const ctx = await browser.newContext()
  const a = await ctx.newPage()
  await signIn(a)
  await a.goto("/dev/ui")
  await a.getByRole("button", { name: "Generate test notebook" }).click()
  await expect(canvas(a)).toHaveAttribute("data-strokes", "2000", { timeout: 120_000 })
  const url = a.url()
  for (const throttle of [1, 4]) {
    const cdp = await ctx.newCDPSession(a)
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle })
    for (let run = 0; run < 2; run++) {
      await a.goto(url)
      const t0 = Date.now()
      await expect(canvas(a)).toHaveAttribute("data-strokes", "2000", { timeout: 120_000 })
      const open = Date.now() - t0
      const fp = await canvas(a).getAttribute("data-first-paint-ms")
      const draw = await canvas(a).getAttribute("data-draw-ms")
      // Flip to page 2 (preloaded).
      await a.waitForTimeout(1500)
      const t1 = Date.now()
      await a.getByRole("button", { name: "Page 2" }).click()
      await expect(canvas(a)).toHaveAttribute("data-strokes", "300", { timeout: 60_000 })
      const flip = Date.now() - t1
      // A redraw of the unchanged 2,000-stroke page (cached Path2D).
      await a.getByRole("button", { name: "Page 1" }).click()
      await expect(canvas(a)).toHaveAttribute("data-strokes", "2000", { timeout: 60_000 })
      const back = Date.now() - t1 - flip
      console.log(`[bench x${throttle} run${run}] route→ink ${open} ms; first paint after doc ready ${fp} ms (full draw ${draw} ms); flip to preloaded page ${flip} ms; back to 2,000-stroke page ${back} ms`)
    }
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 })
  }
  await ctx.close()
})
