import type { PmNode } from "./note-markdown"

/**
 * Pure helpers that cut a note's ProseMirror JSON into parts for the PDF export (title + body)
 * and presentation mode (slides split at headings).
 */

/** Plain text of a node and everything inside it. */
export function blockText(node: PmNode): string {
  if (node.type === "text") return node.text ?? ""
  if (node.type === "hardBreak") return "\n"
  return (node.content ?? []).map(blockText).join("")
}

function isTitleBlock(node: PmNode | undefined): node is PmNode {
  return !!node && (node.type === "paragraph" || node.type === "heading") && blockText(node).trim() !== ""
}

/** True when a block shows nothing: an empty paragraph, or a list whose items are all empty. A table always shows its grid. */
export function isEmptyBlock(node: PmNode): boolean {
  if (node.type === "horizontalRule" || node.type === "table") return false
  return blockText(node).trim() === ""
}

/**
 * A note's first line is its title (the editor styles it that way). For the PDF, the title is
 * printed as the document heading, so it is taken out of the body. When the note does not start
 * with a line of text, the stored title (or "Untitled") heads the page and the body is kept whole.
 */
export function splitTitle(doc: PmNode, fallback: string): { title: string; body: PmNode[] } {
  const blocks = doc.content ?? []
  const first = blocks[0]
  if (isTitleBlock(first)) return { title: blockText(first).replace(/\s+/g, " ").trim(), body: blocks.slice(1) }
  return { title: fallback.trim() || "Untitled", body: blocks }
}

/** One slide: a heading (null for an untitled opening slide) and the blocks under it. */
export type Slide = { heading: PmNode | null; blocks: PmNode[] }

/**
 * Presentation mode: the note's first line opens the first slide, and every heading starts a new
 * one. Slides with nothing to show are left out; an empty note gives one empty slide.
 */
export function splitSlides(doc: PmNode): Slide[] {
  const blocks = doc.content ?? []
  const slides: Slide[] = []
  let current: Slide = { heading: null, blocks: [] }
  blocks.forEach((block, i) => {
    if (i === 0 && isTitleBlock(block)) {
      current.heading = block
      return
    }
    if (block.type === "heading") {
      slides.push(current)
      current = { heading: block, blocks: [] }
      return
    }
    current.blocks.push(block)
  })
  slides.push(current)
  const shown = slides
    .map((s) => ({ heading: s.heading && blockText(s.heading).trim() ? s.heading : null, blocks: trimEmpty(s.blocks) }))
    .filter((s) => s.heading || s.blocks.length > 0)
  return shown.length > 0 ? shown : [{ heading: null, blocks: [] }]
}

/** Drop empty paragraphs at the start and end of a slide (keeps the ones between blocks). */
function trimEmpty(blocks: PmNode[]): PmNode[] {
  let start = 0
  let end = blocks.length
  while (start < end && isEmptyBlock(blocks[start]!)) start++
  while (end > start && isEmptyBlock(blocks[end - 1]!)) end--
  return blocks.slice(start, end)
}
