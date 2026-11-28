import { bytesToBase64 } from "@personal/core"
import type { Sql } from "postgres"
import { withUser } from "../db/client"
import type { FeedRow } from "./feed"

/**
 * Calendar link tokens (docs/security.md "Calendar link"). The token is the only credential of
 * the feed URL. Only its SHA-256 is stored, one per user; creating a new one replaces the old.
 */

/** 32 random bytes as base64url without padding: always 43 characters. */
export const CALENDAR_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/

export function newCalendarToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export async function hashCalendarToken(token: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))
  let hex = ""
  for (const b of digest) hex += b.toString(16).padStart(2, "0")
  return hex
}

/** New token for the user, replacing any old one. The plain token is returned once, never stored. */
export async function createCalendarLink(sql: Sql, userId: string): Promise<{ token: string; createdAt: string }> {
  const token = newCalendarToken()
  const hash = await hashCalendarToken(token)
  const [row] = await withUser(sql, userId, (tx) => tx<{ created_at: Date }[]>`
    INSERT INTO calendar_feeds (user_id, token_hash) VALUES (${userId}, ${hash})
    ON CONFLICT (user_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, created_at = now()
    RETURNING created_at`)
  return { token, createdAt: new Date(row!.created_at).toISOString() }
}

export async function revokeCalendarLink(sql: Sql, userId: string): Promise<void> {
  await withUser(sql, userId, (tx) => tx`DELETE FROM calendar_feeds WHERE user_id = ${userId}`)
}

export async function calendarLinkStatus(sql: Sql, userId: string): Promise<{ exists: boolean; createdAt: string | null }> {
  const [row] = await withUser(sql, userId, (tx) => tx<{ created_at: Date }[]>`SELECT created_at FROM calendar_feeds WHERE user_id = ${userId}`)
  return row ? { exists: true, createdAt: new Date(row.created_at).toISOString() } : { exists: false, createdAt: null }
}

/**
 * The feed request has no session. In one transaction: find the owner by token hash (a row-level
 * security policy lets a transaction read only the row whose hash it set in
 * `app.calendar_token_hash`), then scope to that user exactly as `withUser` does and read the
 * rows the feed needs in one query. Returns null for an unknown or revoked token.
 *
 * Notes are read for their id only (locked ones), so no note title ever reaches the feed code.
 */
export async function loadCalendarRows(sql: Sql, tokenHash: string): Promise<FeedRow[] | null> {
  const result = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.calendar_token_hash', ${tokenHash}, true)`
    const [feed] = await tx<{ user_id: string }[]>`SELECT user_id FROM calendar_feeds WHERE token_hash = ${tokenHash}`
    if (!feed) return null
    const userId = feed.user_id
    await tx`SELECT set_config('app.user_id', ${userId}, true), set_config('app.calendar_token_hash', '', true)`
    return tx<FeedRow[]>`
      SELECT tbl, id::text, CASE WHEN tbl = 'notes' THEN '{"locked": true}'::jsonb ELSE data END AS data FROM records
      WHERE user_id = ${userId} AND (
        (tbl = 'reminders' AND data->>'status' = 'scheduled' AND data->>'deleted_at' IS NULL)
        OR (tbl = 'tasks' AND data->>'deleted_at' IS NULL
            AND ((data->>'status' = 'open' AND data->>'due_at' IS NOT NULL) OR data->>'note_id' IS NOT NULL))
        OR (tbl = 'notes' AND data->>'locked' = 'true')
        OR tbl = 'settings')`
  })
  return result as FeedRow[] | null
}
