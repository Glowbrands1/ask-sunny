import { describe, expect, it } from "vitest";

import { startMeeting } from "./timer";
import type { MeetingDoc } from "./types";

// The owner, 30 Nov 2026: "on the DM l10, currently overdue TO-DO's end up on IDS, can you turn that off?"
describe("starting a meeting", () => {
  it("keeps an overdue to-do on the To-Do list instead of adding an \"Overdue to-do\" issue to IDS", () => {
    const doc = {
      todos: [{ id: "t1", text: "Glow Audit", owner: "Pat", due: "Next wk", done: false, carryCount: 5 }],
      issues: [],
    } as unknown as MeetingDoc;
    const next = startMeeting(doc, Date.UTC(2026, 11, 1), { id: "u1", label: "Pat" }, []);
    expect(next.issues).toEqual([]);
    expect(next.todos).toHaveLength(1);
    expect(next.todos[0]).toMatchObject({ id: "t1", carryCount: 6 });
    expect(next.todos[0]).not.toHaveProperty("escalated");
  });
});
