import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./sign-in"

/**
 * R0-7: save a typed note as a template on one device; on a second device, after sync, the
 * template is not in All notes, and a new note started from it gets its content.
 * R0-6: the quick-note shortcut and /notes/new open a blank note ready for typing.
 */
const nav = (page: Page) => page.getByRole("navigation", { name: "Main" })
const prose = (page: Page) => page.locator(".note-prose")

test("templates: save as template on one device, start a note from it on another", async ({ browser }) => {
  const stamp = Date.now().toString(36)
  const name = `Standup ${stamp}`
  const laptop = await browser.newContext()
  const phone = await browser.newContext()
  const a = await laptop.newPage()
  const b = await phone.newPage()
  await signIn(a)
  await signIn(b)

  // Laptop: a note, then More → Save as template.
  await nav(a).getByRole("link", { name: /All notes/ }).click()
  await a.locator("header").getByRole("button", { name: "New note", exact: true }).click()
  await prose(a).click()
  await a.keyboard.type(`Daily ${stamp}`)
  await a.keyboard.press("Enter")
  await a.keyboard.type(`Yesterday ${stamp}`)
  await a.getByRole("button", { name: "More" }).click()
  await a.getByRole("dialog", { name: "Note actions" }).getByText("Save as template").click()
  const sheet = a.getByRole("dialog", { name: "Save as template" })
  await sheet.getByLabel("Template name").fill(name)
  await sheet.getByRole("button", { name: "Save template" }).click()
  await expect(sheet).toBeHidden()

  // Phone: a new note offers the template under "Your templates" once it has synced.
  await nav(b).getByRole("link", { name: /All notes/ }).click()
  await expect(b.getByText(`Daily ${stamp}`).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 })
  // The template itself is not listed as a note.
  await expect(b.getByText(name).filter({ visible: true })).toHaveCount(0)
  await b.locator("header").getByRole("button", { name: "New note", exact: true }).click()
  const own = b.getByRole("group", { name: "Your templates" })
  await own.getByRole("button", { name }).click({ timeout: 15_000 })
  await expect(prose(b)).toContainText(`Daily ${stamp}`)
  await expect(prose(b)).toContainText(`Yesterday ${stamp}`)

  // The copy is an ordinary note: edits to it do not change the template.
  await b.keyboard.type(` copy ${stamp}`)
  await nav(b).getByRole("link", { name: /All notes/ }).click()
  await expect(b.getByText(`Daily ${stamp}`).filter({ visible: true })).toHaveCount(2, { timeout: 15_000 })
  await expect(b.getByText(name).filter({ visible: true })).toHaveCount(0)

  // Laptop: Settings → Templates lists it.
  await a.goto("/settings")
  await expect(a.getByText(name).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 })

  await laptop.close()
  await phone.close()
})

test("quick note: the shortcut and /notes/new open a blank note ready for typing", async ({ page }) => {
  const stamp = Date.now().toString(36)
  await signIn(page)

  // The shortcut from another screen.
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "Today" }).first()).toBeVisible()
  await page.keyboard.press("ControlOrMeta+Alt+KeyN")
  await expect(page).toHaveURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 10_000 })
  await expect(prose(page)).toBeFocused({ timeout: 10_000 })
  await page.keyboard.type(`Quick ${stamp}`)
  await expect(prose(page)).toContainText(`Quick ${stamp}`)
  await nav(page).getByRole("link", { name: /All notes/ }).click()
  await expect(page.getByText(`Quick ${stamp}`).filter({ visible: true }).first()).toBeVisible()

  // The shortcut works while typing in another field.
  await nav(page).getByRole("link", { name: "Today" }).click()
  const addTask = page.getByPlaceholder(/Add a task/)
  await addTask.click()
  await page.keyboard.type("Half a task")
  await expect(addTask).toBeFocused()
  await page.keyboard.press("ControlOrMeta+Alt+KeyN")
  await expect(page).toHaveURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 10_000 })
  await expect(prose(page)).toBeFocused({ timeout: 10_000 })

  // The link the PWA shortcut opens.
  await page.goto("/notes/new")
  await expect(page).toHaveURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 10_000 })
  await expect(prose(page)).toBeFocused({ timeout: 10_000 })
  await page.keyboard.type(`Second ${stamp}`)
  await nav(page).getByRole("link", { name: /All notes/ }).click()
  await expect(page.getByText(`Second ${stamp}`).filter({ visible: true }).first()).toBeVisible()
})
