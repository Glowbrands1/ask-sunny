import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Pau, 28 Dec 2026: "can you check the problem in the AI assignment pls its not syncing i think". Each app kept its own
 * marks, so a box marked Done in the Leadership Hub still read Missing here. The Hub's list is now shown in every app.
 * The people are invented.
 */
const ID = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const tables: Record<string, unknown[]> = {};
const insert = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      const answer = { data: tables[table] ?? [], error: null };
      const chain = { select: () => chain, gte: () => chain, order: () => chain, limit: () => chain, insert: (rows: unknown) => (insert(rows), chain), then: (ok: (v: unknown) => unknown) => Promise.resolve(answer).then(ok) };
      return chain;
    },
  }),
}));

const { TrackerHubUnreachable, loadAssignmentTracker } = await import("./assignments-repository");
const { statusOf, trackerBoxes } = await import("./assignments");

const hub = (body: unknown, status = 200) =>
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: status === 200, status, json: async () => body })));

beforeEach(() => {
  insert.mockReset();
  tables.ai_assignment_people = [{ id: "old", name: "Wren", group_name: null, start_date: null, sort_order: null }];
  tables.ai_assignment_marks = [];
  tables.ai_training_submissions = [
    { id: ID, user_name: "Wren", status: "approved", created_at: "2026-12-16T16:00:00Z" },
    { id: "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e60", user_name: "Juno Castellan", status: "pending", created_at: "2026-12-20T16:00:00Z" },
  ];
  vi.stubEnv("AI_TRAINING_REVIEW_KEY", "k".repeat(30));
  vi.stubEnv("AI_TRAINING_HUB_SYNC_URL", "https://hub.example.test");
  vi.stubEnv("AI_TRAINING_SYNC_URL", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("one tracker for all three apps", () => {
  it("shows the Hub's people, marks and chosen periods, and adds nobody to this app's own list", async () => {
    hub({
      submitters: [],
      roster: {
        people: [{ id: "h1", name: "Wren", group: null, startDate: null, sortOrder: null }],
        marks: [{ personId: "h1", period: { month: "2026-11", half: 1 }, state: "done" }],
        periods: [{ submissionId: ID, period: { month: "2026-12", half: 0 } }],
      },
    });
    const tracker = await loadAssignmentTracker();
    expect(tracker.managedIn).toBe("Leadership Hub");
    const boxes = trackerBoxes(tracker);
    const at = (month: string, half: 0 | 1) => statusOf(tracker.people[0]!, { month, half }, boxes, "2026-12-28");
    expect([at("2026-11", 1), at("2026-12", 0), at("2026-12", 1)]).toEqual(["done", "done_late", "due"]);
    expect(insert).not.toHaveBeenCalled();
  });

  it("says the Hub could not be reached instead of showing this app's old marks", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    hub({}, 503);
    await expect(loadAssignmentTracker()).rejects.toThrow(TrackerHubUnreachable);
  });

  it("keeps this app's own list while the Hub sends none yet", async () => {
    hub({ submitters: [] });
    const tracker = await loadAssignmentTracker();
    expect(tracker.managedIn).toBeUndefined();
    expect(tracker.people[0]?.id).toBe("old");
    expect(insert).toHaveBeenCalledTimes(1);
  });
});
