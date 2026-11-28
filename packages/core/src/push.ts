import { z } from "zod"

/**
 * Native push (phone apps): what a device sends to register its push token, and what a reminder
 * push carries (docs/reminders.md "Native push"). Shared by the API and the phone app.
 */

/** Notification category the phone app registers with the Done and Snooze buttons. */
export const NATIVE_NOTIFICATION_CATEGORY = "reminder"
/** Android notification channel for reminders (high importance, reminder vibration). */
export const NATIVE_NOTIFICATION_CHANNEL = "reminders"

const deviceId = z.string().regex(/^[A-Za-z0-9_]{1,64}$/)

export const nativePushTokenSchema = z.discriminatedUnion("platform", [
  z.strictObject({
    deviceId,
    platform: z.literal("ios"),
    // APNs device token as hex (32 bytes today; Apple says not to rely on the length).
    token: z
      .string()
      .regex(/^[0-9a-fA-F]{64,200}$/, "Invalid APNs device token")
      .transform((t) => t.toLowerCase()),
  }),
  z.strictObject({
    deviceId,
    platform: z.literal("android"),
    // FCM registration token.
    token: z.string().regex(/^[A-Za-z0-9_:.-]{32,4096}$/, "Invalid FCM registration token"),
  }),
])
export type NativePushTokenInput = z.infer<typeof nativePushTokenSchema>

export const nativePushUnregisterSchema = z.strictObject({
  token: z
    .string()
    .min(1)
    .max(4096)
    .transform((t) => (/^[0-9a-fA-F]+$/.test(t) ? t.toLowerCase() : t)),
})

/**
 * The reminder fields every native push carries (APNs custom keys beside `aps`; FCM `data`).
 * `alertKey` is also the notification identifier, so the same alert never shows twice.
 */
export type NativeReminderPush = {
  type: "reminder"
  reminderId: string
  occurrenceId: string
  alertKey: string
  title: string
  body: string
  /** In-app path to open, the same as the Web Push `url`. */
  url: string
}
