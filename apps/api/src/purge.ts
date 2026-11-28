import type { Sql } from "postgres"
import { withUser } from "./db/client"

export const PURGE_AFTER_DAYS = 30

const list = (ids: string[]) => ids.join(",")

/**
 * Daily job: hard-delete tombstones older than 30 days (the only hard delete, CLAUDE.md rule 5).
 * Runs per user so row-level security still applies. Devices purge their own copies the same way
 * (`purgeLocalTombstones` in packages/client).
 *
 * Cascades (docs/plans/notebooks-data-model.md 7.2):
 * - a purged note takes its notebook pages (`note_pages` with that `note_id`) with it;
 * - the doc_updates of every purged note and page (a page id is its doc id);
 * - note_versions of a purged note or page (they would be orphans).
 * Pages are never cascaded on trash: trashing a notebook sets only the note's deleted_at.
 */
export async function purgeTombstones(sql: Sql, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - PURGE_AFTER_DAYS * 86_400_000).toISOString()
  const users = await sql<{ id: string }[]>`SELECT id FROM "user"`
  let purged = 0
  for (const { id } of users) {
    purged += await withUser(sql, id, async (tx) => {
      const gone = await tx<{ id: string; tbl: string }[]>`
        DELETE FROM records
        WHERE user_id = ${id} AND data->>'deleted_at' IS NOT NULL AND data->>'deleted_at' < ${cutoff}
        RETURNING id::text, tbl`
      const noteIds = gone.filter((r) => r.tbl === "notes").map((r) => r.id)
      let pages = gone.filter((r) => r.tbl === "note_pages").map((r) => r.id)
      let cascaded = 0
      if (noteIds.length > 0) {
        const childPages = await tx<{ id: string }[]>`
          DELETE FROM records
          WHERE user_id = ${id} AND tbl = 'note_pages' AND data->>'note_id' = ANY(string_to_array(${list(noteIds)}, ','))
          RETURNING id::text`
        pages = [...pages, ...childPages.map((p) => p.id)]
        cascaded += childPages.length
      }
      if (noteIds.length > 0 || pages.length > 0) {
        const versions = await tx`
          DELETE FROM records
          WHERE user_id = ${id} AND tbl = 'note_versions'
            AND (data->>'note_id' = ANY(string_to_array(${list(noteIds)}, ',')) OR data->>'page_id' = ANY(string_to_array(${list(pages)}, ',')))`
        cascaded += versions.count
      }
      const docIds = [...gone.map((r) => r.id), ...pages]
      if (docIds.length > 0) {
        await tx`DELETE FROM doc_updates WHERE user_id = ${id} AND note_id = ANY(string_to_array(${list(docIds)}, ',')::uuid[])`
      }
      return gone.length + cascaded
    })
  }
  return purged
}
