import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FakeOpsState } from "@/lib/ops/test-support";

/**
 * GET /api/forms/follow-up/cron — owner, 29 Nov 2026: "make sure we see problem first before manager see it". A run
 * that could not ring a manager due a Corrective Action follow-up rings the OWNER's bell (OPS_ALERT_EMAILS only), and
 * a run that threw does too. Invented addresses only.
 */
const ops = vi.hoisted(() => ({ accounts: [], bells: [], clock: null, failInsert: false }) as FakeOpsState);
vi.mock("@/lib/ops/alerts-store", async (original) => ({
  ...(await original<typeof import("@/lib/ops/alerts-store")>()),
  opsAlertStore: (await import("@/lib/ops/test-support")).fakeOpsStore(ops),
}));
const run = vi.hoisted(() => ({ next: null as unknown }));
vi.mock("@/lib/forms/follow-up-notices", () => ({
  runFollowUpNotices: async () => {
    if (run.next instanceof Error) throw run.next;
    return run.next;
  },
}));

const { freshOpsState } = await import("@/lib/ops/test-support");
const { GET } = await import("./route");

const SECRET = "cron-secret-for-tests-0123456789abcdef";
const ENV_KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY", "CRON_SECRET", "OPS_ALERT_EMAILS"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const request = () => new Request("https://ask-sunny.test/api/forms/follow-up/cron", { headers: { authorization: `Bearer ${SECRET}` } });
const outcome = (over: Record<string, number> = {}) => ({ today: "2026-11-29", due: 3, overdue: 0, alreadySent: 0, noRecipient: 0, ...over });

beforeEach(() => {
  Object.assign(ops, freshOpsState());
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_test", CRON_SECRET: SECRET, OPS_ALERT_EMAILS: "ops.owner@example.test" });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe("the daily follow-up notices route tells the owner first", () => {
  it("a run that rang every manager rings no ops bell", async () => {
    run.next = outcome();
    expect((await GET(request())).status).toBe(200);
    expect(ops.bells).toEqual([]);
  });

  it("a manager who could not be read rings the owner's bell, and only the owner's", async () => {
    run.next = outcome({ readFailed: 2 });
    expect((await GET(request())).status).toBe(200);
    expect(ops.bells.map((bell) => bell.recipientEmail)).toEqual(["ops.owner@example.test"]);
    expect(ops.bells[0].body).toContain("2 whose manager could not be read. (form_follow_up_notices_missed)");
  });

  it("a form with no one to tell rings the owner's bell", async () => {
    run.next = outcome({ noRecipient: 1 });
    await GET(request());
    expect(ops.bells[0].body).toContain("1 with no one to tell");
  });

  it("a run that threw rings the owner's bell and still fails", async () => {
    run.next = new RangeError("send record for someone@example.test");
    await expect(GET(request())).rejects.toThrow(RangeError);
    expect(ops.bells[0].body).toContain("form_follow_up_notices stopped with an unhandled RangeError. It answered 500 and did nothing more this run. (cron_job_threw)");
    expect(ops.bells[0].body).not.toContain("someone@example.test");
  });
});
