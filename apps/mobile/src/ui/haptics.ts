import * as Haptics from "expo-haptics"

/**
 * The same feedback moments as the web app (apps/app/src/ui/haptics.ts): `success` when a task is
 * ticked or something is saved, `warning` before something is removed, `tap` for small choices.
 */
export type HapticKind = "tap" | "success" | "warning" | "error"

export function haptic(kind: HapticKind = "tap"): void {
  const run =
    kind === "tap"
      ? Haptics.selectionAsync()
      : Haptics.notificationAsync(
          kind === "success" ? Haptics.NotificationFeedbackType.Success : kind === "warning" ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Error,
        )
  // A phone without a vibration motor simply stays silent.
  run.catch(() => undefined)
}
