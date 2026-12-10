import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import type { FormsActor } from "./access";
import { employeeSearchWords } from "./employee-form-search";
import { mayUseHrTrackingSheet } from "./hr-tracking-viewers";
import { foldEmployeeName, type HrTrackingKind } from "./hr-tracking-sheet";

/**
 * ============================================================================
 * ONE EMPLOYEE'S LINES ON HR'S TRACKING SPREADSHEET, FOR THE AI (HR, 9 Dec 2026)
 * ============================================================================
 *
 * `hr_tracking_records` holds HR's spreadsheet from before forms went through the app (`hr-tracking-sheet.ts`). When
 * find_past_forms looks up one employee, it adds that person's lines here, so "has <P> had a CA before?" and "should
 * this verbal be a written?" see the CA HR tracked two months ago, not only the forms on file.
 *
 * WHO. Only those on HR_TRACKING_SHEET_EMAILS when it is set (Pau, 10 Dec 2026: `hr-tracking-viewers.ts`); unset, those who
 * may search every form by employee (`mayUseEmployeeFormSearch`: HR approvers and administrators):
 * the spreadsheet is HR's, with her notes, and its locations are typed by hand, so it cannot be narrowed to a manager's
 * own salons the way the forms on file are. Everyone else gets nothing from here, as if the table were empty.
 *
 * WHICH ROWS. Every word of the typed name must be in the row's name, in any order ("Jo Quill" never reads "Joanna
 * Quillen" only because they share letters: words are matched whole). Newest first, at most `LIMIT`.
 */

export const HR_TRACKING_LIMIT = 25;

export interface HrTrackingEntry {
  readonly kind: HrTrackingKind;
  readonly employee: string;
  readonly date: string | null;
  readonly decided: string | null;
  readonly level: string | null;
  readonly what: string | null;
  readonly location: string | null;
  readonly notes: string | null;
  readonly tracked: string | null;
}

export type HrTrackingRead =
  | { readonly kind: "not_allowed" }
  | { readonly kind: "read"; readonly entries: readonly HrTrackingEntry[]; readonly more: boolean; readonly uploadedOn: string | null }
  | { readonly kind: "failed" };

function usDate(iso: unknown): string | null {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  return `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** That person's lines on HR's tracking spreadsheet, newest first; nothing for a reader who may not see them. */
export async function readHrTrackingFor(actor: Pick<FormsActor, "hrApprover" | "role" | "verified" | "email">, typedName: string): Promise<HrTrackingRead> {
  if (!mayUseHrTrackingSheet(actor)) return { kind: "not_allowed" };
  const words = employeeSearchWords(typedName);
  if (words.length === 0) return { kind: "read", entries: [], more: false, uploadedOn: null };
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("hr_tracking_records")
      .select("kind, employee_name, employee_name_folded, location, record_date, decided_date, level, summary, notes, details, imported_at")
      .or(words.map((word) => `employee_name_folded.ilike.*${word}*`).join(","))
      .order("record_date", { ascending: false })
      .limit(500);
    if (error) return { kind: "failed" };
    const rows = ((data ?? []) as Record<string, unknown>[]).filter((row) => {
      const nameWords = foldEmployeeName(String(row.employee_name_folded ?? row.employee_name ?? "")).split(/[^a-z]+/);
      return words.every((word) => nameWords.includes(word));
    });
    /* Newest first; an undated line last (the database puts nulls first on a descending order). */
    rows.sort((a, b) => String(b.record_date ?? "").localeCompare(String(a.record_date ?? "")));
    /* The day HR last uploaded the sheet (every row of an upload carries it), so the reply can say how current it is. */
    const uploadedOn = rows.map((row) => String(row.imported_at ?? "")).sort().at(-1)?.slice(0, 10) || null;
    return {
      kind: "read",
      uploadedOn: usDate(uploadedOn),
      more: rows.length > HR_TRACKING_LIMIT,
      entries: rows.slice(0, HR_TRACKING_LIMIT).map((row) => ({
        kind: row.kind as HrTrackingKind,
        employee: String(row.employee_name ?? ""),
        date: usDate(row.record_date),
        decided: usDate(row.decided_date),
        level: text(row.level),
        what: text(row.summary),
        location: text(row.location),
        notes: text(row.notes),
        tracked: text(row.details),
      })),
    };
  } catch {
    return { kind: "failed" };
  }
}
