import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";

const store = { hr_tracking_records: [] } as unknown as FakeStore;
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => fakeSupabase(store) }));

const { HrTrackingImportRefused, hrTrackingStatus, importHrTrackingWorkbook } = await import("./hr-tracking-import");

/**
 * Pau, 10 Dec 2026: "is there a way we can sync the spreadsheet to the web apps so when coleen updates it, sunny or
 * bubble can reference to it". HR uploads the latest file; its rows replace the earlier upload's. The workbook copies
 * the layout of HR's CA tab; every person is invented.
 */
async function workbook(rows: (string | Date | null)[][]): Promise<ArrayBuffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("CA's");
  sheet.addRow(["Brand", "Date Rec'd", "APPROVED DATE start 4-29-26", "Employee Name", "CA", "In MG", "location", "Date Uploaded in MG", "notes"]);
  for (const row of rows) sheet.addRow(row);
  return (await book.xlsx.writeBuffer()) as ArrayBuffer;
}

const rowsOf = () => (store as unknown as { hr_tracking_records: Record<string, unknown>[] }).hr_tracking_records;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("HR's tracking spreadsheet upload (Pau, 10 Dec 2026)", () => {
  beforeEach(() => {
    rowsOf().length = 0;
  });

  it("stores this company's rows, and an updated upload replaces them: a changed line, a new line, a removed line", async () => {
    await importHrTrackingWorkbook(
      await workbook([
        ["stc", day("2026-09-02"), null, "wrenna holloway", "verbal - attendance", "x", "kearney", null, null],
        ["stc", day("2026-09-05"), null, "thessaly brook", "written - dress code", "x", "kearney", null, null],
        ["bcs", day("2026-09-05"), null, "other company person", "verbal", "x", "a store", null, null],
      ]),
      { fileName: "tracking.xlsx", by: "HR" },
    );
    expect(rowsOf().map((row) => [row.employee_name, row.level])).toEqual([["Wrenna Holloway", "verbal"], ["Thessaly Brook", "written"]]);

    const result = await importHrTrackingWorkbook(
      await workbook([
        ["stc", day("2026-09-02"), day("2026-09-03"), "wrenna holloway", "verbal - attendance", "x", "kearney", day("2026-09-08"), null],
        ["stc", day("2026-10-14"), null, "wrenna holloway", "written - attendance", null, "kearney", null, "second time"],
      ]),
      { fileName: "tracking v2.xlsx", by: "HR" },
    );
    expect(result).toMatchObject({ rows: 2, byKind: { corrective_action: 2, termination: 0, offer: 0, personnel_change: 0 } });
    expect(rowsOf().map((row) => [row.employee_name, row.record_date, row.decided_date, row.level])).toEqual([
      ["Wrenna Holloway", "2026-09-02", "2026-09-03", "verbal"],
      ["Wrenna Holloway", "2026-10-14", null, "written"],
    ]);
    expect(new Set(rowsOf().map((row) => row.import_batch)).size).toBe(1);
    // The status names the latest upload (its row count is Postgres's `count: exact`, which the fake database does not model).
    expect(await hrTrackingStatus()).toMatchObject({ batch: expect.stringContaining("tracking v2.xlsx") });
  });

  it("refuses a file with no row for this company, and keeps the earlier upload", async () => {
    await importHrTrackingWorkbook(await workbook([["stc", day("2026-09-02"), null, "wrenna holloway", "verbal", "x", "kearney", null, null]]), { fileName: "a.xlsx", by: "HR" });
    await expect(importHrTrackingWorkbook(await workbook([["bcs", day("2026-09-05"), null, "other company person", "verbal", "x", "a store", null, null]]), { fileName: "b.xlsx", by: "HR" }))
      .rejects.toBeInstanceOf(HrTrackingImportRefused);
    await expect(importHrTrackingWorkbook(new TextEncoder().encode("not a workbook").buffer as ArrayBuffer, { fileName: "c.xlsx", by: "HR" })).rejects.toBeInstanceOf(HrTrackingImportRefused);
    expect(rowsOf().map((row) => row.employee_name)).toEqual(["Wrenna Holloway"]);
  });
});
