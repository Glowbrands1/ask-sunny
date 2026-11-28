import { describe, expect, it, vi } from "vitest";

import { applyAccessLifecycle, refusalCode, type ApplyDeps } from "./apply";
import { buildAccessPlan, type AccessPlan } from "./build";
import type { WovenAccessConfig } from "./config";
import type { DirectoryRunFacts } from "./guards";
import type { PlannerAccount, PlannerEmployee, PlannerInput } from "./types";

/**
 * ============================================================================
 * THE APPLY ENGINE, WITH FAKE SERVICES
 * ============================================================================
 *
 * Every effect goes through `ApplyDeps`, so these tests see exactly what the
 * engine asks Supabase Auth and the database to do — and what it never asks.
 * The same engine runs against the real services in
 * `lifecycle.local-stack.test.ts`.
 */

const NOW = new Date("2026-10-06T12:00:00Z");
const positions: PlannerInput["positions"] = [
  { wovenPositionId: "P-SD", status: "mapped", isConfirmed: true, role: "salon_director", scopeLevel: "salon" },
  { wovenPositionId: "P-ASD", status: "mapped", isConfirmed: true, role: "assistant_salon_director", scopeLevel: "salon" },
];
const locations: PlannerInput["locations"] = [
  { wovenLocationId: "L-GI", status: "mapped", salonNumber: "0307", name: "NE Grand Island" },
  { wovenLocationId: "L-LIB", status: "mapped", salonNumber: "0394", name: "KC Liberty" },
];
const employee = (id: string, over: Partial<PlannerEmployee> = {}): PlannerEmployee => ({
  externalEmployeeId: id,
  name: `Person ${id}`,
  emailAddress: `${id.toLowerCase()}@gmail.com`,
  employmentStatus: "active",
  missingSyncCount: 0,
  positionId: "P-SD",
  positionName: "Salon Director",
  primaryWovenLocationId: "L-GI",
  primaryLocationName: "NE Grand Island",
  additionalLocationNames: [],
  issues: [],
  terminationDate: null,
  lastSyncedAt: "2026-10-06T11:17:50Z",
  ...over,
});
const account = (n: number, over: Partial<PlannerAccount> = {}): PlannerAccount => ({
  appUserId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  email: `a${n}@gmail.com`,
  displayName: `Account ${n}`,
  role: "salon_director",
  status: "active",
  scopeLevel: "salon",
  primaryAreaId: "loc-0307",
  alsoCoversAreaIds: [],
  management: null,
  linkedExternalEmployeeId: null,
  linkMethod: null,
  managedStatus: false,
  managedLocation: false,
  managedRole: false,
  terminatedAt: null,
  accessRevokedAt: null,
  override: null,
  invite: null,
  ...over,
});
const healthyRuns: DirectoryRunFacts[] = [
  { status: "succeeded", finishedAt: "2026-10-06T11:18:30Z", employeesActive: 150, issueCounts: {} },
  { status: "succeeded", finishedAt: "2026-10-05T11:18:30Z", employeesActive: 150, issueCounts: {} },
];
const planOfAll = (employees: PlannerEmployee[], accounts: PlannerAccount[] = [], runs = healthyRuns): AccessPlan =>
  buildAccessPlan({ employees, positions, locations, accounts }, { runs, mappingBaseline: null, directoryRunId: "11111111-1111-4111-8111-111111111111", now: NOW });

const planOf = planOfAll;

const config = (over: Partial<WovenAccessConfig> = {}): WovenAccessConfig => ({
  mode: "apply",
  applyActions: ["CREATE_USER", "SEND_INVITE", "LINK_EXISTING", "DISABLE_TERMINATED"],
  employeeAllowlist: null,
  problem: null,
  ...over,
});
const REDIRECT = "https://ask-sunny.example/auth/accept";

/** A recording fake of every service the engine uses. */
function fakes(plan: AccessPlan, over: { rpc?: Record<string, (args: Record<string, unknown>) => { data: unknown; error: { message?: string; code?: string } | null }> } & Partial<Omit<ApplyDeps, "rpc">> = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const recorded: Record<string, unknown>[] = [];
  const rpcHandlers: Record<string, (args: Record<string, unknown>) => { data: unknown; error: { message?: string; code?: string } | null }> = {
    employee_access_begin_apply_run: () => ({ data: "run-1", error: null }),
    employee_access_finish_apply_run: () => ({ data: null, error: null }),
    employee_access_record_apply_actions: (args) => {
      recorded.push(...(args.p_actions as Record<string, unknown>[]));
      return { data: 1, error: null };
    },
    employee_access_auth_user_by_email: () => ({ data: [], error: null }),
    employee_access_provision_account: () => ({ data: "created", error: null }),
    employee_access_record_invite: () => ({ data: true, error: null }),
    employee_access_link_existing: () => ({ data: "linked", error: null }),
    employee_access_disable_terminated: () => ({ data: "disabled", error: null }),
    employee_access_record_revocation: () => ({ data: null, error: null }),
    ...over.rpc,
  };
  const defaults = {
    createUser: vi.fn(async (attributes: unknown) => ({ data: { user: { id: "aaaaaaaa-0000-4000-8000-000000000001" } }, error: null, attributes })),
    inviteUserByEmail: vi.fn(async () => ({ data: {}, error: null })),
    getUserById: vi.fn(async () => ({ data: { user: { email_confirmed_at: null, banned_until: null } }, error: null })),
  };
  /* Overrides are vi.fn() too; typed as the defaults so `.mock` stays visible to the tests. */
  const auth = { ...defaults, ...(over.auth as object) } as typeof defaults;
  const deps: ApplyDeps = {
    loadPlan: over.loadPlan ?? (async () => plan),
    rpc: (fn, args) => {
      calls.push({ fn, args });
      const handler = rpcHandlers[fn];
      if (!handler) throw new Error(`unexpected rpc ${fn}`);
      return Promise.resolve(handler(args));
    },
    auth: auth as unknown as ApplyDeps["auth"],
    revokeAuthAccess: over.revokeAuthAccess ?? vi.fn(async () => ({ ok: true, failed: [] })),
  };
  const fnsCalled = () => calls.map((c) => c.fn);
  const callOf = (fn: string) => calls.find((c) => c.fn === fn)?.args;
  return { deps, auth, calls, recorded, fnsCalled, callOf };
}

const run = (f: ReturnType<typeof fakes>, over: Partial<WovenAccessConfig> = {}, redirectTo: string | null = REDIRECT) =>
  applyAccessLifecycle({ requestedBy: "cron", redirectTo, config: config(over), now: NOW }, f.deps);

describe("mode and lock", () => {
  it("does nothing at all unless the mode is apply", async () => {
    const f = fakes(planOf([employee("E1")]));
    expect(await run(f, { mode: "shadow" })).toEqual({ status: "off" });
    expect(await run(f, { mode: "off" })).toEqual({ status: "off" });
    expect(f.calls).toEqual([]);
    expect(f.auth.createUser).not.toHaveBeenCalled();
  });

  it("a second concurrent run is refused at the lock and touches nothing", async () => {
    const f = fakes(planOf([employee("E1")]), {
      rpc: { employee_access_begin_apply_run: () => ({ data: null, error: { message: "employee_access_apply_in_progress", code: "55P03" } }) },
    });
    expect(await run(f)).toEqual({ status: "busy" });
    expect(f.fnsCalled()).toEqual(["employee_access_begin_apply_run"]);
    expect(f.auth.createUser).not.toHaveBeenCalled();
  });
});

describe("guards", () => {
  it.each([
    ["the Woven sync failed", [{ ...healthyRuns[0]!, status: "failed" as const }, ...healthyRuns]],
    ["the directory is stale", [{ ...healthyRuns[0]!, finishedAt: "2026-10-04T00:00:00Z" }, healthyRuns[1]!]],
    ["the terminated-status read failed", [{ ...healthyRuns[0]!, issueCounts: { terminated_status_read_failed_http: 1 } }, healthyRuns[1]!]],
    ["the status enum was unresolved", [{ ...healthyRuns[0]!, issueCounts: { enums_unavailable: 1 } }, healthyRuns[1]!]],
  ])("abort every mutation when %s: recorded as skipped, run aborted", async (_name, runs) => {
    const terminated = employee("E2", { employmentStatus: "terminated" });
    const linked = account(2, { email: "e2@gmail.com", management: "woven_linked", linkedExternalEmployeeId: "E2", managedStatus: true });
    const f = fakes(planOf([employee("E1"), terminated], [linked], runs));
    const outcome = await run(f);
    expect(outcome.status).toBe("aborted");
    expect(f.auth.createUser).not.toHaveBeenCalled();
    expect(f.fnsCalled()).not.toContain("employee_access_disable_terminated");
    expect(f.fnsCalled()).not.toContain("employee_access_provision_account");
    expect(f.recorded.filter((r) => r.is_primary && ["CREATE_USER", "DISABLE_TERMINATED"].includes(String(r.action))).map((r) => r.result_code)).toEqual([
      "guard_blocked",
      "guard_blocked",
    ]);
    expect(f.callOf("employee_access_finish_apply_run")).toMatchObject({ p_status: "aborted" });
  });

  it("terminations above the threshold abort the whole run — nobody is disabled", async () => {
    const employees = ["T1", "T2", "T3", "T4"].map((id) => employee(id, { employmentStatus: "terminated" }));
    const accounts = employees.map((e, i) => account(10 + i, { email: e.emailAddress!, management: "woven_linked", linkedExternalEmployeeId: e.externalEmployeeId, managedStatus: true }));
    const f = fakes(planOf(employees, accounts));
    const outcome = await run(f);
    expect(outcome).toMatchObject({ status: "aborted", guardCodes: expect.arrayContaining(["terminations_exceed_threshold"]) });
    expect(f.deps.revokeAuthAccess).not.toHaveBeenCalled();
  });
});

describe("CREATE_USER + invite", () => {
  it("creates an unconfirmed auth user with NO password, provisions profile + link, and Supabase emails the invitation to the Woven email", async () => {
    const f = fakes(planOf([employee("E1", { emailAddress: "Harper.L@Gmail.com" })]));
    const outcome = await run(f);
    expect(outcome).toMatchObject({ status: "completed", tally: { applied: { CREATE_USER: 1 } } });
    expect(f.auth.createUser).toHaveBeenCalledWith({
      email: "harper.l@gmail.com",
      email_confirm: false,
      app_metadata: { provisioned_by: "woven", external_employee_id: "E1" },
    });
    const created = f.auth.createUser.mock.calls[0]![0] as Record<string, unknown>;
    expect(Object.keys(created)).not.toContain("password");
    expect(f.callOf("employee_access_provision_account")).toMatchObject({
      p_app_user_id: "aaaaaaaa-0000-4000-8000-000000000001",
      p_external_employee_id: "E1",
      p_email: "harper.l@gmail.com",
      p_role: "salon_director",
      p_primary_area_id: "loc-0307",
    });
    expect(f.auth.inviteUserByEmail).toHaveBeenCalledWith("harper.l@gmail.com", { redirectTo: REDIRECT });
    expect(f.callOf("employee_access_record_invite")).toMatchObject({ p_outcome: "sent", p_error_code: null });
    expect(f.recorded.find((r) => r.action === "CREATE_USER")).toMatchObject({ result: "applied", result_code: "created.invite_sent", app_user_id: "aaaaaaaa-0000-4000-8000-000000000001" });
  });

  it("invite failure: the account stays (invited, recoverable), the failure is recorded with a code, and nothing is deleted", async () => {
    const f = fakes(planOf([employee("E1")]), {
      auth: {
        createUser: vi.fn(async () => ({ data: { user: { id: "aaaaaaaa-0000-4000-8000-000000000001" } }, error: null })),
        inviteUserByEmail: vi.fn(async () => ({ data: null, error: { code: "over_email_send_rate_limit", status: 429 } })),
        getUserById: vi.fn(async () => ({ data: { user: { email_confirmed_at: null, banned_until: null } }, error: null })),
      } as never,
    });
    await run(f);
    expect(f.callOf("employee_access_record_invite")).toMatchObject({ p_outcome: "failed", p_error_code: "email_rate_limited" });
    expect(f.recorded.find((r) => r.action === "CREATE_USER")).toMatchObject({ result: "applied", result_code: "created.invite_failed.email_rate_limited" });
  });

  it("the next run retries a failed invitation for a provisioned, still-invited account — and stops after three attempts", async () => {
    const e = employee("E1");
    const provisioned = (attempts: number) =>
      account(1, {
        email: "e1@gmail.com",
        status: "invited",
        management: "woven_linked",
        linkedExternalEmployeeId: "E1",
        linkMethod: "provisioned",
        managedStatus: true,
        invite: { status: "failed", sentAt: null, acceptedAt: null, attempts, error: "email_rate_limited" },
      });
    const retry = fakes(planOf([e], [provisioned(1)]));
    expect(await run(retry)).toMatchObject({ tally: { applied: { INVITE_RETRY: 1 } } });
    expect(retry.auth.inviteUserByEmail).toHaveBeenCalledWith("e1@gmail.com", { redirectTo: REDIRECT });
    expect(retry.auth.createUser).not.toHaveBeenCalled();

    const exhausted = fakes(planOf([e], [provisioned(3)]));
    await run(exhausted);
    expect(exhausted.auth.inviteUserByEmail).not.toHaveBeenCalled();
  });

  it("no site URL for the link → the account is created but no invitation is sent; recorded as redirect_not_configured", async () => {
    const f = fakes(planOf([employee("E1")]));
    await run(f, {}, null);
    expect(f.auth.inviteUserByEmail).not.toHaveBeenCalled();
    expect(f.callOf("employee_access_record_invite")).toMatchObject({ p_outcome: "failed", p_error_code: "redirect_not_configured" });
  });

  it("resumes an interrupted attempt: an unconfirmed auth user created for THIS EmployeeID is reused, never duplicated", async () => {
    const f = fakes(planOf([employee("E1")]), {
      rpc: {
        employee_access_auth_user_by_email: () => ({
          data: [{ id: "bbbbbbbb-0000-4000-8000-000000000002", email_confirmed: false, provisioned_external_employee_id: "E1", has_profile: false, banned: false }],
          error: null,
        }),
      },
    });
    await run(f);
    expect(f.auth.createUser).not.toHaveBeenCalled();
    expect(f.callOf("employee_access_provision_account")).toMatchObject({ p_app_user_id: "bbbbbbbb-0000-4000-8000-000000000002" });
  });

  it("an auth user with that email that this lifecycle did NOT create for this employee → failed, never taken over", async () => {
    const f = fakes(planOf([employee("E1")]), {
      rpc: {
        employee_access_auth_user_by_email: () => ({
          data: [{ id: "cccccccc-0000-4000-8000-000000000003", email_confirmed: true, provisioned_external_employee_id: null, has_profile: false, banned: false }],
          error: null,
        }),
      },
    });
    await run(f);
    expect(f.auth.createUser).not.toHaveBeenCalled();
    expect(f.fnsCalled()).not.toContain("employee_access_provision_account");
    expect(f.recorded.find((r) => r.action === "CREATE_USER")).toMatchObject({ result: "failed", result_code: "auth_user_exists_for_another_identity" });
  });

  it("a concurrent creator wins the email: createUser says email_exists, the engine looks again and resumes that same user", async () => {
    let lookups = 0;
    const f = fakes(planOf([employee("E1")]), {
      rpc: {
        employee_access_auth_user_by_email: () => {
          lookups += 1;
          return lookups === 1
            ? { data: [], error: null }
            : { data: [{ id: "dddddddd-0000-4000-8000-000000000004", email_confirmed: false, provisioned_external_employee_id: "E1", has_profile: true, banned: false }], error: null };
        },
        employee_access_provision_account: () => ({ data: "already_provisioned", error: null }),
      },
      auth: {
        createUser: vi.fn(async () => ({ data: { user: null }, error: { code: "email_exists", status: 422 } })),
        inviteUserByEmail: vi.fn(async () => ({ data: {}, error: null })),
        getUserById: vi.fn(async () => ({ data: { user: { email_confirmed_at: null, banned_until: null } }, error: null })),
      } as never,
    });
    await run(f);
    expect(f.recorded.find((r) => r.action === "CREATE_USER")).toMatchObject({ result: "applied", result_code: "resumed.invite_sent" });
  });

  it("the database's re-check refuses (e.g. a status conflict appeared since the plan) → failed with its code; nothing created in app_users", async () => {
    const f = fakes(planOf([employee("E1")]), {
      rpc: { employee_access_provision_account: () => ({ data: null, error: { message: "provision_status_conflict" } }) },
    });
    await run(f);
    expect(f.recorded.find((r) => r.action === "CREATE_USER")).toMatchObject({ result: "failed", result_code: "provision_status_conflict" });
    expect(f.auth.inviteUserByEmail).not.toHaveBeenCalled();
  });
});

describe("SEND_INVITE is its own switch", () => {
  it("CREATE_USER without SEND_INVITE creates the account and emails nothing — no attempt is recorded", async () => {
    const f = fakes(planOf([employee("E1")]));
    await run(f, { applyActions: ["CREATE_USER"] });
    expect(f.auth.createUser).toHaveBeenCalledTimes(1);
    expect(f.fnsCalled()).toContain("employee_access_provision_account");
    expect(f.auth.inviteUserByEmail).not.toHaveBeenCalled();
    expect(f.fnsCalled()).not.toContain("employee_access_record_invite");
    expect(f.recorded.find((r) => r.action === "CREATE_USER")).toMatchObject({ result: "applied", result_code: "created.invite_not_sent" });
  });

  it("turning SEND_INVITE on later invites the waiting account (status not_sent) — and only then", async () => {
    const waiting = account(1, {
      email: "e1@gmail.com",
      status: "invited",
      management: "woven_linked",
      linkedExternalEmployeeId: "E1",
      linkMethod: "provisioned",
      managedStatus: true,
      invite: { status: "not_sent", sentAt: null, acceptedAt: null, attempts: 0, error: null },
    });
    const off = fakes(planOf([employee("E1")], [waiting]));
    await run(off, { applyActions: ["CREATE_USER"] });
    expect(off.auth.inviteUserByEmail).not.toHaveBeenCalled();
    const on = fakes(planOf([employee("E1")], [waiting]));
    await run(on, { applyActions: ["SEND_INVITE"] });
    expect(on.auth.inviteUserByEmail).toHaveBeenCalledWith("e1@gmail.com", { redirectTo: REDIRECT });
  });
});

describe("LINK_EXISTING", () => {
  it("stores the link through the database function, for the planner's candidate account only", async () => {
    const a = account(1, { email: "e1@gmail.com" });
    const f = fakes(planOf([employee("E1")], [a]));
    await run(f);
    expect(f.callOf("employee_access_link_existing")).toMatchObject({ p_app_user_id: a.appUserId, p_external_employee_id: "E1" });
    expect(f.auth.createUser).not.toHaveBeenCalled();
    expect(f.recorded.find((r) => r.action === "LINK_EXISTING")).toMatchObject({ result: "applied", result_code: "linked" });
  });
});

describe("DISABLE_TERMINATED", () => {
  const terminated = employee("E9", { employmentStatus: "terminated" });
  const linked = account(9, { email: "e9@gmail.com", management: "woven_linked", linkedExternalEmployeeId: "E9", managedStatus: true });
  /* An active, in-sync colleague: a directory with nobody active trips the zero_active_employees guard. */
  const steady = employee("E8");
  const steadyAccount = account(8, { email: "e8@gmail.com", management: "woven_linked", linkedExternalEmployeeId: "E8", managedStatus: true });
  const planOf = (employees: PlannerEmployee[], accounts: PlannerAccount[]) => planOfAll([...employees, steady], [...accounts, steadyAccount]);

  it("disables the profile (database re-checks Terminated), then bans + revokes sessions, then records it", async () => {
    const f = fakes(planOf([terminated], [linked]));
    await run(f);
    expect(f.fnsCalled().filter((x) => x.startsWith("employee_access_disable") || x.startsWith("employee_access_record_revocation"))).toEqual([
      "employee_access_disable_terminated",
      "employee_access_record_revocation",
    ]);
    expect(f.deps.revokeAuthAccess).toHaveBeenCalledWith(linked.appUserId);
    expect(f.callOf("employee_access_record_revocation")).toMatchObject({ p_ok: true, p_detail: "auth_ban,sessions_revoked" });
    expect(f.recorded.find((r) => r.action === "DISABLE_TERMINATED")).toMatchObject({ result: "applied", result_code: "disabled.auth_revoked" });
  });

  it("a partial auth revocation is recorded as failed and incomplete — the next run completes it", async () => {
    const f = fakes(planOf([terminated], [linked]), { revokeAuthAccess: vi.fn(async () => ({ ok: false, failed: ["sessions"] })) });
    await run(f);
    expect(f.callOf("employee_access_record_revocation")).toMatchObject({ p_ok: false, p_detail: "failed:sessions" });
    expect(f.recorded.find((r) => r.action === "DISABLE_TERMINATED")).toMatchObject({ result: "failed", result_code: "auth_revocation_incomplete.sessions" });
  });

  it("the database refuses (no longer Terminated in the latest read) → nothing banned", async () => {
    const f = fakes(planOf([terminated], [linked]), {
      rpc: { employee_access_disable_terminated: () => ({ data: null, error: { message: "disable_not_terminated_in_latest_read" } }) },
    });
    await run(f);
    expect(f.deps.revokeAuthAccess).not.toHaveBeenCalled();
    expect(f.recorded.find((r) => r.action === "DISABLE_TERMINATED")).toMatchObject({ result: "failed", result_code: "disable_not_terminated_in_latest_read" });
  });
});

describe("controlled rollout", () => {
  it("only the enabled capabilities run; the rest are recorded as skipped (capability_off)", async () => {
    const terminated = employee("E9", { employmentStatus: "terminated" });
    const linked = account(9, { email: "e9@gmail.com", management: "woven_linked", linkedExternalEmployeeId: "E9", managedStatus: true });
    const f = fakes(planOf([employee("E1"), terminated], [linked]));
    await run(f, { applyActions: ["CREATE_USER"] });
    expect(f.auth.createUser).toHaveBeenCalledTimes(1);
    expect(f.deps.revokeAuthAccess).not.toHaveBeenCalled();
    expect(f.recorded.find((r) => r.action === "DISABLE_TERMINATED")).toMatchObject({ result: "skipped", result_code: "capability_off" });
  });

  it("with a batch allowlist, only those EmployeeIDs are touched", async () => {
    const f = fakes(planOf([employee("E1"), employee("E2")]));
    await run(f, { employeeAllowlist: ["E2"] });
    expect(f.auth.createUser).toHaveBeenCalledTimes(1);
    expect((f.auth.createUser.mock.calls[0]![0] as { app_metadata: { external_employee_id: string } }).app_metadata.external_employee_id).toBe("E2");
    expect(f.recorded.find((r) => r.external_employee_id === "E1" && r.action === "CREATE_USER")).toMatchObject({ result: "skipped", result_code: "not_in_approved_batch" });
  });

  it("UPDATE_ROLE and UPDATE_PRIMARY_LOCATION are never applied, even on an account with role and location managed", async () => {
    const moved = employee("E5", { primaryWovenLocationId: "L-LIB" });
    const promoted = employee("E6", { positionId: "P-SD" });
    const accounts = [
      account(5, { email: "e5@gmail.com", management: "woven_linked", linkedExternalEmployeeId: "E5", managedStatus: true, managedLocation: true, managedRole: true }),
      account(6, { email: "e6@gmail.com", role: "assistant_salon_director", management: "woven_linked", linkedExternalEmployeeId: "E6", managedStatus: true, managedLocation: true, managedRole: true }),
    ];
    const plan = planOf([moved, promoted], accounts);
    expect(plan.rows.flatMap((r) => r.actions)).toEqual(expect.arrayContaining(["UPDATE_PRIMARY_LOCATION", "UPDATE_ROLE"]));
    const f = fakes(plan);
    await run(f);
    const skipped = f.recorded.filter((r) => r.is_primary && (r.action === "UPDATE_ROLE" || r.action === "UPDATE_PRIMARY_LOCATION"));
    expect(skipped.map((r) => [r.result, r.result_code])).toEqual([
      ["skipped", "not_a_lifecycle_action"],
      ["skipped", "not_a_lifecycle_action"],
    ]);
    /* Nothing but the run record was asked of the database. */
    expect(new Set(f.fnsCalled())).toEqual(new Set(["employee_access_begin_apply_run", "employee_access_record_apply_actions", "employee_access_finish_apply_run"]));
  });

  it("a repeated run over the applied state does nothing (idempotent)", async () => {
    const e = employee("E1");
    const done = account(1, {
      email: "e1@gmail.com",
      status: "invited",
      management: "woven_linked",
      linkedExternalEmployeeId: "E1",
      linkMethod: "provisioned",
      managedStatus: true,
      invite: { status: "sent", sentAt: "x", acceptedAt: null, attempts: 1, error: null },
    });
    const f = fakes(planOf([e], [done]));
    expect(await run(f)).toMatchObject({ status: "completed", tally: { applied: {}, failed: {} } });
    expect(f.auth.createUser).not.toHaveBeenCalled();
    expect(f.auth.inviteUserByEmail).not.toHaveBeenCalled();
  });

  it("an error mid-run closes the run as failed and keeps what was recorded", async () => {
    let loads = 0;
    const f = fakes(planOf([employee("E1")]), {
      loadPlan: async () => {
        loads += 1;
        if (loads > 1) throw new Error("db down");
        return planOf([employee("E1")]);
      },
    });
    expect(await run(f)).toMatchObject({ status: "failed", code: "apply_interrupted" });
    expect(f.callOf("employee_access_finish_apply_run")).toMatchObject({ p_status: "failed" });
    expect(f.auth.createUser).not.toHaveBeenCalled();
  });
});

describe("refusalCode", () => {
  it("passes only the database's own short codes, never a provider message", () => {
    expect(refusalCode({ message: "provision_status_conflict" }, "x")).toBe("provision_status_conflict");
    expect(refusalCode({ message: "duplicate key value violates unique constraint \"app_users_email_key\"" }, "provision_refused")).toBe("provision_refused");
    expect(refusalCode(null, "fallback")).toBe("fallback");
  });
});

/*
 * ============================================================================
 * NEW_HIRE_INVITES_ENABLED (Pau, 28 Oct 2026) — never a batch of invitations
 * ============================================================================
 *
 * "i just dont want to bulk send link to everyone coz im limited 2 sends an
 * hr". With the switch on, the daily run creates the accounts and emails
 * nobody; the hourly run invites at most one (or two) new hires, oldest hire
 * first, and stops at the mailer's limit.
 */
const { sendNewHireInvites } = await import("./new-hire-invites");
const { sendInviteEmail } = await import("./apply");

describe("NEW_HIRE_INVITES_ENABLED", () => {
  const rule = { since: "2026-10-01", extraRoles: [] as never[], today: "2026-10-06" };
  const newHireConfig = (perHour: 1 | 2 = 1) => ({ enabled: true, rule, perHour, problem: null });
  const waiting = (n: number, id: string, attempts = 0) =>
    account(n, {
      email: `${id.toLowerCase()}@gmail.com`,
      status: "invited",
      management: "woven_linked",
      linkedExternalEmployeeId: id,
      linkMethod: "provisioned",
      managedStatus: true,
      invite: { status: attempts > 0 ? "failed" : "not_sent", sentAt: null, acceptedAt: null, attempts, error: null },
    });
  const planWithHires = (employees: PlannerEmployee[], accounts: PlannerAccount[]) =>
    buildAccessPlan(
      { employees, positions, locations, accounts, newHire: rule },
      { runs: healthyRuns, mappingBaseline: null, directoryRunId: "11111111-1111-4111-8111-111111111111", now: NOW },
    );
  const trickle = (plan: AccessPlan, f: ReturnType<typeof fakes>, perHour: 1 | 2 = 1, access = config()) =>
    sendNewHireInvites(
      { config: newHireConfig(perHour), access, now: NOW },
      { loadPlan: async () => plan, send: (id, email) => sendInviteEmail(id, email, REDIRECT, f.deps, "test"), linkIsLive: async () => true },
    );

  it("the daily run, held: creates the new hire's account and emails nobody, waiting ones included", async () => {
    const plan = planWithHires([employee("E1", { hireDate: "2026-10-05" }), employee("E2", { hireDate: "2026-10-04" })], [waiting(2, "E2")]);
    const f = fakes(plan);
    await applyAccessLifecycle({ requestedBy: "cron", redirectTo: REDIRECT, config: config(), now: NOW, holdInvites: true }, f.deps);
    expect(f.auth.createUser).toHaveBeenCalledTimes(1);
    expect(f.auth.inviteUserByEmail).not.toHaveBeenCalled();
    expect(f.recorded.find((r) => r.action === "CREATE_USER" && r.is_primary !== false)).toMatchObject({ result_code: "created.invite_not_sent" });
  });

  it("the hourly run: one invitation, the oldest hire first; the rest wait", async () => {
    const employees = [employee("E1", { hireDate: "2026-10-05" }), employee("E2", { hireDate: "2026-10-02" }), employee("E3", { hireDate: "2026-10-04" })];
    const plan = planWithHires(employees, [waiting(1, "E1"), waiting(2, "E2"), waiting(3, "E3")]);
    const f = fakes(plan);
    expect(await trickle(plan, f)).toEqual({ status: "completed", sent: 1, failed: 0, skipped: 0, waiting: 2, stoppedBy: null });
    expect(f.auth.inviteUserByEmail).toHaveBeenCalledTimes(1);
    expect(f.auth.inviteUserByEmail).toHaveBeenCalledWith("e2@gmail.com", { redirectTo: REDIRECT });
  });

  it("two an hour when set to 2, never more", async () => {
    const employees = ["E1", "E2", "E3"].map((id, i) => employee(id, { hireDate: `2026-10-0${i + 2}` }));
    const plan = planWithHires(employees, [waiting(1, "E1"), waiting(2, "E2"), waiting(3, "E3")]);
    const f = fakes(plan);
    expect(await trickle(plan, f, 2)).toMatchObject({ sent: 2, waiting: 1 });
    expect(f.auth.inviteUserByEmail).toHaveBeenCalledTimes(2);
  });

  it("the mailer's limit stops the hour at once", async () => {
    const employees = ["E1", "E2"].map((id, i) => employee(id, { hireDate: `2026-10-0${i + 2}` }));
    const plan = planWithHires(employees, [waiting(1, "E1"), waiting(2, "E2")]);
    const f = fakes(plan, { auth: { inviteUserByEmail: vi.fn(async () => ({ data: null, error: { code: "over_email_send_rate_limit", status: 429 } })) } as never });
    expect(await trickle(plan, f, 2)).toMatchObject({ sent: 0, failed: 1, stoppedBy: "email_rate_limited" });
    expect(f.auth.inviteUserByEmail).toHaveBeenCalledTimes(1);
  });

  /*
   * QA, 28 Oct 2026: "If the oldest new hire cannot be created … that person
   * fills the slot every hour and nobody behind them ever gets a link."
   */
  it("an oldest hire refused before sending (already confirmed) is skipped, and the next one gets the hour's invitation", async () => {
    const employees = [employee("E1", { hireDate: "2026-10-02" }), employee("E2", { hireDate: "2026-10-03" })];
    const first = waiting(1, "E1");
    const plan = planWithHires(employees, [first, waiting(2, "E2")]);
    const f = fakes(plan, {
      auth: {
        getUserById: vi.fn(async (id: string) => ({
          data: { user: { email_confirmed_at: id === first.appUserId ? "2026-10-04T00:00:00Z" : null, banned_until: null } },
          error: null,
        })),
      } as never,
    });
    expect(await trickle(plan, f)).toEqual({ status: "completed", sent: 1, failed: 0, skipped: 1, waiting: 1, stoppedBy: null });
    expect(f.auth.inviteUserByEmail).toHaveBeenCalledTimes(1);
    expect(f.auth.inviteUserByEmail).toHaveBeenCalledWith("e2@gmail.com", { redirectTo: REDIRECT });
  });

  it("a mailer failure that is not the limit uses the hour; no redirect stops the run before spending anybody's attempts", async () => {
    const employees = [employee("E1", { hireDate: "2026-10-02" }), employee("E2", { hireDate: "2026-10-03" })];
    const plan = planWithHires(employees, [waiting(1, "E1"), waiting(2, "E2")]);
    const broken = fakes(plan, { auth: { inviteUserByEmail: vi.fn(async () => ({ data: null, error: { code: "unexpected_failure", status: 500 } })) } as never });
    expect(await trickle(plan, broken)).toMatchObject({ sent: 0, failed: 1, skipped: 0 });
    expect(broken.auth.inviteUserByEmail).toHaveBeenCalledTimes(1);
    const f = fakes(plan);
    const noRedirect = await sendNewHireInvites(
      { config: newHireConfig(2), access: config(), now: NOW },
      { loadPlan: async () => plan, send: (id, email) => sendInviteEmail(id, email, null, f.deps, "test"), linkIsLive: async () => true },
    );
    expect(noRedirect).toMatchObject({ failed: 1, stoppedBy: "redirect_not_configured" });
    expect(f.fnsCalled().filter((fn) => fn === "employee_access_record_invite")).toHaveLength(1);
  });

  /*
   * Pau, 28 Nov 2026: "auto give them link from their woven email … but can u check first if the link is live?"
   */
  it("checks the link is live first: a dead accept page emails nobody and spends no attempt", async () => {
    const plan = planWithHires([employee("E1", { hireDate: "2026-10-05" })], [waiting(1, "E1")]);
    const f = fakes(plan);
    const linkIsLive = vi.fn(async () => false);
    const outcome = await sendNewHireInvites(
      { config: newHireConfig(2), access: config(), now: NOW },
      { loadPlan: async () => plan, send: (id, email) => sendInviteEmail(id, email, REDIRECT, f.deps, "test"), linkIsLive },
    );
    expect(outcome).toEqual({ status: "completed", sent: 0, failed: 0, skipped: 0, waiting: 1, stoppedBy: "invite_link_not_live" });
    expect(linkIsLive).toHaveBeenCalledTimes(1);
    expect(f.auth.inviteUserByEmail).not.toHaveBeenCalled();
    expect(f.fnsCalled()).not.toContain("employee_access_record_invite");
  });

  it("tells Pau's webhook about each link the mailer accepted, and only those (\"if they get the link\")", async () => {
    const employees = ["E1", "E2"].map((id, i) => employee(id, { hireDate: `2026-10-0${i + 2}` }));
    const plan = planWithHires(employees, [waiting(1, "E1"), waiting(2, "E2")]);
    const f = fakes(plan);
    const onSent = vi.fn(async () => undefined);
    await sendNewHireInvites(
      { config: newHireConfig(1), access: config(), now: NOW },
      { loadPlan: async () => plan, send: (id, email) => sendInviteEmail(id, email, REDIRECT, f.deps, "test"), linkIsLive: async () => true, onSent },
    );
    expect(onSent).toHaveBeenCalledTimes(1);
    expect(onSent).toHaveBeenCalledWith(expect.objectContaining({ externalEmployeeId: "E1" }));
    const limited = fakes(plan, { auth: { inviteUserByEmail: vi.fn(async () => ({ data: null, error: { code: "over_email_send_rate_limit", status: 429 } })) } as never });
    const notTold = vi.fn(async () => undefined);
    await sendNewHireInvites(
      { config: newHireConfig(1), access: config(), now: NOW },
      { loadPlan: async () => plan, send: (id, email) => sendInviteEmail(id, email, REDIRECT, limited.deps, "test"), linkIsLive: async () => true, onSent: notTold },
    );
    expect(notTold).not.toHaveBeenCalled();
  });

  /*
   * Pau, 28 Nov 2026: "sometimes they make new hire DM as tanning employee but change it within the dayy to DM so we
   * need to catch that too" — chosen: sync twice a day and hold the link until a second sync confirms the position.
   */
  it("holds the link while Woven is unsettled: a person the latest sync saw arrive or change position waits for the next", async () => {
    const employees = ["E1", "E2"].map((id, i) => employee(id, { hireDate: `2026-10-0${i + 2}` }));
    const plan = planWithHires(employees, [waiting(1, "E1"), waiting(2, "E2")]);
    const f = fakes(plan);
    const outcome = await sendNewHireInvites(
      { config: newHireConfig(2), access: config(), now: NOW },
      {
        loadPlan: async () => plan,
        send: (id, email) => sendInviteEmail(id, email, REDIRECT, f.deps, "test"),
        linkIsLive: async () => true,
        unsettled: async () => new Set(["E1"]),
      },
    );
    expect(outcome).toMatchObject({ sent: 1, waiting: 0 });
    expect(f.auth.inviteUserByEmail).toHaveBeenCalledWith("e2@gmail.com", { redirectTo: REDIRECT });
  });

  it("holds the link while the account's role does not yet match Woven's position", async () => {
    const plan = planWithHires([employee("E1", { hireDate: "2026-10-05" })], [waiting(1, "E1")]);
    const mismatched = { ...plan, rows: plan.rows.map((r) => ({ ...r, proposedRole: "district_manager" as const })) };
    const f = fakes(mismatched);
    expect(
      await sendNewHireInvites(
        { config: newHireConfig(), access: config(), now: NOW },
        { loadPlan: async () => mismatched, send: (id, email) => sendInviteEmail(id, email, REDIRECT, f.deps, "test"), linkIsLive: async () => true },
      ),
    ).toMatchObject({ sent: 0, waiting: 0 });
  });

  /*
   * Pau, 28 Nov 2026: "where there is a position change it should detect it and give the correct link to the person
   * with correct position and location" — a Tanning Consultant hired in January and promoted to Assistant Salon
   * Director now gets the link; one hired before the date and not moved since still does not.
   */
  it("a person promoted since the date gets the link as a new hire does, whatever their hire date", async () => {
    const plan = planWithHires([employee("E1", { hireDate: "2026-01-19" }), employee("E2", { hireDate: "2026-01-20" })], [waiting(1, "E1"), waiting(2, "E2")]);
    const f = fakes(plan);
    const promoted = vi.fn(async () => new Set(["E1"]));
    const outcome = await sendNewHireInvites(
      { config: newHireConfig(2), access: config(), now: NOW },
      { loadPlan: async () => plan, send: (id, email) => sendInviteEmail(id, email, REDIRECT, f.deps, "test"), linkIsLive: async () => true, promoted },
    );
    expect(outcome).toMatchObject({ sent: 1, waiting: 0 });
    expect(promoted).toHaveBeenCalledWith(newHireConfig(2).rule!.since);
    expect(f.auth.inviteUserByEmail).toHaveBeenCalledTimes(1);
    expect(f.auth.inviteUserByEmail).toHaveBeenCalledWith("e1@gmail.com", { redirectTo: REDIRECT });
  });

  it("does not open the link when nobody is waiting", async () => {
    const plan = planWithHires([employee("E1", { hireDate: "2026-09-30" })], [waiting(1, "E1")]);
    const linkIsLive = vi.fn(async () => true);
    await sendNewHireInvites({ config: newHireConfig(), access: config(), now: NOW }, { loadPlan: async () => plan, send: async () => ({ ok: true, code: "sent" }), linkIsLive });
    expect(linkIsLive).not.toHaveBeenCalled();
  });

  it("only new hires: somebody hired before the date, or never hired in Woven's record, is left to an admin", async () => {
    const plan = planWithHires([employee("E1", { hireDate: "2026-09-30" }), employee("E2")], [waiting(1, "E1"), waiting(2, "E2")]);
    const f = fakes(plan);
    expect(await trickle(plan, f, 2)).toMatchObject({ sent: 0, waiting: 0 });
    expect(f.auth.inviteUserByEmail).not.toHaveBeenCalled();
  });

  it("nothing is sent while the guards stop changes, or without the lifecycle's SEND_INVITE, or with the switch off", async () => {
    const plan = planWithHires([employee("E1", { hireDate: "2026-10-05" })], [waiting(1, "E1")]);
    const f = fakes(plan);
    const blocked = { ...plan, guard: { ...plan.guard, mutationsAllowed: false } };
    expect(await trickle(blocked, f)).toEqual({ status: "blocked", code: "guards" });
    expect(await trickle(plan, f, 1, config({ applyActions: ["CREATE_USER"] }))).toEqual({ status: "off", code: "lifecycle_invites_off" });
    expect(
      await sendNewHireInvites({ config: { enabled: false, rule: null, perHour: 1, problem: null }, access: config(), now: NOW }, { loadPlan: async () => plan, send: async () => ({ ok: true, code: "sent" }), linkIsLive: async () => true }),
    ).toEqual({ status: "off", code: "new_hire_invites_off" });
    expect(f.auth.inviteUserByEmail).not.toHaveBeenCalled();
  });
});

/*
 * "SIGN-IN TURNED OFF" IN THE BELL (owner, 28 Nov 2026): "can we get notifications too in the app when we disable log
 * ins please? when someone is terminated". The run hands the administrators' notices the people it disabled, and only
 * those.
 */
describe("the administrators hear about every sign-in turned off", () => {
  const gone = employee("E7", { employmentStatus: "terminated" });
  const steady = employee("E6");
  const planOfDisable = (who: PlannerEmployee, colleague: PlannerEmployee) =>
    planOfAll(
      [who, colleague],
      [
        account(7, { email: "e7@gmail.com", management: "woven_linked", linkedExternalEmployeeId: who.externalEmployeeId, managedStatus: true }),
        account(6, { email: "e6@gmail.com", management: "woven_linked", linkedExternalEmployeeId: colleague.externalEmployeeId, managedStatus: true }),
      ],
    );

  it("a disable that went through is handed to the notices, once, with the person's name", async () => {
    const plan = planOfDisable(gone, steady);
    const f = fakes(plan);
    const notify = vi.fn(async () => undefined);
    f.deps.notifyDisabled = notify;
    await run(f);
    expect(notify).toHaveBeenCalledTimes(1);
    // CHANGED ON PURPOSE (Pau, 28 Nov 2026: "add the reason like terminated X date, position X location X"): the notice
    // also gets the person's Woven EmployeeID (for the dates), position and locations, not the name alone.
    expect(notify).toHaveBeenCalledWith([
      {
        name: expect.any(String),
        externalEmployeeId: expect.any(String),
        position: expect.toSatisfy((v: unknown) => v === null || typeof v === "string"),
        primaryLocation: expect.toSatisfy((v: unknown) => v === null || typeof v === "string"),
        additionalLocations: expect.any(Array),
      },
    ]);
    expect((notify.mock.calls[0] as unknown as [{ name: string }[]])[0][0]!.name.length).toBeGreaterThan(0);
  });

  it("a disable the database refused rings nobody", async () => {
    const plan = planOfDisable(gone, steady);
    const f = fakes(plan, { rpc: { employee_access_disable_terminated: () => ({ data: null, error: { message: "not_terminated_in_latest_read", code: "P0001" } }) } });
    const notify = vi.fn(async () => undefined);
    f.deps.notifyDisabled = notify;
    await run(f);
    expect(notify).not.toHaveBeenCalled();
  });

  it("a notice that fails never fails the run", async () => {
    const f = fakes(planOfDisable(gone, steady));
    f.deps.notifyDisabled = vi.fn(async () => {
      throw new Error("bell down");
    });
    expect(await run(f)).toMatchObject({ status: "completed" });
  });
});
