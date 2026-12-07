import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./sign-in"

/**
 * R1-5..R1-8 "Done when": a sticky note and a lasso move made on two offline browsers merge
 * after reconnecting, and the whiteboard pans and zooms. Needs e2e@example.com in ALLOWED_EMAILS
 * (apps/api/.dev.vars).
 */
const nav = (page: Page) => page.getByRole("navigation", { name: "Main" })
const canvas = (page: Page) => page.getByTestId("page-canvas")
const itemList = (page: Page) => page.getByRole("list", { name: "Notes and stickers on this page" })

async function goOnline(page: Page) {
  await page.context().setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event("online")))
}

async function at(page: Page, [fx, fy]: [number, number]): Promise<[number, number]> {
  const box = await canvas(page).boundingBox()
  if (!box) throw new Error("No page canvas")
  return [box.x + box.width * fx, box.y + box.height * fy]
}

/** Drag the mouse through points given as fractions of the board's width and height. */
async function path(page: Page, points: [number, number][], steps = 8) {
  const [x0, y0] = await at(page, points[0]!)
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  let [px, py] = [x0, y0]
  for (const p of points.slice(1)) {
    const [x, y] = await at(page, p)
    for (let i = 1; i <= steps; i++) await page.mouse.move(px + ((x - px) * i) / steps, py + ((y - py) * i) / steps)
    ;[px, py] = [x, y]
  }
  await page.mouse.up()
}

async function tap(page: Page, p: [number, number]) {
  const [x, y] = await at(page, p)
  await page.mouse.click(x, y)
}

test("whiteboards: a sticky note and a lasso move made offline merge, and the board pans and zooms", async ({ browser }) => {
  test.setTimeout(150_000)
  const title = `Board ${Date.now().toString(36)}`
  const laptop = await browser.newContext()
  const phone = await browser.newContext()
  const a = await laptop.newPage()
  const b = await phone.newPage()
  await signIn(a)
  await signIn(b)

  // Laptop: a new blank whiteboard.
  await nav(a).getByRole("link", { name: /All notes/ }).click()
  await a.getByRole("button", { name: "New notebook" }).filter({ visible: true }).click()
  await a.getByRole("radio", { name: "Whiteboard" }).click()
  await a.getByLabel("Name").fill(title)
  await expect(a.getByRole("radio", { name: /^Blank/ })).toHaveAttribute("aria-checked", "true")
  await a.getByRole("button", { name: "Create whiteboard" }).click()
  await expect(canvas(a)).toHaveAttribute("data-strokes", "0", { timeout: 15_000 })
  await expect(canvas(a)).toHaveAttribute("data-items", "0")

  // The add tools are in the toolbar, with the hand on a whiteboard.
  for (const name of ["Sticky note", "Text box", "Sticker", "Select", "Hand"]) await expect(a.getByRole("button", { name, exact: true })).toBeVisible()

  // One stroke, drawn while online, so both devices have it.
  await path(a, [
    [0.3, 0.3],
    [0.6, 0.3],
  ])
  await expect(canvas(a)).toHaveAttribute("data-strokes", "1")

  // Phone: the whiteboard arrives with its stroke.
  await nav(b).getByRole("link", { name: /All notes/ }).click()
  await b.getByText(title).filter({ visible: true }).first().click({ timeout: 20_000 })
  await expect(canvas(b)).toHaveAttribute("data-strokes", "1", { timeout: 20_000 })

  // Both offline. Laptop adds a sticky note and types in it.
  await laptop.setOffline(true)
  await phone.setOffline(true)
  await a.getByRole("button", { name: "Sticky note", exact: true }).click()
  await tap(a, [0.75, 0.75])
  const note = a.getByRole("textbox", { name: "Sticky note text" })
  await expect(note).toBeFocused()
  // Typed key by key, as a person does (the field must keep up with fast typing).
  await note.pressSequentially("Buy milk and bread")
  await note.press("Escape")
  await expect(canvas(a)).toHaveAttribute("data-items", "1")
  await expect(itemList(a)).toContainText("Sticky note: Buy milk and bread")

  // Phone lassoes the stroke and drags it down.
  await b.getByRole("button", { name: "Select", exact: true }).click()
  await path(b, [
    [0.22, 0.18],
    [0.68, 0.18],
    [0.68, 0.42],
    [0.22, 0.42],
    [0.22, 0.2],
  ])
  await expect(canvas(b)).toHaveAttribute("data-selected", "1")
  await expect(b.getByRole("toolbar", { name: "Selection" })).toBeVisible()
  await path(b, [
    [0.45, 0.3],
    [0.45, 0.55],
  ])
  await expect(canvas(b)).toHaveAttribute("data-patched", "1")
  await b.waitForTimeout(1000)
  await expect(canvas(a)).toHaveAttribute("data-patched", "0")
  await expect(canvas(b)).toHaveAttribute("data-items", "0")

  // Back online: the note and the move on both devices.
  await goOnline(a)
  await goOnline(b)
  await expect(canvas(b)).toHaveAttribute("data-items", "1", { timeout: 20_000 })
  await expect(itemList(b)).toContainText("Sticky note: Buy milk and bread")
  await expect(canvas(a)).toHaveAttribute("data-patched", "1", { timeout: 20_000 })
  await expect(canvas(a)).toHaveAttribute("data-strokes", "1")

  // Pan and zoom on the laptop: the zoom buttons, the mouse wheel, ctrl + wheel, and Space-drag.
  await expect(canvas(a)).toHaveAttribute("data-zoom", "1.00")
  await a.getByRole("button", { name: "Zoom in" }).click()
  await expect(canvas(a)).toHaveAttribute("data-zoom", "1.25")
  await a.getByRole("button", { name: /^Zoom 125%/ }).click()
  await expect(canvas(a)).toHaveAttribute("data-zoom", "1.00")

  const view0 = await canvas(a).getAttribute("data-view")
  const [cx, cy] = await at(a, [0.5, 0.5])
  await a.mouse.move(cx, cy)
  await a.mouse.wheel(0, 200)
  await expect(canvas(a)).not.toHaveAttribute("data-view", view0 ?? "")
  await a.keyboard.down("Control")
  await a.mouse.wheel(0, -300)
  await a.keyboard.up("Control")
  await expect.poll(async () => Number(await canvas(a).getAttribute("data-zoom"))).toBeGreaterThan(1)

  const view1 = await canvas(a).getAttribute("data-view")
  // Space on a focused button presses it; move focus off the zoom buttons first.
  await a.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await a.keyboard.down(" ")
  await path(a, [
    [0.5, 0.5],
    [0.3, 0.3],
  ])
  await a.keyboard.up(" ")
  await expect(canvas(a)).not.toHaveAttribute("data-view", view1 ?? "")
  // Panning drew nothing.
  await expect(canvas(a)).toHaveAttribute("data-strokes", "1")

  // Show everything brings the note and the stroke into view.
  await a.getByRole("button", { name: "Show everything" }).click()
  await expect(canvas(a)).toHaveAttribute("data-items", "1")

  await laptop.close()
  await phone.close()
})
