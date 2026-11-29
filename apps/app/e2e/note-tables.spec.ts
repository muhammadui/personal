import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./sign-in"

/**
 * R0-2 (tables): insert a table, fill it with the keyboard, change rows and the header row with
 * the table controls, and check that edits made in different cells on two offline devices both
 * arrive on both once they reconnect.
 */
const nav = (page: Page) => page.getByRole("navigation", { name: "Main" })
const cells = (page: Page) => page.locator(".note-prose").locator("td, th")
const tableBar = (page: Page) => page.getByRole("toolbar", { name: "Table" })

async function goOnline(page: Page) {
  await page.context().setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event("online")))
}

test("tables: insert, edit with the keyboard and controls, and merge edits from two offline devices", async ({ browser }) => {
  const stamp = Date.now().toString(36)
  const title = `Budget ${stamp}`
  const laptop = await browser.newContext()
  const phone = await browser.newContext()
  const a = await laptop.newPage()
  const b = await phone.newPage()
  await signIn(a)
  await signIn(b)

  // Laptop: a new note with a title and the default 3×3 table with a header row.
  await nav(a).getByRole("link", { name: /All notes/ }).click()
  await a.locator("header").getByRole("button", { name: "New note", exact: true }).click()
  await a.locator(".note-prose").click()
  await a.keyboard.type(title)
  await a.keyboard.press("Enter")
  await expect(tableBar(a)).toHaveCount(0)
  await a.getByRole("button", { name: "Insert table" }).click()
  await expect(cells(a)).toHaveCount(9)
  await expect(a.locator(".note-prose th")).toHaveCount(3)
  await expect(tableBar(a)).toBeVisible()
  await expect(a.getByRole("button", { name: "Insert table" })).toBeDisabled()

  // Keyboard: type, Tab to the next cell.
  await a.keyboard.type("Item")
  await a.keyboard.press("Tab")
  await a.keyboard.type("Cost")
  await a.keyboard.press("Tab")
  await a.keyboard.press("Tab")
  await a.keyboard.type("Rent")
  await expect(cells(a).nth(3)).toHaveText("Rent")

  // Controls: a row below, a column right, then remove them; header row off and on.
  await tableBar(a).getByRole("button", { name: "Row below" }).click()
  await expect(cells(a)).toHaveCount(12)
  await tableBar(a).getByRole("button", { name: "Column right" }).click()
  await expect(cells(a)).toHaveCount(16)
  // The new row is row 3 and the new column is column 2: delete both from the cell they share.
  await cells(a).nth(2 * 4 + 1).click()
  await tableBar(a).getByRole("button", { name: "Delete column" }).click()
  await tableBar(a).getByRole("button", { name: "Delete row" }).click()
  await expect(cells(a)).toHaveCount(9)
  await expect(cells(a).nth(3)).toHaveText("Rent")
  await tableBar(a).getByRole("button", { name: "Header row", pressed: true }).click()
  await expect(a.locator(".note-prose th")).toHaveCount(0)
  await tableBar(a).getByRole("button", { name: "Header row", pressed: false }).click()
  await expect(a.locator(".note-prose th")).toHaveCount(3)

  // Phone: the note and its table arrive.
  await nav(b).getByRole("link", { name: /All notes/ }).click()
  await b.getByText(title).filter({ visible: true }).first().click({ timeout: 15_000 })
  await expect(cells(b).nth(3)).toHaveText("Rent", { timeout: 15_000 })
  await expect(cells(b)).toHaveCount(9)

  // Both go offline and edit different cells.
  await laptop.setOffline(true)
  await phone.setOffline(true)
  await cells(a).nth(4).click()
  await a.keyboard.type("40")
  await cells(b).nth(6).click()
  await b.keyboard.type("Food")
  await b.waitForTimeout(1000)
  await expect(cells(a).nth(6)).toHaveText("")
  await expect(cells(b).nth(4)).toHaveText("")

  // Back online: both edits on both devices.
  await goOnline(a)
  await goOnline(b)
  for (const page of [a, b]) {
    await expect(cells(page).nth(4)).toHaveText("40", { timeout: 15_000 })
    await expect(cells(page).nth(6)).toHaveText("Food", { timeout: 15_000 })
    await expect(cells(page).nth(3)).toHaveText("Rent")
  }

  await laptop.close()
  await phone.close()
})
