// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TrainingAssignmentsData, TrainingHomeData } from "./training-home";

/**
 * AI TRAINING -> ASSIGNMENTS, RENDERED (Pau, 23 Nov 2026): the tab exists only for the tracker's named people (the page
 * hands it data only for them); the summary and the grid. The people are invented.
 */

const replace = vi.fn();
const refresh = vi.fn();
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh }),
  usePathname: () => "/ai-training",
  useSearchParams: () => search,
}));
vi.mock("./actions", () => ({ editMySubmission: vi.fn() }));

const { TrainingHome } = await import("./training-home");

const data: TrainingHomeData = {
  catalog: { tracks: [], modules: [], lessons: [] },
  policy: null,
  bestPractices: null,
  announcement: null,
  mine: [],
};

const assignments: TrainingAssignmentsData = {
  today: "2026-11-23",
  problem: null,
  tracker: {
    people: [
      { id: "11111111-1111-4111-8111-111111111111", name: "Ash Fernwell", group: null, startDate: null, sortOrder: null },
      { id: "22222222-2222-4222-8222-222222222222", name: "Bram Tolliver", group: "Ops", startDate: null, sortOrder: null },
    ],
    marks: [{ personId: "11111111-1111-4111-8111-111111111111", period: { month: "2026-11", half: 1 }, state: "done" }],
  },
};

afterEach(() => {
  cleanup();
  search = new URLSearchParams();
});

describe("AI Training -> Assignments", () => {
  it("is not there for anyone the page gave no tracker to, even asked for by address", () => {
    search = new URLSearchParams("tab=assignments");
    render(<TrainingHome isAdmin={true} problem={null} data={data} />);
    expect(screen.queryByRole("tab", { name: "Assignments" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Training" }).getAttribute("aria-selected")).toBe("true");
  });

  it("for the tracker's people: this half's count, who is still to do, and the grid", () => {
    search = new URLSearchParams("tab=assignments");
    render(<TrainingHome isAdmin={false} problem={null} data={data} assignments={assignments} />);
    expect(screen.getByRole("tab", { name: "Assignments" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(/This half · Nov 16–30, 2026/)).toBeTruthy();
    expect(screen.getByText("of 2 done")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Ash Fernwell, Nov 16–30, 2026: Done" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Bram Tolliver, Oct 1–15, 2026: Missing" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Bram Tolliver, Nov 16–30, 2026: Due" })).toBeTruthy();
  });

  // Changed on purpose, 29 Dec 2026: a click used to change a box here. The AI Training reviewer asked for a confirmation and a change
  // history, which the Leadership Hub keeps, so the tracker is changed only there.
  it("nothing here changes the tracker", () => {
    search = new URLSearchParams("tab=assignments");
    render(<TrainingHome isAdmin={false} problem={null} data={data} assignments={assignments} />);
    expect(screen.queryAllByRole("button", { name: /Fernwell|Tolliver|roster|Remove/ })).toEqual([]);
    expect(screen.getByText(/This is the Leadership Hub's list/)).toBeTruthy();
  });
});
