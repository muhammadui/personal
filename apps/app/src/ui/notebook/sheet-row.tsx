import type { ReactNode } from "react"

/** A row in a notebook menu sheet: icon, label and one line of detail (the note actions style). */
export function SheetRow({ icon, label, detail, danger = false, disabled = false, onClick }: { icon: ReactNode; label: string; detail?: string; danger?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="task row-btn" disabled={disabled} style={{ minHeight: 56, color: danger ? "var(--danger)" : "var(--ink)", opacity: disabled ? 0.4 : 1 }} onClick={onClick}>
      <span className="flex" style={{ color: danger ? undefined : "var(--ink-muted)" }}>
        {icon}
      </span>
      <span className="task-body">
        <span className="t-body-strong" style={{ fontWeight: 600, color: "inherit" }}>
          {label}
        </span>
        {detail ? (
          <span className="t-meta" style={{ fontSize: 12 }}>
            {detail}
          </span>
        ) : null}
      </span>
    </button>
  )
}
