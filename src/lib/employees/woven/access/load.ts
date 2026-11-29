import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import { loadDirectoryRows } from "../directory";
import { listWovenLocations } from "../locations";
import { listWovenPositions } from "../positions";
import { classifyStatusError } from "../status";
import { plannerAccount, plannerEmployee, plannerLocation, plannerPosition } from "./adapters";
import { buildAccessPlan, type AccessPlan } from "./build";
import type { DirectoryRunFacts, MappingCounts } from "./guards";
import { appliedFromCounts, type LastApplyRun, type LastApplyRunState } from "./last-apply-run";
import { readNewHireConfig } from "./new-hire";
import { readPositionSyncConfig } from "@/lib/admin/position-sync";
import type { AuthOnlyUser } from "./types";

export { buildAccessPlan, type AccessPlan } from "./build";

/**
 * ============================================================================
 * THE ACCESS PLAN, FROM THE DATABASE — read-only
 * ============================================================================
 *
 * Reads the directory, the two mappings, the accounts (through the
 * `employee_access_accounts` view — never `app_users` directly), recent
 * directory runs and the last recorded access run, then plans and guards.
 * Writes nothing.
 */


const PAGE = 1000;

async function loadAccounts() {
  const db = getSupabaseAdmin();
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("employee_access_accounts").select("*").order("app_user_id", { ascending: true }).range(from, from + PAGE - 1);
    if (error) throw classifyStatusError(error);
    const page = (data ?? []) as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows.map(plannerAccount).filter((a) => a !== null);
}

async function loadRunFacts(): Promise<{ runs: DirectoryRunFacts[]; latestSuccessId: string | null }> {
  const { data, error } = await getSupabaseAdmin()
    .from("employee_sync_runs")
    .select("id, status, finished_at, employees_active, issue_counts")
    .order("started_at", { ascending: false })
    .limit(10);
  if (error) throw classifyStatusError(error);
  const rows = (data ?? []) as Record<string, unknown>[];
  const runs = rows.map((r) => ({
    status: (["running", "succeeded", "failed", "rejected"].includes(String(r.status)) ? r.status : "failed") as DirectoryRunFacts["status"],
    finishedAt: typeof r.finished_at === "string" ? r.finished_at : null,
    employeesActive: typeof r.employees_active === "number" ? r.employees_active : 0,
    issueCounts: r.issue_counts && typeof r.issue_counts === "object" ? (r.issue_counts as Record<string, number>) : {},
  }));
  const latestSuccess = rows.find((r) => r.status === "succeeded");
  return { runs, latestSuccessId: latestSuccess ? String(latestSuccess.id) : null };
}

async function loadMappingBaseline(): Promise<MappingCounts | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("employee_access_runs")
    .select("counts")
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw classifyStatusError(error);
  const counts = (data?.[0] as { counts?: { mappings?: MappingCounts } } | undefined)?.counts?.mappings;
  return counts && typeof counts.mappedLocations === "number" && typeof counts.confirmedPositions === "number" ? counts : null;
}

/** Profile-less Supabase Auth users (lifecycle migration). null when they cannot be read: the guards then block creation. */
async function loadAuthOnly(): Promise<AuthOnlyUser[] | null> {
  const { data, error } = await getSupabaseAdmin().rpc("employee_access_auth_only_accounts");
  if (error || !Array.isArray(data)) return null;
  return (data as { email: unknown; provisioned_external_employee_id: unknown }[])
    .filter((r) => typeof r.email === "string")
    .map((r) => ({
      email: String(r.email),
      provisionedExternalEmployeeId: typeof r.provisioned_external_employee_id === "string" ? r.provisioned_external_employee_id : null,
    }));
}

export async function loadAccessPlan(now: Date = new Date()): Promise<AccessPlan> {
  const [directory, locations, positions, accounts, runFacts, mappingBaseline, authOnly] = await Promise.all([
    loadDirectoryRows(),
    listWovenLocations(),
    listWovenPositions(),
    loadAccounts(),
    loadRunFacts(),
    loadMappingBaseline(),
    loadAuthOnly(),
  ]);
  return buildAccessPlan(
    {
      employees: directory.map(plannerEmployee),
      positions: positions.map(plannerPosition),
      locations: locations.map(plannerLocation),
      accounts,
      authOnly,
      // NEW_HIRE_INVITES_ENABLED: who counts as a new hire. Off: null, and the plan is as before.
      newHire: readNewHireConfig(process.env, now).rule,
      // WOVEN_POSITION_SYNC_ENABLED: District Managers get an account too. Off: as before.
      createDistrictManagers: readPositionSyncConfig(process.env).enabled,
    },
    { runs: runFacts.runs, mappingBaseline, directoryRunId: runFacts.latestSuccessId, now },
  );
}

/**
 * THE LATEST APPLY RUN, as it really went (owner, 29 Nov 2026): the run row and its failed steps' codes, for the
 * Access Preview. Never throws: a read that fails is `unavailable`, said on the page, never "no run".
 */
export async function loadLastApplyRun(): Promise<LastApplyRunState> {
  try {
    const db = getSupabaseAdmin();
    const { data, error } = await db
      .from("employee_access_runs")
      .select("id, status, guard_codes, counts, created_at, finished_at")
      .eq("mode", "apply")
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) return { state: "unavailable" };
    const row = (data ?? [])[0] as
      | { id: string; status: LastApplyRun["status"]; guard_codes: string[] | null; counts: unknown; created_at: string; finished_at: string | null }
      | undefined;
    if (!row) return { state: "ready", run: null };
    const failed = await db
      .from("employee_access_actions")
      .select("action, result_code")
      .eq("access_run_id", row.id)
      .eq("result", "failed")
      .limit(1000);
    if (failed.error) return { state: "unavailable" };
    const byCode = new Map<string, number>();
    for (const action of (failed.data ?? []) as { action: string; result_code: string | null }[]) {
      const code = `${action.action}:${action.result_code ?? "failed"}`;
      byCode.set(code, (byCode.get(code) ?? 0) + 1);
    }
    return {
      state: "ready",
      run: {
        status: row.status,
        startedAt: row.created_at,
        finishedAt: row.finished_at,
        guardCodes: row.guard_codes ?? [],
        applied: appliedFromCounts(row.counts),
        failures: [...byCode].sort(([a], [b]) => a.localeCompare(b)).map(([code, count]) => ({ code, count })),
      },
    };
  } catch {
    return { state: "unavailable" };
  }
}
