export type AuthError = { message?: string; status?: number } | null | undefined

/** The same wording as the web app (apps/app/src/lib/auth-client.ts). */
export function authMessage(error: AuthError, fallback: string): string {
  if (!error) return fallback
  if (error.status === 429) return "Too many attempts. Wait a few minutes and try again."
  return error.message || fallback
}
