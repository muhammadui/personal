import { TAB_COLOURS } from "@personal/client"
import { Ban } from "lucide-react"

/** Coloured tab choice for a page (R1-7): none, or one of the tab colours. */
export function TabPicker({ value, onChange }: { value: string | null; onChange: (token: string | null) => void }) {
  return (
    <div role="radiogroup" aria-label="Tab colour" className="flex flex-wrap gap-2.5">
      <button type="button" role="radio" aria-checked={!value} aria-label="No tab" title="No tab" className="nb-tab-opt" onClick={() => onChange(null)}>
        <Ban size={16} strokeWidth={2} aria-hidden />
      </button>
      {TAB_COLOURS.map((t) => (
        <button key={t.token} type="button" role="radio" aria-checked={value === t.token} aria-label={`${t.label} tab`} title={t.label} className="nb-tab-opt" style={{ background: `var(--${t.token})` }} onClick={() => onChange(t.token)} />
      ))}
    </div>
  )
}
