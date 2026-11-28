import { formatClock24, type ClockTime } from "@personal/client"
import { useEffect, useState } from "react"
import { TextField } from "../ui/text-field"

type Props = { value: ClockTime | null; onChange: (t: ClockTime) => void; label: string; testID?: string }

/** "16:30" from what was typed: "1630", "16:30" or "9:05". Null until it is a real time. */
function parseTyped(text: string): ClockTime | null {
  const m = /^(\d{1,2}):?(\d{2})$/.exec(text.trim())
  if (!m) return null
  const hour = Number(m[1])
  const minute = Number(m[2])
  return hour < 24 && minute < 60 ? { hour, minute } : null
}

/** A 24-hour time typed as HH:MM (the phone has no time input like the browser's). Saves once it is valid. */
export function TimeField({ value, onChange, label, testID }: Props) {
  const [text, setText] = useState(value ? formatClock24(value) : "")
  const shown = value ? formatClock24(value) : ""
  useEffect(() => {
    if (parseTyped(text) === null || formatClock24(parseTyped(text)!) !== shown) setText(shown)
    // Only follow outside changes to the value, not every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown])
  const invalid = text.length > 0 && parseTyped(text) === null
  return (
    <TextField
      testID={testID}
      accessibilityLabel={label}
      accessibilityHint="Type a 24-hour time, for example 16:30"
      value={text}
      invalid={invalid}
      placeholder="16:30"
      keyboardType="numbers-and-punctuation"
      maxLength={5}
      onChangeText={(next) => {
        setText(next)
        const parsed = parseTyped(next)
        if (parsed) onChange(parsed)
      }}
    />
  )
}
