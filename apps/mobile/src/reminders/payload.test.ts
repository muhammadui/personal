import { describe, expect, it } from "vitest"
import { pushData, responseData } from "./payload"

const local = { type: "reminder", reminderId: "r", occurrenceId: "o", alertKey: "o@1", fireAt: "2026-11-28T21:42:00.000Z" }

describe("notification payloads", () => {
  it("reads a local notification's data from the raw JSON string the Android background task gets", () => {
    // Seen on the emulator: a Done press with the app closed arrives with content.dataString only.
    expect(responseData({ title: "Call the bank", dataString: JSON.stringify(local) })).toMatchObject(local)
  })

  it("reads parsed data as the listener gets it, and a push's flat data map", () => {
    expect(responseData({ data: local })).toEqual(local)
    const push = { type: "reminder", reminderId: "r", occurrenceId: "o", alertKey: "o", tag: "o", categoryId: "reminder" }
    expect(responseData({ data: push, dataString: null })).toEqual(push)
  })

  it("gives an empty object for anything else", () => {
    expect(responseData(undefined)).toEqual({})
    expect(responseData({ data: {}, dataString: "not json" })).toEqual({ dataString: "not json" })
    expect(pushData(null)).toEqual({})
  })
})
