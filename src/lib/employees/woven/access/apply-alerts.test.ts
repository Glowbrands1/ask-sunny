import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FakeOpsState } from "@/lib/ops/test-support";

import type { ApplyDeps } from "./apply";
import { buildAccessPlan, type AccessPlan } from "./build";
import type { DirectoryRunFacts } from "./guards";
import type { PlannerAccount, PlannerEmployee, PlannerInput } from "./types";

/**
 * THE WOVEN ACCESS APPLY RUN NEVER FAILS SILENTLY (owner, 29 Nov 2026). Audit, 28 Nov 2026: an aborted run (e.g. the
 * termination cap of 3), a disable step that failed (`revocation_not_recorded`) and a run record that could not be
 * closed were "visible nowhere": no log, no bell, and the cron answered 200. Each is now an ops alert: a log line
 * always, and a bell for OPS_ALERT_EMAILS only, at most once a day. Invented people and addresses only.
 */
const ops = vi.hoisted(() => ({ accounts: [], bells: [], clock: null, failInsert: false }) as FakeOpsState);
vi.mock("@/lib/ops/alerts-store", async (original) => ({
  ...(await original<typeof import("@/lib/ops/alerts-store")>()),
  opsAlertStore: (await import("@/lib/ops/test-support")).fakeOpsStore(ops),
}));
// The real notices module is used through `notifyDisabled` only, which these fakes replace.
vi.mock("@/lib/admin/disable-notices", () => ({ notifyAdminsOfDisabled: async () => undefined }));

const { runAccessLifecycle } = await import("./apply-run");
const { freshOpsState, opsAlertLines } = await import("@/lib/ops/test-support");
const { OPS_ALERT_EMAILS_ENV } = await import("@/lib/ops/alerts");

const NOW = new Date("2026-11-29T11:17:00Z");
const positions: PlannerInput["positions"] = [{ wovenPositionId: "P-SD", status: "mapped", isConfirmed: true, role: "salon_director", scopeLevel: "salon" }];
const locations: PlannerInput["locations"] = [{ wovenLocationId: "L-1", status: "mapped", salonNumber: "0101", name: "Invented Plaza" }];
const employee = (id: string, over: Partial<PlannerEmployee> = {}): PlannerEmployee => ({
  externalEmployeeId: id,
  name: `Person ${id}`,
  emailAddress: `${id.toLowerCase()}@example.test`,
  employmentStatus: "active",
  missingSyncCount: 0,
  positionId: "P-SD",
  positionName: "Salon Director",
  primaryWovenLocationId: "L-1",
  primaryLocationName: "Invented Plaza",
  additionalLocationNames: [],
  issues: [],
  terminationDate: null,
  lastSyncedAt: "2026-11-29T11:17:50Z",
  ...over,
});
const linked = (n: number, id: string): PlannerAccount => ({
  appUserId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  email: `${id.toLowerCase()}@example.test`,
  displayName: `Account ${n}`,
  role: "salon_director",
  status: "active",
  scopeLevel: "salon",
  primaryAreaId: "loc-0101",
  alsoCoversAreaIds: [],
  management: "woven_linked",
  linkedExternalEmployeeId: id,
  linkMethod: null,
  managedStatus: true,
  managedLocation: false,
  managedRole: false,
  terminatedAt: null,
  accessRevokedAt: null,
  override: null,
  invite: null,
});
const runs: DirectoryRunFacts[] = [
  { status: "succeeded", finishedAt: "2026-11-29T11:16:30Z", employeesActive: 150, issueCounts: {} },
  { status: "succeeded", finishedAt: "2026-11-28T23:18:30Z", employeesActive: 150, issueCounts: {} },
];
const planOf = (terminatedIds: string[]): AccessPlan => {
  const gone = terminatedIds.map((id) => employee(id, { employmentStatus: "terminated" }));
  const everyone = [...gone, employee("A1")];
  return buildAccessPlan(
    { employees: everyone, positions, locations, accounts: everyone.map((e, i) => linked(i + 1, e.externalEmployeeId)) },
    { runs, mappingBaseline: null, directoryRunId: "11111111-1111-4111-8111-111111111111", now: NOW },
  );
};

type Rpc = (args: Record<string, unknown>) => { data: unknown; error: { message?: string; code?: string } | null };
function fakes(plan: AccessPlan, rpc: Record<string, Rpc> = {}): () => ApplyDeps {
  const handlers: Record<string, Rpc> = {
    employee_access_begin_apply_run: () => ({ data: "run-1", error: null }),
    employee_access_finish_apply_run: () => ({ data: null, error: null }),
    employee_access_record_apply_actions: () => ({ data: 1, error: null }),
    employee_access_disable_terminated: () => ({ data: "disabled", error: null }),
    employee_access_record_revocation: () => ({ data: null, error: null }),
    ...rpc,
  };
  return () => ({
    loadPlan: async () => plan,
    rpc: (fn, args) => Promise.resolve(handlers[fn]!(args)),
    auth: {} as ApplyDeps["auth"],
    revokeAuthAccess: async () => ({ ok: true, failed: [] }),
    notifyDisabled: async () => undefined,
  });
}

const ENV = { WOVEN_ACCESS_MODE: "apply", WOVEN_ACCESS_APPLY_ACTIONS: "DISABLE_TERMINATED" };
let errors: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  Object.assign(ops, freshOpsState());
  ops.clock = NOW.toISOString();
  Object.assign(process.env, ENV, { [OPS_ALERT_EMAILS_ENV]: "ops.owner@example.test" });
  errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  errors.mockRestore();
  for (const key of [...Object.keys(ENV), OPS_ALERT_EMAILS_ENV]) delete process.env[key];
});

const run = (deps: () => ApplyDeps, at: Date = NOW) => runAccessLifecycle("cron", null, at, deps);
const kinds = () => opsAlertLines(errors.mock.calls).map((line) => line.kind);

describe("the Woven access apply run tells the owner when it fails", () => {
  it("a run aborted by the termination cap: a log line and one bell, for the owner only", async () => {
    const outcome = await run(fakes(planOf(["T1", "T2", "T3", "T4"])));
    expect(outcome).toMatchObject({ status: "aborted", guardCodes: expect.arrayContaining(["terminations_exceed_threshold"]) });
    expect(kinds()).toEqual(["woven_access_apply_aborted"]);
    expect(opsAlertLines(errors.mock.calls)[0]!.detail).toContain("terminations_exceed_threshold");
    expect(ops.bells.map((b) => b.recipientEmail)).toEqual(["ops.owner@example.test"]);
    // Codes and counts only: nobody's name or address is in the alert.
    expect(JSON.stringify(ops.bells)).not.toMatch(/Person T|t1@example/);
  });

  it("a disable whose revocation could not be recorded (revocation_not_recorded) is a step failure", async () => {
    const outcome = await run(fakes(planOf(["T1"]), { employee_access_record_revocation: () => ({ data: null, error: { message: "guard" } }) }));
    expect(outcome).toMatchObject({ status: "completed", failures: { "DISABLE_TERMINATED:revocation_not_recorded": 1 } });
    expect(opsAlertLines(errors.mock.calls)).toEqual([
      {
        event: "ops.alert",
        kind: "woven_access_apply_step_failed",
        detail: "The Woven access apply run finished, but these steps failed: DISABLE_TERMINATED:revocation_not_recorded x1.",
      },
    ]);
    expect(ops.bells).toHaveLength(1);
  });

  it("a run record that could not be closed (finish_apply_run's error) is reported, not ignored", async () => {
    const outcome = await run(fakes(planOf(["T1"]), { employee_access_finish_apply_run: () => ({ data: null, error: { message: "no_data_found" } }) }));
    expect(outcome).toMatchObject({ status: "completed", closeFailed: true });
    expect(kinds()).toEqual(["woven_access_apply_not_closed"]);
  });

  it("the same failure on the next run 12 hours later rings no second bell; a day later it rings again", async () => {
    const deps = fakes(planOf(["T1", "T2", "T3", "T4"]));
    await run(deps);
    await run(deps, new Date(NOW.getTime() + 12 * 3600_000));
    expect(ops.bells).toHaveLength(1);
    expect(kinds()).toHaveLength(2);
    ops.clock = new Date(NOW.getTime() + 25 * 3600_000).toISOString();
    await run(deps, new Date(NOW.getTime() + 25 * 3600_000));
    expect(ops.bells).toHaveLength(2);
  });

  it("with OPS_ALERT_EMAILS unset, a failure is logged and rings no bell, not even the administrators'", async () => {
    delete process.env[OPS_ALERT_EMAILS_ENV];
    await run(fakes(planOf(["T1", "T2", "T3", "T4"])));
    expect(kinds()).toEqual(["woven_access_apply_aborted"]);
    expect(ops.bells).toEqual([]);
  });

  it("a clean run is unchanged: completed, nothing failed, no log line, no bell", async () => {
    const outcome = await run(fakes(planOf(["T1"])));
    expect(outcome).toMatchObject({ status: "completed", tally: { applied: { DISABLE_TERMINATED: 1 }, failed: {} }, failures: {} });
    expect(outcome).not.toHaveProperty("closeFailed");
    expect(kinds()).toEqual([]);
    expect(ops.bells).toEqual([]);
  });

  it("a late failure after a disable still hands that disable to the administrators' notice", async () => {
    const notified: unknown[] = [];
    const base = fakes(planOf(["T1"]), {
      // The sign-in is already turned off when the record of it cannot be saved.
      employee_access_record_apply_actions: () => ({ data: null, error: { message: "timeout" } }),
    });
    const outcome = await run(() => ({ ...base(), notifyDisabled: async (people) => void notified.push(...people) }));
    expect(outcome).toMatchObject({ status: "failed", code: "apply_interrupted" });
    expect(notified).toHaveLength(1);
    expect(kinds()).toEqual(["woven_access_apply_failed"]);
  });
});
