import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./sign-in"

/**
 * R1-2..R1-4 "Done when": strokes drawn on two offline browsers merge after reconnecting, the
 * eraser works on strokes drawn on the other device, and adding, reordering and deleting pages
 * syncs. Needs e2e@example.com in ALLOWED_EMAILS (apps/api/.dev.vars).
 */
const nav = (page: Page) => page.getByRole("navigation", { name: "Main" })
const canvas = (page: Page) => page.getByTestId("page-canvas")
const strip = (page: Page) => page.getByRole("navigation", { name: "Pages" })

async function goOnline(page: Page) {
  await page.context().setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event("online")))
}

/** Drag the mouse across the page, from and to fractions of its width and height (keep to the top half: the page is taller than the window). */
async function drag(page: Page, from: [number, number], to: [number, number], steps = 12) {
  const box = await canvas(page).boundingBox()
  if (!box) throw new Error("No page canvas")
  const at = ([fx, fy]: [number, number]) => [box.x + box.width * fx, box.y + box.height * fy] as const
  const [x0, y0] = at(from)
  const [x1, y1] = at(to)
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  for (let i = 1; i <= steps; i++) await page.mouse.move(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps)
  await page.mouse.up()
}

async function pageOrder(page: Page): Promise<string[]> {
  return strip(page)
    .locator("[data-page-id]")
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-page-id") ?? ""))
}

test("notebooks: offline strokes merge, the eraser works across devices, and page changes sync", async ({ browser }) => {
  test.setTimeout(150_000)
  const title = `Sketchbook ${Date.now().toString(36)}`
  const laptop = await browser.newContext()
  const phone = await browser.newContext()
  const a = await laptop.newPage()
  const b = await phone.newPage()
  await signIn(a)
  await signIn(b)

  // Laptop: a new notebook from the Notes screen.
  await nav(a).getByRole("link", { name: /All notes/ }).click()
  await a.getByRole("button", { name: "New notebook" }).filter({ visible: true }).click()
  await a.getByLabel("Name").fill(title)
  await a.getByRole("radio", { name: "Grid" }).click()
  await a.getByRole("button", { name: "Create notebook" }).click()
  await expect(canvas(a)).toHaveAttribute("data-strokes", "0", { timeout: 15_000 })
  await expect(a.getByRole("textbox", { name: "Notebook name" })).toHaveValue(title)

  // Phone: the notebook arrives and opens.
  await nav(b).getByRole("link", { name: /All notes/ }).click()
  await b.getByText(title).filter({ visible: true }).first().click({ timeout: 20_000 })
  await expect(canvas(b)).toHaveAttribute("data-strokes", "0", { timeout: 15_000 })

  // Both offline, each draws one stroke.
  await laptop.setOffline(true)
  await phone.setOffline(true)
  await drag(a, [0.15, 0.25], [0.85, 0.25])
  await drag(b, [0.15, 0.45], [0.85, 0.47])
  await expect(canvas(a)).toHaveAttribute("data-strokes", "1")
  await expect(canvas(b)).toHaveAttribute("data-strokes", "1")
  await b.waitForTimeout(1000)
  await expect(canvas(a)).toHaveAttribute("data-strokes", "1")

  // Back online: both strokes on both devices.
  await goOnline(a)
  await goOnline(b)
  await expect(canvas(a)).toHaveAttribute("data-strokes", "2", { timeout: 20_000 })
  await expect(canvas(b)).toHaveAttribute("data-strokes", "2", { timeout: 20_000 })

  // Phone erases part of the laptop's stroke: a cut, which reaches the laptop.
  await b.getByRole("button", { name: "Eraser" }).click()
  await expect(b.getByRole("radio", { name: "Erase part of a stroke" })).toHaveAttribute("aria-checked", "true")
  await drag(b, [0.5, 0.18], [0.5, 0.32])
  await expect(canvas(b)).toHaveAttribute("data-cuts", "1")
  await expect(canvas(b)).toHaveAttribute("data-strokes", "2")
  await expect(canvas(a)).toHaveAttribute("data-cuts", "1", { timeout: 20_000 })

  // Laptop erases the phone's whole stroke.
  await a.getByRole("button", { name: "Eraser" }).click()
  await a.getByRole("radio", { name: "Erase whole strokes" }).click()
  await drag(a, [0.4, 0.4], [0.4, 0.52])
  await expect(canvas(a)).toHaveAttribute("data-strokes", "1")
  await expect(canvas(b)).toHaveAttribute("data-strokes", "1", { timeout: 20_000 })

  // Undo on the laptop brings the stroke back, everywhere.
  await a.getByRole("button", { name: "Undo" }).click()
  await expect(canvas(a)).toHaveAttribute("data-strokes", "2")
  await expect(canvas(b)).toHaveAttribute("data-strokes", "2", { timeout: 20_000 })

  // Pages: add two, move the last one earlier, delete the second. The phone ends up the same.
  const first = (await pageOrder(a))[0]!
  await strip(a).getByRole("button", { name: "Add page" }).click()
  await expect(strip(a).locator("[data-page-id]")).toHaveCount(2)
  await strip(a).getByRole("button", { name: "Add page" }).click()
  await expect(strip(a).locator("[data-page-id]")).toHaveCount(3)
  const [, second, third] = await pageOrder(a)
  // The third page is open (just added): move it earlier, so the order is first, third, second.
  await expect(strip(a).getByRole("button", { name: "Page 3" })).toHaveAttribute("aria-current", "page")
  await a.getByRole("button", { name: "Page options" }).click()
  await a.getByRole("button", { name: "Move earlier" }).click()
  await a.keyboard.press("Escape")
  await expect.poll(() => pageOrder(a)).toEqual([first, third, second])
  await expect.poll(() => pageOrder(b), { timeout: 20_000 }).toEqual([first, third, second])

  // Draw on the second page, bookmark it, then delete the page that is now third.
  await a.getByRole("button", { name: "Pen", exact: true }).click()
  await drag(a, [0.2, 0.2], [0.6, 0.25])
  await expect(canvas(a)).toHaveAttribute("data-strokes", "1")
  await a.getByRole("button", { name: "Bookmark page" }).click()
  await expect(strip(b).getByRole("button", { name: "Page 2, bookmarked" })).toBeVisible({ timeout: 20_000 })
  await strip(a).getByRole("button", { name: "Page 3" }).click()
  await a.getByRole("button", { name: "Page options" }).click()
  await a.getByRole("button", { name: "Delete page" }).click()
  await expect.poll(() => pageOrder(a)).toEqual([first, third])
  await expect.poll(() => pageOrder(b), { timeout: 20_000 }).toEqual([first, third])

  // The deleted page is in Trash as "Page 3 of <title>".
  await a.goto("/trash")
  await expect(a.getByText(`Page 3 of ${title}`)).toBeVisible()

  await laptop.close()
  await phone.close()
})
