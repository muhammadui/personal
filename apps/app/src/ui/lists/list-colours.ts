import { listColourToken } from "@personal/client"

export { LIST_COLOURS } from "@personal/client"

/** The CSS variable for a list or folder colour (token names are stored in `lists.colour`). */
export function listColourVar(colour: string | null | undefined, isInbox = false): string {
  return `var(--${listColourToken(colour, isInbox)})`
}
