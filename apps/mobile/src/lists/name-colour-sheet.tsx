import { LIST_COLOURS } from "@personal/client"
import { useEffect, useState } from "react"
import { Pressable, Text, View } from "react-native"
import { tokenColour } from "../theme/token-colour"
import { useTheme } from "../theme/use-theme"
import { Button } from "../ui/button"
import { Field } from "../ui/field"
import { Sheet } from "../ui/sheet"
import { TextField } from "../ui/text-field"

type Props = {
  open: boolean
  onClose: () => void
  title: string
  submitLabel: string
  initialName?: string
  initialColour?: string | null
  /** Hide the colour row (renaming a list keeps its colour). */
  withColour?: boolean
  onSubmit: (name: string, colour: string) => void | Promise<void>
}

/** "New list" in PhoneLists (and New folder / Rename): a name field, colour swatches, Cancel and the primary action. */
export function NameColourSheet({ open, onClose, title, submitLabel, initialName = "", initialColour, withColour = true, onSubmit }: Props) {
  const t = useTheme()
  const [name, setName] = useState(initialName)
  const [colour, setColour] = useState(initialColour ?? LIST_COLOURS[0]!.value)
  useEffect(() => {
    if (open) {
      setName(initialName)
      setColour(initialColour ?? LIST_COLOURS[0]!.value)
    }
  }, [open, initialName, initialColour])

  const submit = async () => {
    if (!name.trim()) return
    await onSubmit(name.trim(), colour)
    onClose()
  }

  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <Text accessibilityRole="header" style={[t.type.title3, { color: t.color.ink }]}>
        {title}
      </Text>
      <Field label="Name">
        <TextField testID="name-input" accessibilityLabel="Name" autoFocus value={name} maxLength={200} onChangeText={setName} returnKeyType="done" onSubmitEditing={() => void submit()} />
      </Field>
      {withColour ? (
        <View style={{ gap: 6 }}>
          <Text style={[t.type.meta, { fontFamily: t.type.bodyStrong.fontFamily, color: t.color.inkSecondary }]}>Colour</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Colour" style={{ flexDirection: "row", gap: 10 }}>
            {LIST_COLOURS.map((c) => {
              const on = colour === c.value
              return (
                <Pressable
                  key={c.value}
                  accessibilityRole="radio"
                  accessibilityLabel={c.label}
                  accessibilityState={{ checked: on }}
                  onPress={() => setColour(c.value)}
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: t.radius.md,
                    borderWidth: 2,
                    borderColor: on ? t.color.ink : t.color.surface,
                    backgroundColor: tokenColour(t.color, c.value),
                    transform: [{ scale: on ? 1.06 : 1 }],
                  }}
                />
              )
            })}
          </View>
        </View>
      ) : null}
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Button label="Cancel" variant="secondary" size="xl" style={{ flex: 1 }} onPress={onClose} />
        <Button label={submitLabel} testID="name-submit" size="xl" style={{ flex: 2 }} disabled={!name.trim()} onPress={() => void submit()} />
      </View>
    </Sheet>
  )
}
