import { describe, expect, it } from "vitest"
import { reminderIdFromLink, reminderRoute } from "./open-reminder"

describe("opening a tapped reminder", () => {
  it("reads the reminder id from the notification link", () => {
    expect(reminderIdFromLink("/reminders/occ-1?reminder=rem-9&at=2026-11-29T09%3A00%3A00.000Z")).toBe("rem-9")
    expect(reminderIdFromLink("/reminders/occ-1")).toBeNull()
  })

  it("opens the task, the note, or the reminder's own edit sheet", () => {
    expect(reminderRoute({ id: "r", target_type: "task", target_id: "t1" })).toBe("/task/t1")
    expect(reminderRoute({ id: "r", target_type: "note", target_id: "n1" })).toBe("/note/n1")
    expect(reminderRoute({ id: "r2", target_type: "standalone", target_id: "r1" })).toBe("/reminders?edit=r2")
    expect(reminderRoute(undefined)).toBe("/reminders")
  })
})
