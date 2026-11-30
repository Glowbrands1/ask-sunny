// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * MANAGE AI TRAINING: THE "ALSO PUBLISH TO…" BOXES AND "PUBLISH EVERYTHING TO
 * LEADERSHIP HUB". Each box shows only when its target is set up (the page
 * passes its name from the server); the bulk button only when the Hub is.
 */

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
const setLessonStatusAction = vi.fn<(...args: unknown[]) => Promise<{ ok: true }>>(async () => ({ ok: true }));
const publishEverythingToHubAction = vi.fn(async (): Promise<{ ok: true; value: string } | { ok: false; message: string }> => ({
  ok: true,
  value: "Published 3 lessons to Leadership Hub.",
}));
vi.mock("./actions", () => ({
  addTrackAction: vi.fn(),
  deleteLessonAction: vi.fn(),
  importTableAction: vi.fn(),
  moveLessonAction: vi.fn(),
  publishEverythingToHubAction: () => publishEverythingToHubAction(),
  reviewSubmissionAction: vi.fn(),
  saveModuleAction: vi.fn(),
  savePageAction: vi.fn(),
  setLessonStatusAction: (...args: unknown[]) => setLessonStatusAction(...args),
}));

const { ManageScreen } = await import("./manage-screen");
const { resetPublishToOtherForTests } = await import("./publish-to-other");

const T = "11111111-1111-4111-8111-111111111111";
const L = "22222222-2222-4222-8222-222222222222";
const data = {
  catalog: {
    tracks: [{ id: T, slug: "claude", title: "Claude", sortOrder: 0 }],
    modules: [],
    lessons: [
      { id: L, trackId: T, moduleId: null, slug: "lesson-1", title: "Lesson 1", summary: null, weekNumber: 1, sortOrder: 1, status: "draft", publishedAt: null },
    ],
  },
  pages: [],
  submissions: [],
} as unknown as Parameters<typeof ManageScreen>[0]["data"];

beforeAll(() => {
  // jsdom has no layout; the checkbox measures itself.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
beforeEach(() => {
  try {
    window.localStorage.removeItem("ai-training:publish-to-other");
    window.localStorage.removeItem("ai-training:publish-to-hub");
  } catch {
    // no storage in this runner: the in-memory fallback is reset below
  }
  resetPublishToOtherForTests();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setLessonStatusAction.mockClear();
  publishEverythingToHubAction.mockClear();
});

const bulk = () => screen.queryByRole("button", { name: /Publish everything to Leadership Hub/ });

describe("the publishing boxes on the Lessons tab", () => {
  it("shows neither box nor the bulk button when nothing is set up", () => {
    render(<ManageScreen problem={null} data={data} />);
    expect(screen.queryByRole("checkbox", { name: /Also publish to/ })).toBeNull();
    expect(bulk()).toBeNull();
  });

  it("shows only the other app's box when the Hub is not set up", () => {
    render(<ManageScreen problem={null} data={data} otherAppName="Ask Bubbles" />);
    expect(screen.getByRole("checkbox", { name: "Also publish to Ask Bubbles" })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /Leadership Hub/ })).toBeNull();
    expect(bulk()).toBeNull();
  });

  it("shows the Hub's box and the bulk button when only the Hub is set up", () => {
    render(<ManageScreen problem={null} data={data} hubName="Leadership Hub" />);
    expect(screen.getByRole("checkbox", { name: "Also publish to Leadership Hub" })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /Ask Bubbles/ })).toBeNull();
    expect(bulk()).toBeTruthy();
  });

  it("sends each box's choice with Publish", async () => {
    render(<ManageScreen problem={null} data={data} otherAppName="Ask Bubbles" hubName="Leadership Hub" />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Also publish to Leadership Hub" }));
    fireEvent.click(screen.getByRole("button", { name: /^Publish$/ }));
    await waitFor(() => expect(setLessonStatusAction).toHaveBeenCalledTimes(1));
    expect(setLessonStatusAction.mock.calls[0]).toEqual([L, "published", false, true]);
  });
});

describe("Publish everything to Leadership Hub", () => {
  it("asks first, and does nothing when the editor says no", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<ManageScreen problem={null} data={data} hubName="Leadership Hub" />);
    fireEvent.click(bulk()!);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toContain("drafts included");
    expect(publishEverythingToHubAction).not.toHaveBeenCalled();
  });

  it("reports how many lessons went", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<ManageScreen problem={null} data={data} hubName="Leadership Hub" />);
    fireEvent.click(bulk()!);
    await waitFor(() => expect(screen.getByText("Published 3 lessons to Leadership Hub.")).toBeTruthy());
    expect(publishEverythingToHubAction).toHaveBeenCalledTimes(1);
  });

  it("shows the first failure as an error", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    publishEverythingToHubAction.mockResolvedValueOnce({ ok: false, message: "Not published to Leadership Hub: you are not on its AI Training editor list" });
    render(<ManageScreen problem={null} data={data} hubName="Leadership Hub" />);
    fireEvent.click(bulk()!);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Not published to Leadership Hub: you are not on its AI Training editor list"));
  });
});
