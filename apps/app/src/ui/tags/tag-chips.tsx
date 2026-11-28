import { Tag } from "@personal/ui"
import type { Stored } from "@personal/client"

/** `.tag` chips ("#name") for a note or task. Renders nothing when there are none. */
export function TagChips({ tags, className }: { tags: Stored<"tags">[] | undefined; className?: string }) {
  if (!tags || tags.length === 0) return null
  return (
    <span className={`inline-flex flex-wrap gap-1.5 ${className ?? ""}`}>
      {tags.map((t) => (
        <Tag key={t.id}>#{t.name}</Tag>
      ))}
    </span>
  )
}

/** "#a #b" for meta lines. */
export function tagText(tags: Stored<"tags">[] | undefined): string {
  return (tags ?? []).map((t) => `#${t.name}`).join(" ")
}
