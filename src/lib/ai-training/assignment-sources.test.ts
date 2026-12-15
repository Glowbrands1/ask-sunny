import { describe, expect, it, vi } from "vitest";

import { fetchRemoteSubmitters, readSubmitters, submitterSources } from "./assignment-sources";

/* Pau, 15 Dec 2026: "in all apps" / "bubble suny  and leadership": the tracker reads who submitted in the other two apps. */

const KEY = "k".repeat(30);
const ENV = {
  AI_TRAINING_REVIEW_KEY: KEY,
  AI_TRAINING_SYNC_URL: "https://sibling.example.test/",
  AI_TRAINING_SYNC_APP_NAME: "Sibling App",
  AI_TRAINING_HUB_SYNC_URL: "https://hub.example.test",
};

describe("where the tracker reads", () => {
  it("the sibling's review bridge and the Hub, with the review key", () => {
    const config = submitterSources("2026-09-30", ENV);
    expect(config?.key).toBe(KEY);
    expect(config?.sources).toEqual([
      { app: "Sibling App", url: "https://sibling.example.test/api/ai-training/review-bridge", body: { action: "submitters", since: "2026-09-30" } },
      { app: "Leadership Hub", url: "https://hub.example.test/api/ai-training/submitters", body: { since: "2026-09-30" } },
    ]);
  });

  it("nothing without the review key, and never a plain http address", () => {
    expect(submitterSources("2026-09-30", { ...ENV, AI_TRAINING_REVIEW_KEY: "" })).toBeNull();
    expect(submitterSources("2026-09-30", { ...ENV, AI_TRAINING_SYNC_URL: "http://sibling.example.test", AI_TRAINING_HUB_SYNC_URL: "" })?.sources).toEqual([]);
  });
});

describe("reading an answer", () => {
  it("keeps name, status and time; drops rows that cannot be read", () => {
    expect(
      readSubmitters({
        submitters: [
          { userName: " Wren ", status: "approved", createdAt: "2026-12-02T15:00:00Z", userEmail: "never@example.test" },
          { userName: "", status: "approved", createdAt: "2026-12-02T15:00:00Z" },
          { userName: "Oskar", status: "odd", createdAt: "2026-12-03T15:00:00Z" },
          { userName: "Tilda", status: "pending", createdAt: "not a date" },
        ],
      }),
    ).toEqual([
      { userName: "Wren", status: "approved", createdAt: "2026-12-02T15:00:00Z" },
      { userName: "Oskar", status: "pending", createdAt: "2026-12-03T15:00:00Z" },
    ]);
    expect(readSubmitters({ error: "no" })).toBeNull();
  });

  it("an app that is down is named, the other is still read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
      if (url.includes("hub")) return { ok: false, status: 503, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ submitters: [{ userName: "Wren", status: "approved", createdAt: "2026-12-02T15:00:00Z" }] }) };
    });
    const result = await fetchRemoteSubmitters("2026-09-30", ENV, fetchImpl);
    expect(result).toEqual({
      rows: [{ userName: "Wren", status: "approved", createdAt: "2026-12-02T15:00:00Z", app: "Sibling App" }],
      unreachable: ["Leadership Hub"],
    });
  });
});
