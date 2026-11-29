import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./sign-in"

/**
 * Locked notebooks on the web (R1-4 with lockNotebook/removeNotebookLock): lock with a PIN, open
 * again after a reload with the PIN, draw while locked, and remove the lock. No page thumbnail is
 * kept while the notebook is locked (plan 7.1).
 */
const canvas = (page: Page) => page.getByTestId("page-canvas")
const thumbs = (page: Page) => page.getByRole("navigation", { name: "Pages" }).locator("img")

async function drag(page: Page, from: [number, number], to: [number, number]) {
  const box = (await canvas(page).boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  for (let k = 1; k <= 8; k++) await page.mouse.move(box.x + box.width * (from[0] + ((to[0] - from[0]) * k) / 8), box.y + box.height * (from[1] + ((to[1] - from[1]) * k) / 8))
  await page.mouse.up()
}

async function pageCacheRows(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const name = (await indexedDB.databases()).map((d) => d.name).find((n) => n?.startsWith("personal-"))
    if (!name) return -1
    return new Promise<number>((resolve, reject) => {
      const req = indexedDB.open(name)
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const c = req.result.transaction("page_cache", "readonly").objectStore("page_cache").count()
        c.onsuccess = () => {
          req.result.close()
          resolve(c.result)
        }
      }
    })
  })
}

test("locked notebooks: lock, unlock after a reload, draw while locked, remove the lock", async ({ browser }) => {
  test.setTimeout(120_000)
  const ctx = await browser.newContext()
  const a = await ctx.newPage()
  await signIn(a)
  await a.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /All notes/ }).click()
  await a.getByRole("button", { name: "New notebook" }).filter({ visible: true }).click()
  await a.getByLabel("Name").fill(`Diary ${Date.now().toString(36)}`)
  await a.getByRole("button", { name: "Create notebook" }).click()
  await drag(a, [0.2, 0.2], [0.7, 0.22])
  await expect(canvas(a)).toHaveAttribute("data-strokes", "1")
  await expect(thumbs(a)).toHaveCount(1, { timeout: 10_000 })

  // Lock with a six-digit PIN (typed twice).
  await a.getByRole("button", { name: "More" }).click()
  await a.getByRole("button", { name: "Lock notebook" }).click()
  await expect(a.getByText("Choose a PIN")).toBeVisible()
  await a.waitForTimeout(400) // the sheet's PIN pad listens once it has opened
  await a.keyboard.type("123456", { delay: 50 })
  await expect(a.getByText("Enter the PIN again")).toBeVisible()
  await a.keyboard.type("123456", { delay: 50 })
  await a.keyboard.press("Enter")
  await expect(canvas(a)).toHaveAttribute("data-strokes", "1", { timeout: 30_000 })
  await expect(thumbs(a)).toHaveCount(0)
  expect(await pageCacheRows(a)).toBe(0)

  // After a reload the PIN is needed again.
  await a.reload()
  await expect(a.getByText("This notebook is locked.", { exact: false })).toBeVisible({ timeout: 20_000 })
  await expect(canvas(a)).toHaveCount(0)
  await a.waitForTimeout(400)
  await a.keyboard.type("123456", { delay: 50 })
  await a.keyboard.press("Enter")
  await expect(canvas(a)).toHaveAttribute("data-strokes", "1", { timeout: 30_000 })

  // Ink drawn while locked is kept; still no thumbnail.
  await drag(a, [0.2, 0.3], [0.7, 0.32])
  await expect(canvas(a)).toHaveAttribute("data-strokes", "2")
  await a.waitForTimeout(2000)
  expect(await pageCacheRows(a)).toBe(0)

  // Remove the lock: the ink stays and thumbnails come back.
  await a.getByRole("button", { name: "More" }).click()
  await a.getByRole("button", { name: "Remove lock" }).click()
  await a.getByRole("dialog", { name: "Remove the lock?" }).getByRole("button", { name: "Remove lock" }).click()
  await expect(canvas(a)).toHaveAttribute("data-strokes", "2", { timeout: 30_000 })
  await expect(thumbs(a)).toHaveCount(1, { timeout: 10_000 })

  await ctx.close()
})
