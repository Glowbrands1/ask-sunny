import "server-only";

import ExcelJS from "exceljs";

import { HR_TRACKING_COMPANY } from "@/config/company/hr-tracking-sheet";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { readTrackingWorkbook, worksheetCells, type HrTrackingKind, type HrTrackingRow } from "./hr-tracking-sheet";

/**
 * ============================================================================
 * HR UPLOADS HER TRACKING SPREADSHEET; THE AI READS THE NEW ROWS AT ONCE (Pau, 10 Dec 2026)
 * ============================================================================
 *
 * Pau: "is there a way we can sync the spreadsheet to the web apps so when coleen updates it, sunny or bubble can
 * reference to it". Where the file lives is not settled, so the sync is an upload: HR (or an administrator) uploads the
 * latest .xlsx on Form Monitoring (`/api/forms/hr-tracking`), and its rows REPLACE the earlier upload's. A scheduled
 * pull from Google Sheets or OneDrive, once the file's home is known, calls `importHrTrackingWorkbook` the same way.
 *
 * NOTHING IS WRITTEN UNTIL THE WHOLE FILE HAS BEEN READ. A file with no row for this company (the wrong file, a tab
 * renamed past recognition) is refused and the earlier rows stay. The new rows are written first under a new batch,
 * then the earlier batches are removed, so a failed write leaves the previous upload readable rather than none.
 */

export const HR_TRACKING_MAX_BYTES = 10 * 1024 * 1024;

export class HrTrackingImportRefused extends Error {}

export interface HrTrackingImportResult {
  readonly batch: string;
  readonly rows: number;
  readonly byKind: Readonly<Record<HrTrackingKind, number>>;
}

export interface HrTrackingStatus {
  readonly batch: string | null;
  readonly importedAt: string | null;
  readonly rows: number;
}

/** This company's rows of a workbook's bytes. Refused when the bytes are not a workbook. */
export async function readHrTrackingBytes(bytes: ArrayBuffer): Promise<HrTrackingRow[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(bytes);
  } catch {
    throw new HrTrackingImportRefused("That file could not be read as an Excel workbook (.xlsx).");
  }
  return readTrackingWorkbook(workbook.worksheets.map((sheet) => worksheetCells(sheet)), HR_TRACKING_COMPANY);
}

/** Replaces the stored spreadsheet rows with this workbook's. */
export async function importHrTrackingWorkbook(bytes: ArrayBuffer, source: { fileName: string; by: string }): Promise<HrTrackingImportResult> {
  const rows = await readHrTrackingBytes(bytes);
  if (rows.length === 0) {
    throw new HrTrackingImportRefused("No row in that file is this company's (no CA, exit, offer or transfer tab with its rows). Nothing was changed.");
  }
  const batch = `${new Date().toISOString()} ${source.fileName.slice(0, 120)} by ${source.by.slice(0, 80)}`;
  const supabase = getSupabaseAdmin();
  /* Written under the new batch first; the same tab and row from the earlier upload is replaced in place (its unique key). */
  for (let start = 0; start < rows.length; start += 200) {
    const { error } = await supabase.from("hr_tracking_records").upsert(
      rows.slice(start, start + 200).map((row) => ({
        kind: row.kind,
        employee_name: row.employeeName,
        employee_name_folded: row.employeeNameFolded,
        location: row.location,
        record_date: row.recordDate,
        decided_date: row.decidedDate,
        level: row.level,
        summary: row.summary,
        notes: row.notes,
        details: row.details,
        source_sheet: row.sourceSheet,
        source_row: row.sourceRow,
        import_batch: batch,
        imported_at: new Date().toISOString(),
      })),
      { onConflict: "source_sheet,source_row" },
    );
    if (error) throw new Error(`The spreadsheet's rows could not be saved: ${error.message}`);
  }
  /* Rows the new file no longer has (HR deleted a line, or a tab) go with the earlier batches. */
  const { error } = await supabase.from("hr_tracking_records").delete().neq("import_batch", batch);
  if (error) throw new Error(`The new rows were saved, but the earlier upload's rows could not be cleared: ${error.message}`);
  const byKind: Record<HrTrackingKind, number> = { corrective_action: 0, termination: 0, offer: 0, personnel_change: 0 };
  for (const row of rows) byKind[row.kind] += 1;
  return { batch, rows: rows.length, byKind };
}

/** When the spreadsheet was last uploaded, and how many rows it gave. */
export async function hrTrackingStatus(): Promise<HrTrackingStatus> {
  const supabase = getSupabaseAdmin();
  const latest = await supabase.from("hr_tracking_records").select("import_batch, imported_at").order("imported_at", { ascending: false }).limit(1);
  if (latest.error) throw new Error(latest.error.message);
  const row = ((latest.data ?? []) as { import_batch?: string; imported_at?: string }[])[0];
  if (!row) return { batch: null, importedAt: null, rows: 0 };
  const counted = await supabase.from("hr_tracking_records").select("id", { count: "exact", head: true });
  return { batch: row.import_batch ?? null, importedAt: row.imported_at ?? null, rows: counted.count ?? 0 };
}
