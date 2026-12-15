import { describe, expect, it, vi } from "vitest";

import {
  handleReviewBridge,
  hubBaseUrl,
  reviewBridgeKey,
  tellHubAboutSubmission,
  thisAppBaseUrl,
  type BridgeDeps,
} from "./review-bridge";
import type { TrainingSubmission } from "./types";

/**
 * A reviewer, 7 Dec 2026: "when AI submissions happen on bubbles or sunny, its
 * not showing on my leadership hub. can you ensure these are all connected?"
 *
 * The Hub lists, reviews and opens this app's submissions through the review
 * bridge, and this app tells the Hub when one arrives. The database is faked.
 */

const KEY = "r".repeat(40);
const SUB = "44444444-4444-4444-8444-444444444444";
const FILE = { name: "Lesson 21.pdf", path: "u-dana/abcdef123456-Lesson_21.pdf", size: 48213 };

const submission: TrainingSubmission & { userSubject?: string; userEmail?: string } = {
  id: SUB,
  lessonId: "22222222-2222-4222-8222-222222222222",
  lessonTitle: "Claude Lesson 21: Projects",
  lessonHref: "/ai-training/claude/projects",
  userName: "Dana Whitlock",
  title: "My project",
  body: "What I built",
  linkUrl: "https://example.com/work",
  files: [FILE],
  status: "pending",
  feedback: "",
  reviewedByName: null,
  reviewedAt: null,
  createdAt: "2026-12-04T15:00:00Z",
  // Fields a careless mapping could leak: never sent to the Hub.
  userSubject: "u-dana",
  userEmail: "dana.whitlock@example.com",
};

function deps(over: Partial<BridgeDeps> = {}): BridgeDeps {
  return {
    key: KEY,
    editors: ["ellis.marsh@example.com"],
    baseUrl: "https://sunny.example.com",
    list: vi.fn(async () => [submission]),
    review: vi.fn(async () => true),
    filesOf: vi.fn(async () => [FILE]),
    open: vi.fn(async () => "https://storage.example.com/signed"),
    ...over,
  };
}

function request(payload: unknown, key: string | null = KEY) {
  const headers = new Headers({ "content-type": "application/json" });
  if (key !== null) headers.set("authorization", `Bearer ${key}`);
  const text = typeof payload === "string" ? payload : JSON.stringify(payload);
  return { headers, text: async () => text };
}

const asEditor = (body: Record<string, unknown>) => ({ reviewerEmail: " Ellis.Marsh@Example.com ", ...body });

describe("the review bridge's key", () => {
  it("is off unless at least 24 characters and different from both sync keys", () => {
    expect(reviewBridgeKey({ AI_TRAINING_REVIEW_KEY: KEY })).toBe(KEY);
    expect(reviewBridgeKey({})).toBeNull();
    expect(reviewBridgeKey({ AI_TRAINING_REVIEW_KEY: "short" })).toBeNull();
    expect(reviewBridgeKey({ AI_TRAINING_REVIEW_KEY: KEY, AI_TRAINING_SYNC_KEY: KEY })).toBeNull();
    expect(reviewBridgeKey({ AI_TRAINING_REVIEW_KEY: KEY, AI_TRAINING_HUB_SYNC_KEY: ` ${KEY} ` })).toBeNull();
  });

  it("only sends to a secure Hub address, and links back with this app's own address", () => {
    expect(hubBaseUrl({ AI_TRAINING_HUB_SYNC_URL: "https://hub.example.com/" })).toBe("https://hub.example.com");
    expect(hubBaseUrl({ AI_TRAINING_HUB_SYNC_URL: "http://hub.example.com" })).toBeNull();
    expect(thisAppBaseUrl({ NEXT_PUBLIC_SITE_URL: "https://sunny.example.com/" })).toBe("https://sunny.example.com");
    expect(thisAppBaseUrl({ VERCEL_PROJECT_PRODUCTION_URL: "sunny.example.com" })).toBe("https://sunny.example.com");
    expect(thisAppBaseUrl({})).toBeNull();
  });
});

describe("POST /api/ai-training/review-bridge", () => {
  it("is not there at all when the key is not set (404)", async () => {
    const r = await handleReviewBridge(request(asEditor({ action: "list" })), deps({ key: null }));
    expect(r).toEqual({ status: 404, body: { error: "not found" } });
  });

  it("refuses a wrong or missing key (401) before reading anything", async () => {
    const d = deps();
    expect((await handleReviewBridge(request(asEditor({ action: "list" }), "w".repeat(40)), d)).status).toBe(401);
    expect((await handleReviewBridge(request(asEditor({ action: "list" }), null), d)).status).toBe(401);
    expect(d.list).not.toHaveBeenCalled();
  });

  it("refuses a reviewer who is not on this app's editor list (403)", async () => {
    const d = deps();
    const r = await handleReviewBridge(request({ action: "list", reviewerEmail: "someone.else@example.com" }), d);
    expect(r).toEqual({ status: 403, body: { error: "you are not on its AI Training editor list" } });
    expect(d.list).not.toHaveBeenCalled();
  });

  it("refuses unreadable, oversized or unknown requests", async () => {
    expect((await handleReviewBridge(request("not json"), deps())).status).toBe(400);
    expect((await handleReviewBridge(request([1]), deps())).status).toBe(400);
    expect((await handleReviewBridge(request(asEditor({ action: "list", pad: "x".repeat(100_001) })), deps())).status).toBe(413);
    expect((await handleReviewBridge(request(asEditor({ action: "delete" })), deps())).status).toBe(400);
    expect((await handleReviewBridge(request(asEditor({ action: "list", status: "weird" })), deps())).status).toBe(400);
  });

  it("list: every submission with its lesson link and files, never who it is in this app's sign-in or their email", async () => {
    const d = deps();
    const r = await handleReviewBridge(request(asEditor({ action: "list", status: "pending" })), d);
    expect(d.list).toHaveBeenCalledWith("pending");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      app: "Ask Sunny",
      submissions: [
        {
          id: SUB,
          lessonId: submission.lessonId,
          lessonTitle: "Claude Lesson 21: Projects",
          lessonUrl: "https://sunny.example.com/ai-training/claude/projects",
          userName: "Dana Whitlock",
          title: "My project",
          body: "What I built",
          linkUrl: "https://example.com/work",
          files: [FILE],
          status: "pending",
          feedback: "",
          reviewedByName: null,
          reviewedAt: null,
          createdAt: "2026-12-04T15:00:00Z",
        },
      ],
    });
    expect(JSON.stringify(r.body)).not.toMatch(/u-dana"|dana\.whitlock@/);
    // No status asked for = all of them.
    await handleReviewBridge(request(asEditor({ action: "list" })), d);
    expect(d.list).toHaveBeenLastCalledWith("all");
  });

  it("list: no lesson link when this app's address is not known", async () => {
    const r = await handleReviewBridge(request(asEditor({ action: "list" })), deps({ baseUrl: null }));
    expect((r.body.submissions as { lessonUrl: string | null }[])[0].lessonUrl).toBeNull();
  });

  it("review: saved here under the reviewer's name, so the author sees it in this app", async () => {
    const d = deps();
    const r = await handleReviewBridge(
      request(asEditor({ action: "review", id: SUB, status: "changes_requested", feedback: "  Attach the file please.  ", reviewerName: "Ellis Marsh" })),
      d,
    );
    expect(r).toEqual({ status: 200, body: { ok: true } });
    expect(d.review).toHaveBeenCalledWith(SUB, "changes_requested", "Attach the file please.", "Ellis Marsh", "ellis.marsh@example.com");
    // No name given: the reviewer's email, as this app's own screen does for an account without a name.
    await handleReviewBridge(request(asEditor({ action: "review", id: SUB, status: "approved" })), d);
    expect(d.review).toHaveBeenLastCalledWith(SUB, "approved", "", "ellis.marsh@example.com", "ellis.marsh@example.com");
  });

  it("review: 404 for a submission that no longer exists, 400 for bad input", async () => {
    expect(await handleReviewBridge(request(asEditor({ action: "review", id: SUB, status: "approved" })), deps({ review: vi.fn(async () => false) }))).toEqual({
      status: 404,
      body: { error: "that submission no longer exists" },
    });
    const d = deps();
    expect((await handleReviewBridge(request(asEditor({ action: "review", id: "nope", status: "approved" })), d)).status).toBe(400);
    expect((await handleReviewBridge(request(asEditor({ action: "review", id: SUB, status: "deleted" })), d)).status).toBe(400);
    expect((await handleReviewBridge(request(asEditor({ action: "review", id: SUB, status: "approved", feedback: "x".repeat(10_001) })), d)).status).toBe(400);
    expect((await handleReviewBridge(request(asEditor({ action: "review", id: SUB, status: "approved", reviewerName: "x".repeat(121) })), d)).status).toBe(400);
    expect(d.review).not.toHaveBeenCalled();
  });

  it("open_file: a one-hour link to a file on that submission, and nothing else", async () => {
    const d = deps();
    expect(await handleReviewBridge(request(asEditor({ action: "open_file", submissionId: SUB, path: FILE.path })), d)).toEqual({
      status: 200,
      body: { url: "https://storage.example.com/signed" },
    });
    expect(d.open).toHaveBeenCalledWith(FILE);
    const other = await handleReviewBridge(request(asEditor({ action: "open_file", submissionId: SUB, path: "u-someone/abcdef123456-Payroll.xlsx" })), d);
    expect(other).toEqual({ status: 404, body: { error: "that file is not available" } });
    const gone = await handleReviewBridge(request(asEditor({ action: "open_file", submissionId: SUB, path: FILE.path })), deps({ filesOf: vi.fn(async () => null) }));
    expect(gone.status).toBe(404);
    expect(d.open).toHaveBeenCalledTimes(1);
  });

  it("a database failure is a 500 with words, not a crash", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await handleReviewBridge(request(asEditor({ action: "list" })), deps({ list: vi.fn(async () => Promise.reject(new Error("down"))) }));
    expect(r.status).toBe(500);
    error.mockRestore();
  });
});

describe("telling the Hub about a submission", () => {
  const env = { AI_TRAINING_HUB_SYNC_URL: "https://hub.example.com", AI_TRAINING_REVIEW_KEY: KEY };
  const input = { submissionId: SUB, submitterName: "Dana Whitlock", lessonTitle: "Claude Lesson 21: Projects" };

  it("posts to the Hub's notify address with the review key", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200 }));
    expect(await tellHubAboutSubmission(input, env, fetchImpl)).toBe("sent");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://hub.example.com/api/ai-training/notify");
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(String(init.body))).toEqual({ app: "sunny", ...input });
  });

  it("is silent when the Hub's address or the key is not set", async () => {
    const fetchImpl = vi.fn();
    expect(await tellHubAboutSubmission(input, { AI_TRAINING_HUB_SYNC_URL: "https://hub.example.com" }, fetchImpl)).toBe("off");
    expect(await tellHubAboutSubmission(input, { AI_TRAINING_REVIEW_KEY: KEY }, fetchImpl)).toBe("off");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("never throws when the Hub is down or refuses", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await tellHubAboutSubmission(input, env, vi.fn(async () => Promise.reject(new Error("ECONNRESET"))))).toBe("failed");
    expect(await tellHubAboutSubmission(input, env, vi.fn(async () => ({ ok: false, status: 500 })))).toBe("failed");
    error.mockRestore();
  });
});

/*
 * Pau, 15 Dec 2026, on AI Training -> Assignments: "canu make sure this syncs to those who actually submitted" ... "in
 * all apps". The other apps' trackers ask this one who sent work: names, statuses and times only, with the key alone.
 */
describe("who submitted, for the other apps' Assignments trackers", () => {
  const rows = [{ userName: "Dana Whitlock", status: "approved" as const, createdAt: "2026-12-04T15:00:00Z" }];

  it("answers with the key and no reviewer", async () => {
    const submitters = vi.fn(async () => rows);
    const result = await handleReviewBridge(request({ action: "submitters", since: "2026-09-30" }), deps({ submitters }));
    expect(result.status).toBe(200);
    expect(result.body.submitters).toEqual(rows);
    expect(submitters).toHaveBeenCalledWith("2026-09-30");
    expect(JSON.stringify(result.body)).not.toContain("@");
  });

  it("refuses a wrong key, and a since that is not a day", async () => {
    const submitters = vi.fn(async () => rows);
    expect((await handleReviewBridge(request({ action: "submitters", since: "2026-09-30" }, "x".repeat(40)), deps({ submitters }))).status).toBe(401);
    expect((await handleReviewBridge(request({ action: "submitters", since: "yesterday" }), deps({ submitters }))).status).toBe(400);
    expect(submitters).not.toHaveBeenCalled();
  });
});
