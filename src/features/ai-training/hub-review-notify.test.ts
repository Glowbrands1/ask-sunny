import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A reviewer, 7 Dec 2026: "when AI submissions happen on bubbles or sunny, its
 * not showing on my leadership hub. can you ensure these are all connected?"
 *
 * A new submission, and one sent again after "changes requested", ring this
 * app's reviewers' bell AND tell the Leadership Hub. Before this, a re-send told
 * nobody, and the Hub heard about nothing.
 */

const createSubmission = vi.fn();
const updateOwnSubmission = vi.fn();
const createNotifications = vi.fn();
const fetchMock = vi.fn();
const LESSON_ID = "11111111-1111-4111-8111-111111111111";
const SUB = "44444444-4444-4444-8444-444444444444";
const KEY = "r".repeat(40);

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({
  authorizeRequest: async () => ({
    identity: { subject: "u-dana", email: "dana.whitlock@example.com", displayName: "Dana Whitlock", role: "manager", scope: {}, verified: true },
  }),
}));
vi.mock("@/lib/ai-training/repository", () => ({
  getLessonById: async () => ({ id: LESSON_ID, title: "Claude Lesson 21: Projects", status: "published" }),
  createSubmission: (...args: unknown[]) => createSubmission(...args),
  updateOwnSubmission: (...args: unknown[]) => updateOwnSubmission(...args),
}));
vi.mock("@/lib/notifications/repository", () => ({
  createNotifications: (...args: unknown[]) => createNotifications(...args),
}));

const { editMySubmission, submitLessonResponse } = await import("./actions");

beforeEach(() => {
  vi.stubEnv("AI_TRAINING_NOTIFY_EMAILS", "ellis.marsh@example.com");
  vi.stubEnv("AI_TRAINING_HUB_SYNC_URL", "https://hub.example.com");
  vi.stubEnv("AI_TRAINING_REVIEW_KEY", KEY);
  vi.stubGlobal("fetch", fetchMock);
  createSubmission.mockReset().mockResolvedValue(SUB);
  updateOwnSubmission.mockReset().mockResolvedValue({ lessonId: LESSON_ID, resent: true });
  createNotifications.mockReset().mockResolvedValue(undefined);
  fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const hubCalls = () => fetchMock.mock.calls.filter(([url]) => String(url) === "https://hub.example.com/api/ai-training/notify");
const hubBody = (i = 0) => JSON.parse(String((hubCalls()[i][1] as RequestInit).body));

describe("the Leadership Hub hears about every submission", () => {
  it("a new submission: the bell here, then the Hub", async () => {
    const result = await submitLessonResponse({ lessonId: LESSON_ID, title: "", body: "What I built", linkUrl: "" });
    expect(result).toEqual({ ok: true, value: undefined });
    expect(createNotifications).toHaveBeenCalledWith([expect.objectContaining({ recipientEmail: "ellis.marsh@example.com", title: "Dana Whitlock submitted their work" })]);
    expect(hubCalls()).toHaveLength(1);
    expect(hubBody()).toEqual({ app: "sunny", submissionId: SUB, submitterName: "Dana Whitlock", lessonTitle: "Claude Lesson 21: Projects" });
  });

  it("sent again after changes requested: the bell here says so, and the Hub hears again", async () => {
    const result = await editMySubmission({ id: SUB, title: "My project", body: "Now with the file", linkUrl: "" });
    expect(result).toEqual({ ok: true, value: undefined });
    expect(createNotifications).toHaveBeenCalledWith([
      expect.objectContaining({ recipientEmail: "ellis.marsh@example.com", title: "Dana Whitlock sent their work again", body: "Claude Lesson 21: Projects" }),
    ]);
    expect(hubBody()).toEqual({ app: "sunny", submissionId: SUB, submitterName: "Dana Whitlock", lessonTitle: "Claude Lesson 21: Projects" });
  });

  it("an edit to work still waiting for review rings nothing (it is already on the list)", async () => {
    updateOwnSubmission.mockResolvedValue({ lessonId: LESSON_ID, resent: false });
    expect((await editMySubmission({ id: SUB, title: "My project", body: "typo fixed", linkUrl: "" })).ok).toBe(true);
    expect(createNotifications).not.toHaveBeenCalled();
    expect(hubCalls()).toHaveLength(0);
  });

  it("nothing goes to the Hub when it is not set up", async () => {
    vi.stubEnv("AI_TRAINING_REVIEW_KEY", "");
    expect((await submitLessonResponse({ lessonId: LESSON_ID, title: "", body: "x", linkUrl: "" })).ok).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(createNotifications).toHaveBeenCalledOnce();
  });

  it("a Hub that is down never turns a saved submission into a failed one", async () => {
    fetchMock.mockRejectedValue(new Error("ECONNRESET"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await submitLessonResponse({ lessonId: LESSON_ID, title: "", body: "x", linkUrl: "" })).toEqual({ ok: true, value: undefined });
    expect(await editMySubmission({ id: SUB, title: "My project", body: "y", linkUrl: "" })).toEqual({ ok: true, value: undefined });
    expect(createSubmission).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
