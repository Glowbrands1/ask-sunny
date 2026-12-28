// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { AssignmentTracker } from "@/lib/ai-training/assignments";

/* Pau, 28 Dec 2026: "its not syncing i think" / "should be done (late)". The people are invented. */
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./assignment-actions", () => ({ addAssignmentPeopleAction: vi.fn(), removeAssignmentPersonAction: vi.fn(), setAssignmentMarkAction: vi.fn() }));

const { AssignmentTrackerPanel } = await import("./assignment-tracker");

const tracker: AssignmentTracker = {
  people: [
    { id: "p1", name: "Wren", group: null, startDate: null, sortOrder: null },
    { id: "p2", name: "Oskar Penhallow", group: null, startDate: null, sortOrder: null },
  ],
  marks: [],
  submissions: [
    { name: "Wren", day: "2026-12-16", status: "approved", app: "Leadership Hub", period: { month: "2026-12", half: 0 } },
    { name: "Oskar Penhallow", day: "2026-12-19", status: "approved", app: "Leadership Hub" },
    { name: "Oskar Penhallow", day: "2026-12-27", status: "pending", app: "Leadership Hub" },
  ],
};

describe("the Assignments grid when the Leadership Hub keeps the list", () => {
  it("shows the Hub's boxes and nothing that would change them here", () => {
    render(<AssignmentTrackerPanel tracker={{ ...tracker, managedIn: "Leadership Hub" }} today="2026-12-28" />);
    expect(screen.getByRole("img", { name: "Wren, Dec 2026, 1st to 15th: Done (late) (submission approved)" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Oskar Penhallow, Dec 2026, 16th to month end: Done (submission approved), 1 more to review" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Wren, Dec 2026, 16th to month end: Due" })).toBeTruthy();
    expect(screen.getAllByRole("button").map((b) => b.textContent?.trim())).toEqual(["Earlier", "This month", "Later"]);
    expect(screen.getByText(/This is the Leadership Hub's list/)).toBeTruthy();
  });

  it("can still be changed here while this app keeps its own", () => {
    render(<AssignmentTrackerPanel tracker={tracker} today="2026-12-28" />);
    expect(screen.getByRole("button", { name: "Wren, Dec 2026, 16th to month end: Due" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Add to roster/ })).toBeTruthy();
  });
});
