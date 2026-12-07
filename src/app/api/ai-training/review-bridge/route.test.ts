import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The route the Leadership Hub calls (a reviewer, 7 Dec 2026: "when AI
 * submissions happen on bubbles or sunny, its not showing on my leadership hub.
 * can you ensure these are all connected?"). Checks the wiring to this app's
 * repository; the rules themselves are in review-bridge.test.ts.
 */

const reviewSubmission = vi.fn();
const revalidatePath = vi.fn();
const SUB = "44444444-4444-4444-8444-444444444444";
const KEY = "r".repeat(40);

vi.mock("next/cache", () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));
vi.mock("@/lib/ai-training/repository", () => ({
  listSubmissionsForReview: async () => [],
  reviewSubmission: (...a: unknown[]) => reviewSubmission(...a),
  getSubmissionFiles: async () => null,
}));
vi.mock("@/lib/ai-training/files.server", () => ({ openAttachment: async () => "https://storage.example.com/signed" }));

const { POST } = await import("./route");

const call = (body: unknown, key = KEY) =>
  POST(new Request("https://sunny.example.com/api/ai-training/review-bridge", { method: "POST", headers: { authorization: `Bearer ${key}` }, body: JSON.stringify(body) }));

beforeEach(() => {
  vi.stubEnv("AI_TRAINING_REVIEW_KEY", KEY);
  vi.stubEnv("AI_TRAINING_EDITOR_EMAILS", "ellis.marsh@example.com");
  reviewSubmission.mockReset().mockResolvedValue(true);
  revalidatePath.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/ai-training/review-bridge", () => {
  it("answers 404 when the review key is not set", async () => {
    vi.stubEnv("AI_TRAINING_REVIEW_KEY", "");
    expect((await call({ action: "list", reviewerEmail: "ellis.marsh@example.com" })).status).toBe(404);
  });

  it("a review from the Hub is saved here and refreshes AI Training for the author", async () => {
    const res = await call({ action: "review", reviewerEmail: "ellis.marsh@example.com", reviewerName: "Ellis Marsh", id: SUB, status: "approved", feedback: "Great work" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(reviewSubmission).toHaveBeenCalledWith(SUB, "approved", "Great work", "Ellis Marsh");
    expect(revalidatePath).toHaveBeenCalledWith("/ai-training", "layout");
  });

  it("lists as Ask Sunny", async () => {
    const res = await call({ action: "list", reviewerEmail: "ellis.marsh@example.com" });
    expect(await res.json()).toEqual({ app: "Ask Sunny", submissions: [] });
  });
});
