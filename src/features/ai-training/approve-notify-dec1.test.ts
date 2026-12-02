import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A Regional Director of Operations, 1 Dec 2026: "Can you add something to the ai training page, where they can see a
 * notification when I "approve" their assignment?"
 * Pau, the same day: "i need to be able to see the subissions, and [the Regional Director] too, and have a notification in
 * their notif bar that they have submitted their work and that [the Regional Director] approved it, same goes with
 * [the Regional Director] (and me)".
 *
 * The names here are invented. Reviewing sends the person who submitted the outcome (approved, or changes requested),
 * and the other reviewers on AI_TRAINING_NOTIFY_EMAILS who reviewed it; changed work sent back rings the reviewers.
 */

const reviewSubmission = vi.fn();
const updateOwnSubmission = vi.fn();
const submissionAfterEdit = vi.fn();
const createNotifications = vi.fn();
const SUBMISSION_ID = "22222222-2222-4222-8222-222222222222";
let signedIn = { subject: "u-rd", email: "Wren.Halloway@example.com", displayName: "Wren Halloway" };

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({
  authorizeRequest: async () => ({ identity: { ...signedIn, role: "admin", scope: {}, verified: true } }),
}));
vi.mock("@/lib/ai-training/repository", () => ({
  reviewSubmission: (...args: unknown[]) => reviewSubmission(...args),
  updateOwnSubmission: (...args: unknown[]) => updateOwnSubmission(...args),
  submissionAfterEdit: (...args: unknown[]) => submissionAfterEdit(...args),
}));
vi.mock("@/lib/notifications/repository", () => ({
  createNotifications: (...args: unknown[]) => createNotifications(...args),
}));

const { reviewSubmissionAction, editMySubmission } = await import("./actions");

const SUBMITTED = { status: "pending", userName: "Juniper Ashdown", userEmail: "juniper.ashdown@example.com", lessonTitle: "Claude Lesson 2: Prompts", lessonHref: "/ai-training/claude/lesson-2" };

beforeEach(() => {
  signedIn = { subject: "u-rd", email: "Wren.Halloway@example.com", displayName: "Wren Halloway" };
  vi.stubEnv("AI_TRAINING_EDITOR_EMAILS", "wren.halloway@example.com, owner.ops@example.com");
  vi.stubEnv("AI_TRAINING_NOTIFY_EMAILS", "wren.halloway@example.com; owner.ops@example.com");
  reviewSubmission.mockReset().mockResolvedValue(SUBMITTED);
  createNotifications.mockReset().mockResolvedValue(undefined);
  updateOwnSubmission.mockReset().mockResolvedValue(true);
  submissionAfterEdit.mockReset().mockResolvedValue({ ...SUBMITTED, status: "pending" });
});
afterEach(() => vi.unstubAllEnvs());

describe("\"a notification when I \"approve\" their assignment\" (1 Dec 2026)", () => {
  it("approving tells the person who submitted, with the lesson, and tells the other reviewer who approved it", async () => {
    const result = await reviewSubmissionAction({ id: SUBMISSION_ID, status: "approved", feedback: "Great work" });
    expect(result).toEqual({ ok: true, value: undefined });
    expect(reviewSubmission).toHaveBeenCalledWith(SUBMISSION_ID, "approved", "Great work", "Wren Halloway");
    expect(createNotifications).toHaveBeenCalledWith([
      { recipientEmail: "juniper.ashdown@example.com", kind: "ai_training_reviewed", title: "Your work was approved", body: "Claude Lesson 2: Prompts · approved by Wren Halloway", href: "/ai-training/claude/lesson-2" },
      { recipientEmail: "owner.ops@example.com", kind: "ai_training_review_done", title: "Wren approved Juniper Ashdown's work", body: "Claude Lesson 2: Prompts", href: "/ai-training/manage?tab=submissions" },
    ]);
  });

  it("asking for changes tells the person to open the lesson for the feedback", async () => {
    await reviewSubmissionAction({ id: SUBMISSION_ID, status: "changes_requested", feedback: "Add a screenshot" });
    const [rows] = createNotifications.mock.calls[0] as [{ recipientEmail: string; title: string; body: string }[]];
    expect(rows[0]).toMatchObject({ recipientEmail: "juniper.ashdown@example.com", title: "Changes requested on your work" });
    expect(rows[0].body).toContain("left feedback");
    expect(rows[1]).toMatchObject({ recipientEmail: "owner.ops@example.com", title: "Wren asked Juniper Ashdown for changes" });
  });

  it("the other reviewer approving tells the Regional Director, and the reviewer is never told of their own review", async () => {
    signedIn = { subject: "u-owner", email: "owner.ops@example.com", displayName: "Owner Ops" };
    await reviewSubmissionAction({ id: SUBMISSION_ID, status: "approved", feedback: "" });
    const [rows] = createNotifications.mock.calls[0] as [{ recipientEmail: string }[]];
    expect(rows.map((row) => row.recipientEmail)).toEqual(["juniper.ashdown@example.com", "wren.halloway@example.com"]);
  });

  it("saving feedback on work already approved, or putting it back to waiting, rings nobody", async () => {
    reviewSubmission.mockResolvedValue({ ...SUBMITTED, status: "approved" });
    await reviewSubmissionAction({ id: SUBMISSION_ID, status: "approved", feedback: "Edited my note" });
    await reviewSubmissionAction({ id: SUBMISSION_ID, status: "pending", feedback: "" });
    for (const [rows] of createNotifications.mock.calls) expect(rows).toEqual([]);
  });

  it("the review is saved even when the notification fails", async () => {
    createNotifications.mockRejectedValue(new Error("app_notifications is down"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await reviewSubmissionAction({ id: SUBMISSION_ID, status: "approved", feedback: "" });
    expect(result.ok).toBe(true);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it("changed work sent back to review rings both reviewers", async () => {
    signedIn = { subject: "u-j", email: "juniper.ashdown@example.com", displayName: "Juniper Ashdown" };
    const result = await editMySubmission({ id: SUBMISSION_ID, title: "Lesson 2", body: "Now with a screenshot", linkUrl: "" });
    expect(result.ok).toBe(true);
    const [rows] = createNotifications.mock.calls[0] as [{ recipientEmail: string; title: string }[]];
    expect(rows.map((row) => [row.recipientEmail, row.title])).toEqual([
      ["wren.halloway@example.com", "Juniper Ashdown updated their work"],
      ["owner.ops@example.com", "Juniper Ashdown updated their work"],
    ]);
  });
});
