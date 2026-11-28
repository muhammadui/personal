import { Platform } from "react-native"
import { resolveApiUrl } from "./api-url"

/** The API origin for this build, e.g. https://notes.muhammadbniu.com. */
export const API_URL = resolveApiUrl({ envUrl: process.env.EXPO_PUBLIC_API_URL, dev: __DEV__, os: Platform.OS })

/** The app's URL scheme (app.json `scheme`). Better Auth sends it as `expo-origin: personal://`. */
export const APP_SCHEME = "personal"
