import {
  DEFAULT_PULL_LIMIT,
  MAX_PULL_DOC_BYTES,
  MAX_PULL_LIMIT,
  type PulledDoc,
  type PulledRecord,
  type PullResponse,
  type SyncedTable,
} from "@personal/core"
import type { Sql } from "postgres"
import { withUser } from "../db/client"

export function parsePullQuery(since: string | undefined, limit: string | undefined): { since: number; limit: number } | null {
  const s = since === undefined || since === "" ? 0 : Number(since)
  const l = limit === undefined || limit === "" ? DEFAULT_PULL_LIMIT : Number(limit)
  if (!Number.isSafeInteger(s) || s < 0 || !Number.isSafeInteger(l) || l < 1) return null
  return { since: s, limit: Math.min(l, MAX_PULL_LIMIT) }
}

/**
 * Rows and doc updates with server_version > since, in version order, one page at a time.
 * A page holds at most `limit` items and stops adding doc rows once their base64 payload passes
 * `docBytes` (docs/sync.md "Pull"). Postgres does the base64 encoding, so the Worker never
 * converts bytea in JavaScript; rows past the byte budget come back without their payload.
 * Records are never cut by bytes.
 */
export async function pull(sql: Sql, userId: string, since: number, limit: number, docBytes = MAX_PULL_DOC_BYTES): Promise<PullResponse> {
  return withUser(sql, userId, async (tx) => {
    const records = await tx<
      { tbl: SyncedTable; id: string; data: Record<string, unknown>; field_hlc: Record<string, string>; server_version: string }[]
    >`
      SELECT tbl, id::text, data, field_hlc, server_version FROM records
      WHERE user_id = ${userId} AND server_version > ${since}
      ORDER BY server_version LIMIT ${limit + 1}`
    // `size` is the base64 length of each payload; `before` is the total of the rows ahead of it.
    // A row is sent only while `before` is under the budget, so the first row always goes.
    // encode(…, 'base64') wraps lines every 76 characters; translate() removes them (chr(10) is a newline).
    const docRows = await tx<{ id: string; note_id: string; update: string | null; server_version: string }[]>`
      SELECT id::text, note_id::text, server_version,
        CASE WHEN before < ${docBytes} THEN translate(encode(data, 'base64'), chr(10), '') END AS update
      FROM (
        SELECT id, note_id, data, server_version,
          coalesce(sum(size) OVER (ORDER BY server_version ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before
        FROM (
          SELECT id, note_id, data, server_version, 4 * ((octet_length(data) + 2) / 3) AS size
          FROM doc_updates
          WHERE user_id = ${userId} AND server_version > ${since}
          ORDER BY server_version LIMIT ${limit + 1}
        ) AS first_rows
      ) AS sized
      ORDER BY server_version`

    // The first doc row left out for bytes ends the page: nothing at or after its version is sent.
    const cut = docRows.find((d) => d.update === null)
    const end = cut ? Number(cut.server_version) : Infinity

    type Item = { v: number; rec?: PulledRecord; doc?: PulledDoc }
    const items: Item[] = [
      ...records.map((r) => ({
        v: Number(r.server_version),
        rec: { table: r.tbl, id: r.id, data: r.data, fieldHlc: r.field_hlc, serverVersion: Number(r.server_version) },
      })),
      ...docRows.flatMap((d) =>
        d.update === null ? [] : [{ v: Number(d.server_version), doc: { id: d.id, noteId: d.note_id, update: d.update, serverVersion: Number(d.server_version) } }],
      ),
    ]
      .filter((i) => i.v < end)
      .sort((a, b) => a.v - b.v)

    const page = items.slice(0, limit)
    const hasMore = items.length > limit || cut !== undefined
    const last = page[page.length - 1]
    return {
      changes: page.flatMap((i) => (i.rec ? [i.rec] : [])),
      docs: page.flatMap((i) => (i.doc ? [i.doc] : [])),
      cursor: last ? last.v : since,
      hasMore,
    }
  })
}
