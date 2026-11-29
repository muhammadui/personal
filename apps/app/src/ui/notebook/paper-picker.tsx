import { COVERS, PAPERS, paperGeometry, type Paper } from "@personal/client"

const W = 42
const H = 56

/** A small vector preview of a paper style, from the same geometry the page draws. */
export function PaperPreview({ paper }: { paper: Paper }) {
  // Preview an A4 page, scaled down; spacing is doubled so the lines stay visible at this size.
  const pw = 595.28
  const ph = 841.89
  const geo = paperGeometry(paper, pw, ph, paper === "blank" ? null : (paper === "grid" || paper === "dotted" ? 17 : 22) * 2.4)
  const k = W / pw
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden style={{ display: "block", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: "var(--radius-sm)" }}>
      {geo.lines.map((l, i) => (
        <line key={i} x1={l.x1 * k} y1={l.y1 * k} x2={l.x2 * k} y2={l.y2 * k} stroke={l.strong ? "var(--line-control)" : "var(--line-control)"} strokeOpacity={l.strong ? 0.9 : 0.45} strokeWidth={l.strong ? 1 : 0.75} />
      ))}
      {geo.dots.map((d, i) => (
        <circle key={i} cx={d.x * k} cy={d.y * k} r={0.8} fill="var(--line-control)" />
      ))}
    </svg>
  )
}

export function PaperPicker({ value, onChange, label = "Paper" }: { value: Paper; onChange: (p: Paper) => void; label?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-5 gap-2">
      {PAPERS.map((p) => (
        <button key={p.value} type="button" role="radio" aria-checked={value === p.value} className="nb-paper-opt" onClick={() => onChange(p.value)}>
          <PaperPreview paper={p.value} />
          {p.label}
        </button>
      ))}
    </div>
  )
}

export function CoverPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Cover" className="flex flex-wrap gap-2.5">
      {COVERS.map((c) => (
        <button key={c.id} type="button" role="radio" aria-checked={value === c.id} aria-label={c.label} title={c.label} className="nb-cover-opt" style={{ background: `var(--${c.token})` }} onClick={() => onChange(c.id)} />
      ))}
    </div>
  )
}
