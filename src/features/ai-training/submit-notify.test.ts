import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * SUBMITTING A LESSON SAVES IT, THEN RINGS THE REVIEWERS' BELL (Pau, 20 Nov
 * 2026: "make sure that submissions also saves please" and "when someone
 * submits their work, pls create a bell and notify tamsin in app").
 */

const createSubmission = vi.fn();
const createNotifications = vi.fn();
const LESSON_ID = "11111111-1111-4111-8111-111111111111";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({
  authorizeRequest: async () => ({
    identity: { subject: "u-1", email: "rowan.pike@example.com", displayName: "Rowan Pike", role: "manager", scope: {}, verified: true },
  }),
}));
const canSee = vi.fn(() => true);
vi.mock("@/lib/ai-training/repository", () => ({
  canSeeLessonTrack: async () => canSee(),
  getLessonById: async () => ({ id: LESSON_ID, trackId: "t-1", slug: "lesson-4", title: "Claude Lesson 4: Build Something", status: "published" }),
  lessonPageHref: async () => "/ai-training/claude/lesson-4",
  createSubmission: (...args: unknown[]) => createSubmission(...args),
}));
vi.mock("@/lib/notifications/repository", () => ({
  createNotifications: (...args: unknown[]) => createNotifications(...args),
}));

const { submitLessonResponse } = await import("./actions");

beforeEach(() => {
  vi.stubEnv("AI_TRAINING_NOTIFY_EMAILS", "reviewer.one@example.com");
  createSubmission.mockReset().mockResolvedValue(undefined);
  createNotifications.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("submitting lesson work", () => {
  it("saves the submission, then notifies the reviewer", async () => {
    const result = await submitLessonResponse({ lessonId: LESSON_ID, title: "", body: "My closing checklist", linkUrl: "" });
    expect(result).toEqual({ ok: true, value: undefined });
    expect(createSubmission).toHaveBeenCalledWith(
      expect.objectContaining({ lessonId: LESSON_ID, userSubject: "u-1", body: "My closing checklist", title: "Claude Lesson 4: Build Something" }),
    );
    expect(createNotifications).toHaveBeenCalledWith([
      expect.objectContaining({
        recipientEmail: "reviewer.one@example.com",
        title: "Rowan Pike submitted their work",
        body: "Claude Lesson 4: Build Something",
        href: "/ai-training/manage?tab=submissions",
      }),
      // CHANGED ON PURPOSE (Pau, 1 Dec 2026: "have a notification in their notif bar that they have submitted their
      // work"): the person who submitted is told too, with a link to the lesson.
      expect.objectContaining({
        recipientEmail: "rowan.pike@example.com",
        title: "Your work was submitted",
        body: "Claude Lesson 4: Build Something · waiting for review",
        href: "/ai-training/claude/lesson-4",
      }),
    ]);
    expect(createSubmission.mock.invocationCallOrder[0]).toBeLessThan(createNotifications.mock.invocationCallOrder[0]);
  });

  it("still reports the submission saved when the notification fails", async () => {
    createNotifications.mockRejectedValue(new Error("relation app_notifications does not exist"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await submitLessonResponse({ lessonId: LESSON_ID, title: "", body: "x", linkUrl: "" });
    expect(result.ok).toBe(true);
    expect(createSubmission).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  // Madeline, 23 Dec 2026: the Claude track is for the people she named; a direct call must not get round the page.
  it("refuses work for a lesson in a track this person may not see", async () => {
    canSee.mockReturnValueOnce(false);
    const result = await submitLessonResponse({ lessonId: LESSON_ID, title: "", body: "x", linkUrl: "" });
    expect(result).toEqual({ ok: false, message: "That lesson is not available." });
    expect(createSubmission).not.toHaveBeenCalled();
  });

  it("does not notify anyone when nothing was saved", async () => {
    const result = await submitLessonResponse({ lessonId: LESSON_ID, title: "", body: "", linkUrl: "" });
    // Since 7 Dec 2026 a file is a third way to submit, and the message names it.
    expect(result).toEqual({ ok: false, message: "Write a response or attach a file." });
    expect(createSubmission).not.toHaveBeenCalled();
    expect(createNotifications).not.toHaveBeenCalled();
  });
});
