export const PRODUCTION_API_URL = "https://notes.muhammadbniu.com"

/** Port of `wrangler dev` in apps/api (`pnpm dev`). */
const DEV_API_PORT = 8787

/**
 * Where the app finds the server.
 * - `EXPO_PUBLIC_API_URL`, when set at bundle time, wins (any build).
 * - Development builds otherwise use the local API: the Android emulator reaches the computer at
 *   10.0.2.2, the iOS simulator at localhost.
 * - Release builds use production.
 */
export function resolveApiUrl(input: { envUrl?: string | undefined; dev: boolean; os: string }): string {
  const fromEnv = input.envUrl?.trim()
  if (fromEnv) return fromEnv.replace(/\/+$/, "")
  if (!input.dev) return PRODUCTION_API_URL
  return input.os === "android" ? `http://10.0.2.2:${DEV_API_PORT}` : `http://localhost:${DEV_API_PORT}`
}
