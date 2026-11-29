import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./sign-in"

/**
 * R0-1: folders and tags on screen. A folder, a subfolder, a tagged note made on one device show
 * on another; deleting the folder there moves it and its notes to Trash, and restoring brings
 * them back on both.
 */
const nav = (page: Page) => page.getByRole("navigation", { name: "Main" })

test("folders and tags sync between devices; a deleted folder restores with its notes", async ({ browser }) => {
  const stamp = Date.now().toString(36)
  const work = `Work ${stamp}`
  const meetings = `Meetings ${stamp}`
  const tag = `proj${stamp}`
  const text = `Kickoff ${stamp}`

  const laptop = await browser.newContext()
  const phone = await browser.newContext()
  const a = await laptop.newPage()
  const b = await phone.newPage()
  await signIn(a)
  await signIn(b)

  // Laptop: a folder, a folder inside it, and a tagged note in the inner folder.
  await nav(a).getByRole("link", { name: /All notes/ }).click()
  await a.getByRole("button", { name: "New folder", exact: true }).click()
  await a.getByLabel("Name").fill(work)
  await a.getByRole("button", { name: "Create folder" }).click()
  await expect(a.getByRole("heading", { level: 1, name: work, exact: true })).toBeVisible()
  await a.getByRole("button", { name: "New folder inside" }).click()
  await a.getByLabel("Name").fill(meetings)
  await a.getByRole("button", { name: "Create folder" }).click()
  await expect(a.getByRole("heading", { level: 1, name: meetings, exact: true })).toBeVisible()
  await a.locator("header").getByRole("button", { name: "New note", exact: true }).click()
  await a.locator(".note-prose").click()
  await a.keyboard.type(text)
  await expect(a.getByRole("button", { name: `In ${work} / ${meetings}. Move to another folder` })).toBeVisible()
  await a.getByRole("button", { name: "Add tag" }).click()
  await a.getByLabel("Find or create a tag").fill(tag)
  await a.keyboard.press("Enter")
  await expect(a.getByRole("button", { name: tag, pressed: true })).toBeVisible()
  await a.keyboard.press("Escape")
  await expect(a.getByText(`#${tag}`)).toBeVisible()
  // Leaving the note saves its title.
  await a.getByRole("button", { name: "Notes", exact: true }).click()
  await expect(a.getByRole("heading", { level: 1, name: meetings, exact: true })).toBeVisible()
  await expect(a.getByText(text).filter({ visible: true }).first()).toBeVisible()

  // Phone: the folders and the tag arrive; the tag view shows the note.
  await expect(nav(b).getByRole("link", { name: new RegExp(meetings) })).toBeVisible({ timeout: 15_000 })
  await nav(b).getByRole("link", { name: new RegExp(tag) }).click()
  await expect(b.getByRole("heading", { level: 1, name: `#${tag}` })).toBeVisible()
  await expect(b.getByText(text).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 })

  // Phone: delete the outer folder. It, the folder inside and the note go to Trash.
  await nav(b).getByRole("link", { name: new RegExp(work) }).click()
  await expect(b.getByRole("heading", { level: 1, name: work, exact: true })).toBeVisible()
  await b.getByRole("button", { name: "Folder actions" }).click()
  await b.getByRole("button", { name: "Delete folder" }).click()
  await b.getByRole("dialog", { name: `Delete "${work}"?` }).getByRole("button", { name: "Delete folder" }).click()
  await expect(b.getByText("Folder moved to Trash")).toBeVisible()
  await expect(nav(a).getByRole("link", { name: new RegExp(work) })).toHaveCount(0, { timeout: 15_000 })

  // Phone: restore the folder from Trash; the laptop gets the folders and the note back.
  await nav(b).getByRole("link", { name: "Trash" }).click()
  await expect(b.locator(".task", { hasText: text })).toBeVisible()
  await b.locator(".task", { hasText: work }).getByRole("button", { name: "Restore" }).click()
  await expect(b.locator(".task", { hasText: text })).toHaveCount(0)
  await nav(a).getByRole("link", { name: new RegExp(meetings) }).click({ timeout: 15_000 })
  await expect(a.getByText(text).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 })

  await laptop.close()
  await phone.close()
})
