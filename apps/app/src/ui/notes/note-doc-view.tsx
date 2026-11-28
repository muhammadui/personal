import { createElement, type ReactNode } from "react"
import type { PmNode } from "./note-markdown"

/**
 * Read-only rendering of a note's ProseMirror JSON (Tiptap `editor.getJSON()`) as plain React
 * elements, for the PDF export and presentation mode. Styled by `.note-doc` in components.css.
 * Covers what the editor can make, like note-markdown.ts.
 */

const SAFE_LINK = /^(https?:|mailto:)/i

function Text({ node }: { node: PmNode }) {
  let out: ReactNode = node.text ?? ""
  const marks = node.marks ?? []
  const has = (type: string) => marks.some((m) => m.type === type)
  if (has("code")) out = <code>{out}</code>
  if (has("bold")) out = <strong>{out}</strong>
  if (has("italic")) out = <em>{out}</em>
  if (has("strike")) out = <s>{out}</s>
  const href = marks.find((m) => m.type === "link")?.attrs?.href
  if (typeof href === "string" && SAFE_LINK.test(href)) {
    out = (
      <a href={href} target="_blank" rel="noreferrer">
        {out}
      </a>
    )
  }
  return <>{out}</>
}

/** Inline content: text with marks and line breaks. */
export function NoteInline({ nodes }: { nodes: PmNode[] | undefined }) {
  return (
    <>
      {(nodes ?? []).map((n, i) => {
        if (n.type === "hardBreak") return <br key={i} />
        if (n.type === "text") return <Text key={i} node={n} />
        return <NoteInline key={i} nodes={n.content} />
      })}
    </>
  )
}

function Block({ node }: { node: PmNode }): ReactNode {
  switch (node.type) {
    case "paragraph":
      return <p>{node.content?.length ? <NoteInline nodes={node.content} /> : <br />}</p>
    case "heading": {
      const level = Math.min(Math.max(Number(node.attrs?.level ?? 1), 1), 6)
      return createElement(`h${level}`, null, <NoteInline nodes={node.content} />)
    }
    case "bulletList":
      return (
        <ul>
          <NoteBlocks nodes={node.content} />
        </ul>
      )
    case "orderedList": {
      const start = Number(node.attrs?.start ?? 1) || 1
      return (
        <ol start={start}>
          <NoteBlocks nodes={node.content} />
        </ol>
      )
    }
    case "listItem":
      return (
        <li>
          <NoteBlocks nodes={node.content} />
        </li>
      )
    case "taskList":
      return (
        <ul data-type="taskList">
          <NoteBlocks nodes={node.content} />
        </ul>
      )
    case "taskItem": {
      const checked = node.attrs?.checked === true
      return (
        <li data-type="taskItem" data-checked={checked ? "true" : "false"}>
          <span className="note-doc-check" role="img" aria-label={checked ? "Done" : "Not done"} />
          <div>
            <NoteBlocks nodes={node.content} />
          </div>
        </li>
      )
    }
    case "codeBlock":
      return (
        <pre>
          <code>{(node.content ?? []).map((t) => t.text ?? "").join("")}</code>
        </pre>
      )
    case "blockquote":
      return (
        <blockquote>
          <NoteBlocks nodes={node.content} />
        </blockquote>
      )
    case "horizontalRule":
      return <hr />
    case "table":
      return (
        <div className="note-table">
          <table>
            <tbody>
              {(node.content ?? []).map((row, r) => (
                <tr key={r}>
                  {(row.content ?? []).map((cell, c) => {
                    const span = { colSpan: Number(cell.attrs?.colspan ?? 1) || 1, rowSpan: Number(cell.attrs?.rowspan ?? 1) || 1 }
                    const inner = <NoteBlocks nodes={cell.content} />
                    return cell.type === "tableHeader" ? (
                      <th key={c} scope="col" {...span}>
                        {inner}
                      </th>
                    ) : (
                      <td key={c} {...span}>
                        {inner}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    default:
      return node.content ? <NoteBlocks nodes={node.content} /> : null
  }
}

/** A run of blocks. */
export function NoteBlocks({ nodes }: { nodes: PmNode[] | undefined }) {
  return (
    <>
      {(nodes ?? []).map((n, i) => (
        <Block key={i} node={n} />
      ))}
    </>
  )
}
