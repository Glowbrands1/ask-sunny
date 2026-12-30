// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { AssignmentTracker } from "@/lib/ai-training/assignments";

/*
 * Pau, 28 Dec 2026: "its not syncing i think" / "should be done (late)". AI Training reviewer, 29 Dec 2026: "clearly flagged, with the
 * date submitted", "Show the current month first", "Add Late and Extended totals", "a weekly tracker". Invented people.
 */

const { AssignmentTrackerPanel } = await import("./assignment-tracker");

const tracker: AssignmentTracker = {
  people: [
    { id: "p1", name: "Wren", group: null, startDate: null, sortOrder: null },
    { id: "p2", name: "Oskar Penhallow", group: null, startDate: "2026-12-16", sortOrder: null },
    { id: "p3", name: "Tilda Marsh", group: null, startDate: "2026-12-07", sortOrder: null, cadence: "week" },
  ],
  marks: [{ personId: "p3", period: { week: "2026-12-14" }, state: "extended", extension: { requestedOn: "2026-12-18", dueOn: "2026-12-30", approvedBy: "Pat Lee" } }],
  submissions: [
    { name: "Wren", day: "2026-12-16", status: "approved", app: "Leadership Hub", period: { month: "2026-12", half: 0 } },
    { name: "Oskar Penhallow", day: "2026-12-19", status: "approved", app: "Leadership Hub" },
    { name: "Oskar Penhallow", day: "2026-12-27", status: "pending", app: "Leadership Hub" },
    { name: "Tilda Marsh", day: "2026-12-13", status: "approved", app: "Leadership Hub" },
  ],
};

describe("the Leadership Hub's list, shown here", () => {
  it("late work with its day, counts, totals, more time and weekly people, newest month first, and nothing to change", () => {
    render(<AssignmentTrackerPanel tracker={{ ...tracker, managedIn: "Leadership Hub" }} today="2026-12-28" />);
    const month = within(screen.getByRole("table", { name: "Monthly grid" }));
    expect(month.getAllByRole("columnheader").map((h) => h.textContent).slice(0, 8)).toEqual(["Name", "Done", "Missing", "Late", "Extended", "Dec 2026", "Nov 2026", "Oct 2026"]);
    expect(month.getByRole("img", { name: "Wren, Dec 1–15, 2026: Done, late; sent Dec 16; 1 submission" })).toBeTruthy();
    expect(month.getByRole("img", { name: "Wren, Dec 16–31, 2026: Due" })).toBeTruthy();
    expect(month.getByRole("img", { name: "Oskar Penhallow, Dec 16–31, 2026: Done; sent Dec 19, Dec 27; 2 submissions; 1 to review" })).toBeTruthy();
    const weekly = within(screen.getByRole("table", { name: "Weekly grid" }));
    expect(weekly.getByRole("img", { name: "Tilda Marsh, Week of Dec 7–13, 2026: Done; sent Dec 13; 1 submission" })).toBeTruthy();
    expect(weekly.getByRole("img", { name: "Tilda Marsh, Week of Dec 14–20, 2026: More time; new due date Dec 30" }).getAttribute("title")).toBe(
      "More time: requested Dec 18, 2026, new due date Dec 30, 2026, approved by Pat Lee",
    );
    // Only the paging between months is a button; no box, name or roster control is.
    expect(screen.queryAllByRole("button", { name: /Wren|Oskar|Tilda|roster|Mark|Remove|Edit/ })).toEqual([]);
  });
});
