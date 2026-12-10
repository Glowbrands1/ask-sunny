/**
 * Check HR's tracking spreadsheet before it is uploaded (HR, 9 Dec 2026; `src/lib/forms/hr-tracking-sheet.ts`): how many
 * rows of each kind this app would take from it, by tab. Reads the file only; writes nothing and prints no name.
 *
 *   npm run check:hr-tracking -- <file.xlsx>
 *
 * The file itself is uploaded by HR or an administrator on Form Monitoring ("HR tracking spreadsheet"), which replaces
 * the earlier upload's rows. Only this company's rows are read (`src/config/company/hr-tracking-sheet.ts`), and none
 * below HR's "everything below …" line: those forms are already in the app. The spreadsheet holds real employees'
 * records: never commit it.
 */

import ExcelJS from "exceljs";

import { readTrackingWorkbook, worksheetCells } from "../src/lib/forms/hr-tracking-sheet.ts";
import { HR_TRACKING_COMPANY } from "../src/config/company/hr-tracking-sheet.ts";

const file = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
if (!file) {
  console.error("Give the spreadsheet: npm run check:hr-tracking -- <file.xlsx>");
  process.exit(1);
}

const workbook = new ExcelJS.Workbook();
await workbook.xlsx.readFile(file);
const rows = readTrackingWorkbook(workbook.worksheets.map((sheet) => worksheetCells(sheet)), HR_TRACKING_COMPANY);
const counts: Record<string, Record<string, number>> = {};
for (const row of rows) {
  const tab = (counts[row.sourceSheet] ??= {});
  const key = row.kind === "corrective_action" ? `${row.kind}:${row.level ?? "no level named"}` : row.kind;
  tab[key] = (tab[key] ?? 0) + 1;
}
console.log(`${rows.length} rows for brand "${HR_TRACKING_COMPANY.brand}", by tab:`);
console.log(JSON.stringify(counts, null, 2));
const skipped = workbook.worksheets.map((sheet) => sheet.name).filter((name) => !(name in counts));
if (skipped.length > 0) console.log(`Tabs with no row for this app: ${skipped.join(", ")}`);
