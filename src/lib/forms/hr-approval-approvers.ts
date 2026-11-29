import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import { hrApprovalEnabled } from "./hr-approval-rules";

/**
 * WHO APPROVES FORMS AS HR: the accounts with an unrevoked row in
 * `form_hr_approvers` (migration 20261123001000), keyed to the account id like
 * `forms_all_store_access`. Being on it is what makes an account "HR" inside
 * the app; their role is untouched.
 *
 * Read only while FORMS_HR_APPROVAL_ENABLED is on. Every failure answers "not
 * an approver" — which hides waiting forms from that reader rather than showing
 * them to anybody.
 */
export async function resolveHrApprover(subject: string | null | undefined): Promise<boolean> {
  if (!hrApprovalEnabled() || !subject) return false;
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("form_hr_approvers")
      .select("app_user_id")
      .eq("app_user_id", subject)
      .is("revoked_at", null)
      .maybeSingle();
    return !error && data !== null;
  } catch {
    return false;
  }
}

export interface HrApproverAccount {
  id: string;
  email: string;
}

/**
 * WHO HR IS, OR THAT IT COULD NOT BE READ (audit, 28 Nov 2026). A read error used to answer `[]`, the same as "nobody is
 * an approver", so a database blip let a Corrective Action finalize without HR (`finalizeGoesToHr`) and put a form
 * waiting for HR back to an editable draft (`hrHoldLive`). Now a failed read is its own answer, logged, and only a read
 * that succeeds and finds nobody means "no approvers". Flag off: an empty list, read nothing.
 */
export type HrApproversRead = { readonly ok: true; readonly approvers: HrApproverAccount[] } | { readonly ok: false };

function approversUnreadable(step: string, detail: unknown): { ok: false } {
  console.warn(
    JSON.stringify({
      event: "hr_approval.approvers_read_failed",
      step,
      error: detail instanceof Error ? detail.message : typeof detail === "string" ? detail : String((detail as { message?: unknown } | null)?.message ?? detail),
    }),
  );
  return { ok: false };
}

export async function readHrApprovers(): Promise<HrApproversRead> {
  if (!hrApprovalEnabled()) return { ok: true, approvers: [] };
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.from("form_hr_approvers").select("app_user_id").is("revoked_at", null).limit(50);
    if (error || !data) return approversUnreadable("form_hr_approvers", error ?? "no data");
    if (data.length === 0) return { ok: true, approvers: [] };
    const ids = (data as { app_user_id: unknown }[])
      .map((row) => row.app_user_id)
      .filter((id): id is string => typeof id === "string");
    const users = await supabase.from("app_users").select("id, email, status").in("id", ids);
    if (users.error || !users.data) return approversUnreadable("app_users", users.error ?? "no data");
    return {
      ok: true,
      approvers: (users.data as { id: unknown; email: unknown; status: unknown }[])
        .filter((row) => row.status === "active" && typeof row.email === "string" && typeof row.id === "string")
        .map((row) => ({ id: row.id as string, email: (row.email as string).trim().toLowerCase() })),
    };
  } catch (error) {
    return approversUnreadable("threw", error);
  }
}

/**
 * Every active approver with the email the bell addresses them by. Empty when the list could not be read (logged by
 * `readHrApprovers`): for addressing bells and naming HR only. Never use it to decide whether a form needs HR or is
 * still held; `readHrApprovers` and `hrHoldLive` tell a failed read apart.
 */
export async function listHrApprovers(): Promise<HrApproverAccount[]> {
  const read = await readHrApprovers();
  return read.ok ? read.approvers : [];
}

/**
 * The email the bell addresses an account by; null when the account has none. THROWS when the account could not be
 * read (audit, 28 Nov 2026, finding 6), logged `account_email.read_failed`: a caller that must not count a failed read
 * as "no recipient" (the follow-up notices) catches it and tries again on its next run.
 */
export async function accountEmailOrThrow(appUserId: string): Promise<string | null> {
  let read: { data: unknown; error: { message?: string } | null };
  try {
    read = await getSupabaseAdmin().from("app_users").select("email").eq("id", appUserId).maybeSingle();
  } catch (error) {
    read = { data: null, error: { message: error instanceof Error ? error.message : String(error) } };
  }
  if (read.error) {
    console.warn(JSON.stringify({ event: "account_email.read_failed", error: read.error.message ?? "unknown" }));
    throw new Error(`Could not read the account's email: ${read.error.message ?? "unknown"}`);
  }
  const email = (read.data as { email?: unknown } | null)?.email;
  return typeof email === "string" ? email.trim().toLowerCase() : null;
}

/** The email the bell addresses an account by, or null (also when the read failed; logged by `accountEmailOrThrow`). */
export async function accountEmail(appUserId: string): Promise<string | null> {
  return accountEmailOrThrow(appUserId).catch(() => null);
}

/**
 * WHETHER THE HOLD IS LIVE: the flag on and at least one active approver, or an approver list that could not be read.
 * Only then is a pending form kept from its creator. Off, or with nobody left to approve (the flag turned off, the last
 * approver revoked), a pending form would otherwise be frozen with no way out, so its creator's edit or Finalize
 * releases it (`releaseStaleHold`).
 */
export async function hrHoldLive(): Promise<boolean> {
  if (!hrApprovalEnabled()) return false;
  const read = await readHrApprovers();
  /*
   * FAIL CLOSED (audit, 28 Nov 2026): an approver list that could not be read keeps the hold. Only a read that succeeds
   * and finds nobody releases it, so a database blip never turns a form waiting for HR back into an editable draft.
   */
  if (!read.ok) return true;
  return read.approvers.length > 0;
}

/** A pending form whose hold is no longer live goes back to an ordinary draft. Only a `pending` row is touched. */
export async function releaseStaleHold(instanceId: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("form_instances")
    .update({ hr_approval_state: null, hr_approval_requested_at: null })
    .eq("id", instanceId)
    .eq("hr_approval_state", "pending");
  if (error) throw new Error(`Could not release the form from HR approval: ${error.message}`);
}
