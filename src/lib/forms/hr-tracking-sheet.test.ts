import { describe, expect, it } from "vitest";

import { HR_TRACKING_COMPANY } from "@/config/company/hr-tracking-sheet";

import { dayOf, kindOfTab, levelOf, readTrackingTab, readTrackingWorkbook, type SheetCells } from "./hr-tracking-sheet";

/**
 * HR's tracking spreadsheet (HR, 9 Dec 2026: "are you able to send me that spreadsheet so that I could upload that in
 * Sunny and Bubbles so that they can reference to it"). The tabs below copy the layout of HR's file (its headers, its
 * title rows, its "everything below" line, the brand codes of both companies); every person and note is invented.
 */

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

const CAS: SheetCells = {
  name: "CA's",
  cells: [
    ["Brand", "Date Rec'd", "APPROVED DATE start 4-29-26", "Employee Name", "CA", "In MG", "location", "Date Uploaded in MG", "notes"],
    ["stc", d("2026-09-02"), null, "wrenna holloway", "verbal - attendance", "x", "o st", d("2026-09-08"), "emailed the SD 9-3"],
    ["bcs", d("2026-09-03"), null, "Other Company Person", "written - dress code", "x", "a store", null, null],
    ["stc", d("2026-10-14"), d("2026-10-15"), "Wrenna Holloway", "COACHING not CA, late open", "10-20 not upload", 27, null, null],
    ["crunch", d("2026-10-20"), null, "Gym Person", "verbal", "x", "gym", null, null],
    [null, "EVERYTHING BELOW DONE VIA ASK SUNNY/BUBBLES", null, null, null, null, null, null, null],
    ["stc", d("2026-11-24"), null, "wrenna holloway", "written - attendance", "x", "o st", null, null],
  ],
};

const TERMS: SheetCells = {
  name: "STC Terms",
  cells: [
    [null, "EMPLOYEE FIRST NAME", "EMPLOYEE LAST NAME", "date received", "last day worked", "DATE APPROVED - TRACKING START 7-30-26", "EXIT SIGNED & IN MYGLOW & EE IS TERMED", "LOCATION", "Term Alarm", "NOTES"],
    [null, "Tamsin Brierly", null, null, d("2025-03-01"), null, "x", "NE Kearney", null, "no exit uploaded"],
    [null, "odile", "farrant", d("2026-11-18"), d("2026-11-22"), d("2026-11-18"), "x", "wornall", "x", null],
    [null, null, null, null, null, null, null, null, null, "EVERYTHING BELOW DONE VIA ASK SUNNY"],
    [null, "ella", "nobody", "11-24-26 sunny", d("2026-11-28"), null, "x", "maple", "x", null],
  ],
};

const OTHER_COMPANY_TERMS: SheetCells = {
  name: "BCS Terms",
  cells: [["EMPLOYEE", null, "LOCATION", "DATE RECEIVED", "LDW"], ["Someone Else", null, "a store", null, d("2026-01-01")]],
};

const TRANSFERS: SheetCells = {
  name: "PIP.Promo.Demo.Transfer",
  cells: [
    ["STARTED TRACKING 7/28/25", null, null, null, null, null, null, null, null, null],
    ["BRAND", "F.NAME", "L.NAME", "DOC TYPE", "BG OK TO HIRE? ", "CI Done", "REC'D ON", "EFF DATE", "APPROVED ON / CC PROLL", "NOTES"],
    ["stc", "odile", "farrant", "transfer Pacific to Pine Lake", null, null, d("2025-08-01"), d("2025-08-10"), "8/4/2025 by me", "no pay change"],
  ],
};

describe("HR's tracking spreadsheet, read for this company (HR, 9 Dec 2026)", () => {
  it("keeps this company's CA rows, with the level the text names, and stops at HR's 'everything below' line", () => {
    const rows = readTrackingTab(CAS, HR_TRACKING_COMPANY);
    expect(rows.map((row) => [row.employeeName, row.recordDate, row.level])).toEqual([
      ["Wrenna Holloway", "2026-09-02", "verbal"],
      ["Wrenna Holloway", "2026-10-14", "coaching"],
    ]);
    expect(rows[0]).toMatchObject({ kind: "corrective_action", employeeNameFolded: "wrenna holloway", location: "o st", notes: "emailed the SD 9-3", sourceRow: 2 });
    expect(rows[0]!.details).toBe("In MG: x; Date Uploaded in MG: 2026-09-08");
    expect(rows[1]).toMatchObject({ decidedDate: "2026-10-15", location: "27", details: "In MG: 10-20 not upload" });
  });

  it("reads this company's own terminations tab, first and last names joined, and nothing below the line", () => {
    const rows = readTrackingTab(TERMS, HR_TRACKING_COMPANY);
    expect(rows.map((row) => row.employeeName)).toEqual(["Tamsin Brierly", "Odile Farrant"]);
    expect(rows[0]).toMatchObject({ kind: "termination", level: "termination", recordDate: "2025-03-01", notes: "no exit uploaded" });
    expect(rows[1]).toMatchObject({ recordDate: "2026-11-18", decidedDate: "2026-11-18", location: "wornall" });
    expect(rows[1]!.details).toContain("Term Alarm: x");
  });

  it("never reads the other company's tab, and takes a typed approval date", () => {
    expect(readTrackingTab(OTHER_COMPANY_TERMS, HR_TRACKING_COMPANY)).toEqual([]);
    const [transfer] = readTrackingTab(TRANSFERS, HR_TRACKING_COMPANY);
    expect(transfer).toMatchObject({ kind: "personnel_change", employeeName: "Odile Farrant", summary: "transfer Pacific to Pine Lake", recordDate: "2025-08-01", decidedDate: "2025-08-04" });
    expect(readTrackingWorkbook([CAS, TERMS, OTHER_COMPANY_TERMS, TRANSFERS], HR_TRACKING_COMPANY)).toHaveLength(5);
  });

  it("reads tab kinds, levels and dates", () => {
    expect([kindOfTab("STC Terms"), kindOfTab("CA's"), kindOfTab("Offer.Train Plan"), kindOfTab("PIP.Promo.Demo.Transfer"), kindOfTab("Sheet3")]).toEqual([
      "termination", "corrective_action", "offer", "personnel_change", null,
    ]);
    expect(levelOf("written due to severity, verbal before", "corrective_action")).toBe("written");
    expect(levelOf("FINAL written", "corrective_action")).toBe("final");
    expect(levelOf("missed the training deadline", "corrective_action")).toBeNull();
    expect(levelOf("offer ASD", "offer")).toBeNull();
    expect([dayOf("12-8-26 not upload"), dayOf("7/30/2025 by me"), dayOf("x"), dayOf(d("2026-02-04"))]).toEqual(["2026-12-08", "2025-07-30", null, "2026-02-04"]);
  });
});
