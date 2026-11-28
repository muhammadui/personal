/**
 * A small strict iCalendar reader for tests (no parser library is installed). It checks the
 * RFC 5545 rules the feed must follow: CRLF line endings, 75-octet folding, balanced BEGIN/END,
 * and the properties every VEVENT needs. Throws on anything malformed.
 */
export type IcsProp = { name: string; params: Record<string, string>; value: string }
export type IcsComponent = { name: string; props: IcsProp[]; children: IcsComponent[] }

export function parseIcs(text: string): IcsComponent {
  if (!text.endsWith("\r\n")) throw new Error("must end with CRLF")
  if (/[^\r]\n/.test(text) || /\r[^\n]/.test(text)) throw new Error("bare LF or CR")
  const physical = text.slice(0, -2).split("\r\n")
  for (const l of physical) {
    if (new TextEncoder().encode(l).length > 75) throw new Error(`line longer than 75 octets: ${l}`)
  }
  const lines: string[] = []
  for (const l of physical) {
    if (l.startsWith(" ") || l.startsWith("\t")) {
      if (lines.length === 0) throw new Error("continuation without a line")
      lines[lines.length - 1] += l.slice(1)
    } else lines.push(l)
  }
  const stack: IcsComponent[] = []
  let root: IcsComponent | null = null
  for (const line of lines) {
    const prop = parseProp(line)
    if (prop.name === "BEGIN") {
      const c: IcsComponent = { name: prop.value, props: [], children: [] }
      if (stack.length > 0) stack[stack.length - 1]!.children.push(c)
      else if (root) throw new Error("two root components")
      else root = c
      stack.push(c)
    } else if (prop.name === "END") {
      const c = stack.pop()
      if (!c || c.name !== prop.value) throw new Error(`END:${prop.value} does not match`)
    } else {
      const top = stack[stack.length - 1]
      if (!top) throw new Error(`property outside a component: ${line}`)
      top.props.push(prop)
    }
  }
  if (stack.length > 0 || !root) throw new Error("unbalanced BEGIN/END")
  if (root.name !== "VCALENDAR") throw new Error("root must be VCALENDAR")
  for (const req of ["VERSION", "PRODID"]) if (!root.props.some((p) => p.name === req)) throw new Error(`VCALENDAR needs ${req}`)
  for (const e of root.children.filter((c) => c.name === "VEVENT")) {
    for (const req of ["UID", "DTSTAMP", "DTSTART", "SUMMARY"]) if (!e.props.some((p) => p.name === req)) throw new Error(`VEVENT needs ${req}`)
    for (const a of e.children.filter((c) => c.name === "VALARM")) {
      for (const req of ["ACTION", "TRIGGER", "DESCRIPTION"]) if (!a.props.some((p) => p.name === req)) throw new Error(`VALARM needs ${req}`)
    }
  }
  return root
}

function parseProp(line: string): IcsProp {
  let i = 0
  let inQuote = false
  for (; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') inQuote = !inQuote
    else if (ch === ":" && !inQuote) break
  }
  if (i === line.length) throw new Error(`no colon in line: ${line}`)
  const [name, ...params] = line.slice(0, i).split(";")
  if (!name || !/^[A-Z][A-Z0-9-]*$/.test(name)) throw new Error(`bad property name in: ${line}`)
  const p: Record<string, string> = {}
  for (const kv of params) {
    const [k, v] = kv.split("=")
    if (!k || v === undefined) throw new Error(`bad parameter in: ${line}`)
    p[k] = v
  }
  return { name, params: p, value: line.slice(i + 1) }
}

/** Reverse of TEXT escaping. */
export function unescapeText(v: string): string {
  return v.replace(/\\([\\;,nN])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c))
}

export const events = (cal: IcsComponent) => cal.children.filter((c) => c.name === "VEVENT")
export const prop = (c: IcsComponent, name: string) => c.props.find((p) => p.name === name)
