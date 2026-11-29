import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FakeOpsState } from "@/lib/ops/test-support";

import { MemoryKnowledgeSink, MemoryKnowledgeSyncStore } from "../memory-store";
import type { WovenKnowledgeConfig } from "./config";
import { WovenKnowledgeConnector } from "./connector";
import { WovenTeamClient } from "./http";
import { COMPANY, FakeWoven, PASSWORD, USERNAME, noSleep } from "./test-support";

/**
 * Audit, 28 Nov 2026: "the Woven knowledge sync has not read five content types for 10 days ... Each run still ends
 * `succeeded_with_warnings`, so nothing alerts." Owner, 29 Nov 2026: failures go ONLY to the owner. A scheduled run
 * that could not read a content type's list now logs an ops alert and rings OPS_ALERT_EMAILS' bell, once a day.
 */
const ops = vi.hoisted(() => ({ accounts: [], bells: [], clock: null, failInsert: false }) as FakeOpsState);
vi.mock("@/lib/ops/alerts-store", async (original) => ({
  ...(await original<typeof import("@/lib/ops/alerts-store")>()),
  opsAlertStore: (await import("@/lib/ops/test-support")).fakeOpsStore(ops),
}));

const { runScheduledWovenKnowledgeTick, runWovenKnowledgeSync } = await import("./sync");
const { freshOpsState, opsAlertLines } = await import("@/lib/ops/test-support");
const { OPS_ALERT_EMAILS_ENV } = await import("@/lib/ops/alerts");

const CONFIG: WovenKnowledgeConfig = {
  enabled: true,
  baseUrl: "https://app.woven.team",
  company: COMPANY,
  credentials: { username: USERNAME, password: PASSWORD },
  missingCredentials: [],
  problems: [],
  previewTestModeAllowed: false,
};

class Harness {
  readonly fake = new FakeWoven();
  readonly store: MemoryKnowledgeSyncStore;
  readonly sink = new MemoryKnowledgeSink();
  clock = new Date("2026-11-19T09:40:00Z");

  constructor() {
    this.store = new MemoryKnowledgeSyncStore({ now: () => this.clock });
  }

  overrides() {
    const connector = new WovenKnowledgeConnector({
      client: new WovenTeamClient({ baseUrl: CONFIG.baseUrl, fetch: this.fake.fetch, sleep: noSleep, transport: { minIntervalMs: 0, baseBackoffMs: 0 } }),
      credentials: CONFIG.credentials!,
      company: COMPANY,
    });
    return { config: CONFIG, store: this.store, sink: this.sink, connector, now: () => this.clock };
  }

  /** The setup flow (preview, initial sync), automatic sync on, then 7 days later at the 09:40 UTC slot. */
  async dueForWeeklySync() {
    for (const mode of ["preview", "sync"] as const) {
      const outcome = await runWovenKnowledgeSync({ mode, trigger: "manual", requestedBy: "admin:test" }, this.overrides());
      expect(outcome.status).toMatch(/^succeeded/);
    }
    await this.store.saveSettings({ ...this.store.settings, autoSyncEnabled: true });
    this.clock = new Date(this.clock.getTime() + 7 * 86_400_000);
  }

  /** The next day's 09:40 slot (and a minute, so it is more than 24 hours after the last bell). */
  nextDay() {
    this.clock = new Date(this.clock.getTime() + 86_400_000 + 60_000);
    ops.clock = this.clock.toISOString();
  }
}

let errors: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  Object.assign(ops, freshOpsState());
  process.env[OPS_ALERT_EMAILS_ENV] = "ops.owner@example.test";
  errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  errors.mockRestore();
  delete process.env[OPS_ALERT_EMAILS_ENV];
});

const LISTS_UNREAD =
  "The scheduled Woven knowledge sync could not read Woven's list of: handbook, policy. Those items were left as they were, " +
  "so anything new or changed of those types is not in the chat's answers.";

describe("the scheduled Woven knowledge sync tells the owner when a list could not be read", () => {
  it("succeeded_with_warnings with unread lists: one log line, one bell for the owner only", async () => {
    const h = new Harness();
    await h.dueForWeeklySync();
    ops.clock = h.clock.toISOString();
    h.fake.failures.set("/Policy", 500);
    h.fake.failures.set("/KnowledgeCenter/_Handbooks_List_ForDataTable", 500);

    const outcome = await runScheduledWovenKnowledgeTick(h.overrides());
    expect(outcome.status).toBe("succeeded_with_warnings");
    expect(opsAlertLines(errors.mock.calls)).toEqual([{ event: "ops.alert", kind: "woven_knowledge_sync_lists_unread", detail: LISTS_UNREAD }]);
    expect(ops.bells).toHaveLength(1);
    expect(ops.bells[0]).toMatchObject({ recipientEmail: "ops.owner@example.test", kind: "ops_alert", href: "/admin/integrations/woven-knowledge" });
  });

  it("the same failure on the next day's runs rings at most once a day", async () => {
    const h = new Harness();
    await h.dueForWeeklySync();
    ops.clock = h.clock.toISOString();
    h.fake.failures.set("/Policy", 500);
    await runScheduledWovenKnowledgeTick(h.overrides());
    expect(ops.bells).toHaveLength(1);

    // A scan with a failed list is not complete, so the schedule tries again the next day: a new day, a new bell.
    h.nextDay();
    expect((await runScheduledWovenKnowledgeTick(h.overrides())).status).toBe("succeeded_with_warnings");
    expect(ops.bells).toHaveLength(2);
    // ...but a second run within the same 24 hours does not ring again, though it is logged.
    h.clock = new Date(h.clock.getTime() + 60 * 60_000);
    await runWovenKnowledgeSync({ mode: "sync", trigger: "schedule", requestedBy: "schedule" }, h.overrides()).then(async (o) => {
      const { knowledgeRunAlert } = await import("../run-alerts");
      const { notifyOps } = await import("@/lib/ops/alerts");
      await notifyOps(knowledgeRunAlert(o)!, h.clock);
    });
    expect(ops.bells).toHaveLength(2);
    expect(opsAlertLines(errors.mock.calls)).toHaveLength(3);
  });

  it("with OPS_ALERT_EMAILS unset it is logged and rings nobody", async () => {
    delete process.env[OPS_ALERT_EMAILS_ENV];
    const h = new Harness();
    await h.dueForWeeklySync();
    h.fake.failures.set("/Policy", 500);
    await runScheduledWovenKnowledgeTick(h.overrides());
    expect(opsAlertLines(errors.mock.calls)).toHaveLength(1);
    expect(ops.bells).toEqual([]);
  });

  it("a clean scheduled run is unchanged: no log line, no bell", async () => {
    const h = new Harness();
    await h.dueForWeeklySync();
    expect((await runScheduledWovenKnowledgeTick(h.overrides())).status).toBe("succeeded");
    expect(opsAlertLines(errors.mock.calls)).toEqual([]);
    expect(ops.bells).toEqual([]);
  });

  it("a scheduled run that could read no list at all failed, and is reported as failed", async () => {
    const h = new Harness();
    await h.dueForWeeklySync();
    for (const path of [
      "/Policy",
      "/KnowledgeCenter/_Handbooks_List_ForDataTable",
      "/KnowledgeCenter/_Search_Procedures",
      "/FileLibrary/_FileLibrary_Management_List_ForDataTable",
      "/KnowledgeElement/_KnowledgeElement_List_ForDataTable",
      "/Course/_Course_List_ForDataTable",
    ]) {
      h.fake.failures.set(path, 500);
    }
    const outcome = await runScheduledWovenKnowledgeTick(h.overrides());
    expect(outcome.status).toBe("failed");
    expect(opsAlertLines(errors.mock.calls).map((l) => l.kind)).toEqual(["woven_knowledge_sync_failed"]);
    expect(ops.bells.map((b) => b.recipientEmail)).toEqual(["ops.owner@example.test"]);
  });
});
