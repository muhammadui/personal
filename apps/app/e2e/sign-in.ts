import { expect, type Page } from "@playwright/test"

/** The e2e account. Needs e2e@example.com in ALLOWED_EMAILS (apps/api/.dev.vars). */
export const EMAIL = "e2e@example.com"
export const PASSWORD = "correct horse battery staple"

/** Sign in, or create the account on a fresh database. Ends on Today. */
export async function signIn(page: Page) {
  // A returning browser: onboarding already seen.
  await page.addInitScript(() => localStorage.setItem("personal.onboarded", "2026-11-03"))
  await page.goto("/")
  await page.getByLabel("Email").first().fill(EMAIL)
  await page.getByLabel("Password").first().fill(PASSWORD)
  await page.getByRole("button", { name: "Sign in" }).click()
  const today = page.getByRole("heading", { name: "Today" }).first()
  const signedIn = await today
    .waitFor({ state: "visible", timeout: 8000 })
    .then(() => true)
    .catch(() => false)
  if (signedIn) return
  // First run on a fresh database: create the account instead.
  await page.getByText(/create an account/i).first().click()
  await page.getByLabel("Your name").fill("E2E")
  await page.getByLabel("Email").first().fill(EMAIL)
  await page.getByLabel("Password").first().fill(PASSWORD)
  await page.getByRole("button", { name: "Create account" }).click()
  await expect(today).toBeVisible({ timeout: 15_000 })
  // Close the "Check your email" sheet that follows sign-up.
  const verify = page.getByRole("dialog", { name: "Check your email" })
  if (await verify.waitFor({ state: "visible", timeout: 3000 }).then(() => true, () => false)) {
    await page.keyboard.press("Escape")
    await expect(verify).toBeHidden()
  }
}
