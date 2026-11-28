import { expect, test } from "@playwright/test"
import { EMAIL, PASSWORD, signIn } from "./sign-in"

/**
 * After the session expires, signing in again (same account) resumes sync and clears the
 * "Sign in again" notice without reloading the page, and the change made meanwhile is pushed.
 */
test("signing in again after the session expires resumes sync without a reload", async ({ browser }) => {
  const laptop = await browser.newContext()
  const phone = await browser.newContext()
  const a = await laptop.newPage()
  const b = await phone.newPage()
  await signIn(a)
  await signIn(b)
  await expect(a.getByText(/synced/i).first()).toBeVisible({ timeout: 15_000 })

  // The server session ends (cookie gone); a change made now cannot sync.
  await laptop.clearCookies()
  const title = `After expiry ${Date.now()}`
  await a.getByRole("button", { name: "Task", exact: true }).click()
  await a.getByPlaceholder("Call mum tomorrow 6pm").fill(`${title} today`)
  await a.getByRole("button", { name: "Add task" }).click()
  const sheet = a.getByRole("dialog", { name: "Sign in again to sync" })
  await expect(sheet).toBeVisible({ timeout: 15_000 })

  // Sign in again in the sheet. No reload: the notice clears and the change reaches the phone.
  await sheet.getByLabel(`Password for ${EMAIL}`).fill(PASSWORD)
  await sheet.getByRole("button", { name: "Sign in and sync" }).click()
  await expect(sheet).toBeHidden()
  await expect(a.getByText("Sign in again", { exact: true })).toHaveCount(0, { timeout: 15_000 })
  await expect(b.getByText(title)).toBeVisible({ timeout: 15_000 })

  await laptop.close()
  await phone.close()
})
