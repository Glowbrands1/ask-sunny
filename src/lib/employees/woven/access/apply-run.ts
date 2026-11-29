import "server-only";

import { revokeAuthAccess } from "@/lib/auth/revocation";
import { announceInviteSent } from "@/lib/admin/new-hire-notices.server";
import { promotedSince, unsettledEmployees } from "@/lib/admin/position-sync.server";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { applyAccessLifecycle, sendInviteEmail, type ApplyDeps, type ApplyOutcome } from "./apply";
import { readWovenAccessConfig } from "./config";
import { inviteLinkIsLive } from "./invite-link-check";
import { loadAccessPlan } from "./load";
import { readNewHireConfig } from "./new-hire";
import { sendNewHireInvites, type NewHireInviteOutcome } from "./new-hire-invites";
import { notifyAdminsOfDisabled } from "@/lib/admin/disable-notices";
import { notifyOps } from "@/lib/ops/alerts";

import { applyOutcomeAlert } from "./apply-alerts";

/**
 * The account lifecycle with the real services: the plan from the database,
 * the migration's functions over PostgREST, the Supabase Auth Admin API and
 * the hardened revocation. Only in `WOVEN_ACCESS_MODE=apply`; returns
 * `{ status: "off" }` otherwise without touching anything.
 */
export function realApplyDeps(): ApplyDeps {
  const admin = getSupabaseAdmin();
  return {
    loadPlan: (now) => loadAccessPlan(now),
    rpc: (fn, args) => admin.rpc(fn, args) as unknown as PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>,
    auth: {
      createUser: (attributes) => admin.auth.admin.createUser(attributes) as never,
      inviteUserByEmail: (email, options) => admin.auth.admin.inviteUserByEmail(email, options) as never,
      getUserById: (id) => admin.auth.admin.getUserById(id) as never,
    },
    revokeAuthAccess: (userId) => revokeAuthAccess(userId),
    notifyDisabled: (people) => notifyAdminsOfDisabled(people),
  };
}

export async function runAccessLifecycle(
  requestedBy: string,
  redirectTo: string | null,
  now: Date = new Date(),
  deps: () => ApplyDeps = realApplyDeps,
): Promise<ApplyOutcome> {
  const config = readWovenAccessConfig();
  if (config.mode !== "apply") return { status: "off" };
  let outcome: ApplyOutcome;
  try {
    // NEW_HIRE_INVITES_ENABLED: invitations wait for the hourly new-hire run. Off: as before.
    const holdInvites = readNewHireConfig(process.env, now).enabled;
    outcome = await applyAccessLifecycle({ requestedBy, redirectTo, config, now, ...(holdInvites ? { holdInvites } : {}) }, deps());
  } catch {
    outcome = { status: "failed", code: "apply_failed", accessRunId: null };
  }
  /* Owner, 29 Nov 2026: an aborted, failed or half-failed run tells the owner (log always; OPS_ALERT_EMAILS' bell). */
  const alert = applyOutcomeAlert(outcome);
  if (alert) await notifyOps(alert, now);
  return outcome;
}

/**
 * NEW_HIRE_INVITES_ENABLED: the hourly run (`new-hire-invites.ts`) with the
 * real services. Off: `{ status: "off" }`, and nothing is read.
 */
export async function runNewHireInvites(requestedBy: string, redirectTo: string | null, now: Date = new Date()): Promise<NewHireInviteOutcome> {
  const config = readNewHireConfig(process.env, now);
  if (!config.enabled) return { status: "off", code: config.problem ? "misconfigured" : "new_hire_invites_off" };
  const deps = realApplyDeps();
  const setBy = `woven-new-hire-invites:${requestedBy}`.slice(0, 120);
  try {
    return await sendNewHireInvites(
      { config, access: readWovenAccessConfig(), now },
      {
        loadPlan: deps.loadPlan,
        send: (appUserId, email) => sendInviteEmail(appUserId, email, redirectTo, deps, setBy),
        linkIsLive: () => inviteLinkIsLive(redirectTo),
        unsettled: (plan) => unsettledEmployees(plan.directoryRunId),
        promoted: (since) => promotedSince(since),
        // "if they get the link" (Pau, 28 Nov 2026): the webhook emails her. Off unless NEW_HIRE_NOTICES_ENABLED + URL.
        onSent: (row) =>
          row.externalEmployeeId && row.account ? announceInviteSent({ externalEmployeeId: row.externalEmployeeId, sentTo: row.account.email }) : Promise.resolve(),
      },
    );
  } catch {
    return { status: "off", code: "new_hire_invites_failed" };
  }
}
