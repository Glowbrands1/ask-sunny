import { describe, expect, it, vi } from "vitest";

import { fetchRemoteSubmitters, readRoster, readSubmitters, submitterSources } from "./assignment-sources";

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
      // Added 28 Dec 2026: the Hub's roster, when it answers with one.
      roster: null,
    });
  });
});

/* Pau, 28 Dec 2026: "its not syncing i think". Marks set in one app never reached the others; the Hub's list now does. */
describe("the Hub's roster", () => {
  const ID = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
  const roster = {
    people: [{ id: "p1", name: "Wren", group: "STC", startDate: null, sortOrder: 2 }, { id: "p2", name: " " }],
    marks: [
      { personId: "p1", period: { month: "2026-12", half: 0 }, state: "done" },
      // AI Training reviewer, 29 Dec 2026: extensions and weekly people.
      { personId: "p1", period: { week: "2026-12-21" }, state: "extended", extension: { requestedOn: "2026-12-26", dueOn: "2026-12-30", approvedBy: "Pat Lee" } },
      { personId: "p1", period: { month: "Dec", half: 0 }, state: "done" },
      { personId: "p1", period: { week: "2026-12-22" }, state: "done" },
    ],
    periods: [{ submissionId: ID, period: { month: "2026-12", half: 0 } }, { submissionId: ID, period: { month: "2026-12", half: 3 } }],
  };

  it("reads the people, marks and periods, and drops rows it cannot read", () => {
    expect(readRoster({ submitters: [], roster })).toEqual({
      people: [{ id: "p1", name: "Wren", group: "STC", startDate: null, sortOrder: 2, cadence: "half" }],
      marks: [roster.marks[0], roster.marks[1]],
      periods: { [ID]: { month: "2026-12", half: 0 } },
    });
    expect(readRoster({ submitters: [] })).toBeNull();
  });

  it("is taken from the Hub only, never from the sibling app", async () => {
    const fetchImpl = vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => ({ submitters: [], ...(url.includes("sibling") ? { roster } : {}) }) }));
    expect((await fetchRemoteSubmitters("2026-09-30", ENV, fetchImpl)).roster).toBeNull();
  });
});
