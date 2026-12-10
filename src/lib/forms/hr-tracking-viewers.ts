import type { FormsActor } from "./access";
import { mayUseEmployeeFormSearch } from "./employee-form-search";

/**
 * ============================================================================
 * WHO SEES HR'S TRACKING SPREADSHEET (Pau, 10 Dec 2026)
 * ============================================================================
 *
 * Pau, looking at the "HR tracking spreadsheet" panel on the forms page: "can u make sure only [the HR team and the
 * owner] can see this", then "make sure its only visible to those people in both apps".
 *
 * HR_TRACKING_SHEET_EMAILS (comma-separated, trimmed, case-insensitive; set in Vercel, never in this repository, which
 * is public): when it lists anyone, ONLY a verified sign-in whose email is on it sees the panel, may upload or read the
 * upload status (`/api/forms/hr-tracking`), and gets the spreadsheet's lines from the AI (`find_past_forms`). Other
 * administrators and HR approvers get none of it. Empty or unset: the earlier rule, HR approvers and administrators
 * (`mayUseEmployeeFormSearch`).
 */
export const HR_TRACKING_SHEET_EMAILS = "HR_TRACKING_SHEET_EMAILS";

function listedEmails(): string[] {
  const raw = process.env[HR_TRACKING_SHEET_EMAILS];
  if (typeof raw !== "string") return [];
  return raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== "");
}

export function mayUseHrTrackingSheet(actor: Pick<FormsActor, "hrApprover" | "role" | "verified"> & { readonly email?: string | null }): boolean {
  if (actor.verified !== true) return false;
  const listed = listedEmails();
  if (listed.length === 0) return mayUseEmployeeFormSearch(actor);
  const email = (actor.email ?? "").trim().toLowerCase();
  return email !== "" && listed.includes(email);
}
