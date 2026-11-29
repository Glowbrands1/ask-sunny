import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FakeOpsState } from "@/lib/ops/test-support";

/**
 * The cron's answer no longer comes only from the directory sync (owner, 29 Nov 2026; audit of 28 Nov: "The cron
 * returned HTTP 200 (... uses the directory sync's status only). No line was logged."). When the apply step aborts,
 * fails or half-fails, or its settings were refused so the mode fell back to off, the response says
 * `accessApplyOk: false` and answers 500, and a refused setting is an ops alert. Invented addresses only.
 */
const SECRET = "cron-secret-for-tests-0123456789abcdef";
const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_SECRET_KEY: "sb_secret_test",
  CRON_SECRET: SECRET,
  WOVEN_SYNC_ENABLED: "true",
  WOVEN_SYNC_SCHEDULE_ENABLED: "true",
  WOVEN_SUBSCRIPTION_KEY: "k",
  WOVEN_USERNAME: "u",
  WOVEN_PASSWORD: "p",
};
const state = vi.hoisted(() => ({ lifecycle: { status: "off" } as Record<string, unknown>, lifecycleCalls: 0 }));
const ops = vi.hoisted(() => ({ accounts: [], bells: [], clock: null, failInsert: false }) as FakeOpsState);

vi.mock("@/lib/employees/woven/sync", async (original) => ({
  ...(await original<typeof import("@/lib/employees/woven/sync")>()),
  runWovenEmployeeSync: async () => ({ status: "succeeded", runId: "run-1", summary: { employeesReceived: 3 } }),
}));
vi.mock("@/lib/employees/woven/access/apply-run", () => ({
  runAccessLifecycle: async () => {
    state.lifecycleCalls += 1;
    return state.lifecycle;
  },
}));
vi.mock("@/lib/admin/position-sync.server", () => ({ runPositionSync: async () => ({ status: "off" }) }));
vi.mock("@/lib/admin/new-hire-notices.server", () => ({ announceNewHires: async () => ({ status: "off" }) }));
vi.mock("@/lib/ops/alerts-store", async (original) => ({
  ...(await original<typeof import("@/lib/ops/alerts-store")>()),
  opsAlertStore: (await import("@/lib/ops/test-support")).fakeOpsStore(ops),
}));

const { GET } = await import("./route");
const { freshOpsState, opsAlertLines } = await import("@/lib/ops/test-support");

const request = () => new Request("https://app.example.test/api/employees/woven/cron", { headers: { authorization: `Bearer ${SECRET}` } });
const KEYS = [...Object.keys(ENV), "WOVEN_ACCESS_MODE", "WOVEN_ACCESS_APPLY_ACTIONS", "OPS_ALERT_EMAILS"];
let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  Object.assign(process.env, ENV, { OPS_ALERT_EMAILS: "ops.owner@example.test" });
  Object.assign(ops, freshOpsState());
  state.lifecycle = { status: "off" };
  state.lifecycleCalls = 0;
  errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  errors.mockRestore();
  for (const key of KEYS) delete process.env[key];
});

describe("the Woven cron reports the apply step", () => {
  it("an aborted apply run: the sync succeeded, but accessApplyOk is false and the answer is 500", async () => {
    Object.assign(process.env, { WOVEN_ACCESS_MODE: "apply", WOVEN_ACCESS_APPLY_ACTIONS: "DISABLE_TERMINATED" });
    state.lifecycle = { status: "aborted", accessRunId: "a-1", guardCodes: ["terminations_exceed_threshold"] };
    const response = await GET(request());
    const body = await response.json();
    expect(response.status).toBe(500);
    expect(body).toMatchObject({ status: "succeeded", accessApplyOk: false, accessLifecycle: { status: "aborted" } });
  });

  it("a completed run with a failed step is not ok either", async () => {
    Object.assign(process.env, { WOVEN_ACCESS_MODE: "apply", WOVEN_ACCESS_APPLY_ACTIONS: "DISABLE_TERMINATED" });
    const tally = { applied: {}, failed: { DISABLE_TERMINATED: 1 }, skipped: 0 };
    state.lifecycle = { status: "completed", accessRunId: "a-1", tally, failures: { "DISABLE_TERMINATED:revocation_not_recorded": 1 } };
    const response = await GET(request());
    expect(response.status).toBe(500);
    expect((await response.json()).accessApplyOk).toBe(false);
  });

  it("a clean apply run is ok: 200, accessApplyOk true", async () => {
    Object.assign(process.env, { WOVEN_ACCESS_MODE: "apply", WOVEN_ACCESS_APPLY_ACTIONS: "DISABLE_TERMINATED" });
    state.lifecycle = { status: "completed", accessRunId: "a-1", tally: { applied: { DISABLE_TERMINATED: 1 }, failed: {}, skipped: 0 }, failures: {} };
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect((await response.json()).accessApplyOk).toBe(true);
    expect(opsAlertLines(errors.mock.calls)).toEqual([]);
  });

  it("an unknown WOVEN_ACCESS_APPLY_ACTIONS value: the mode is off, and that is said, logged and rung to the owner only", async () => {
    Object.assign(process.env, { WOVEN_ACCESS_MODE: "apply", WOVEN_ACCESS_APPLY_ACTIONS: "DISABLE_TERMINATED,DISABLE_TERMINATD" });
    const response = await GET(request());
    const body = await response.json();
    expect(response.status).toBe(500);
    expect(body.accessApplyOk).toBe(false);
    expect(body.accessConfigProblem).toContain("DISABLE_TERMINATD");
    // The refused setting turned the mode off, so nothing was applied.
    expect(state.lifecycleCalls).toBe(0);
    expect(opsAlertLines(errors.mock.calls).map((l) => l.kind)).toEqual(["woven_access_misconfigured"]);
    expect(ops.bells.map((b) => b.recipientEmail)).toEqual(["ops.owner@example.test"]);

    // The twice-daily cron does not ring it twice.
    await GET(request());
    expect(ops.bells).toHaveLength(1);
  });

  it("mode off, as configured: unchanged, no apply field, 200", async () => {
    const response = await GET(request());
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).not.toHaveProperty("accessApplyOk");
    expect(body).not.toHaveProperty("accessConfigProblem");
    expect(opsAlertLines(errors.mock.calls)).toEqual([]);
  });
});
