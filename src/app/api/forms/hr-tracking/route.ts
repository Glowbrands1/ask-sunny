import { NextResponse } from "next/server";

import { errorResponse } from "@/lib/api/respond";
import { authorizeForms } from "@/lib/forms/access";
import { mayUseHrTrackingSheet } from "@/lib/forms/hr-tracking-viewers";
import { HR_TRACKING_MAX_BYTES, HrTrackingImportRefused, hrTrackingStatus, importHrTrackingWorkbook } from "@/lib/forms/hr-tracking-import";

/**
 * HR'S TRACKING SPREADSHEET (Pau, 10 Dec 2026: "so when coleen updates it, sunny or bubble can reference to it").
 *
 *   GET   when it was last uploaded, and how many rows it gave
 *   POST  multipart `file`: the latest .xlsx; its rows replace the earlier upload's (`hr-tracking-import.ts`)
 *
 * Only the people on HR_TRACKING_SHEET_EMAILS (Pau, 10 Dec 2026; unset: HR approvers and administrators), the same people
 * the AI shows the rows to (`mayUseHrTrackingSheet`), and only
 * under a verified sign-in: a preview role never writes HR's records.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function hrOrAdmin(request: Request) {
  const actor = await authorizeForms(request, "view_form_monitoring");
  if (!mayUseHrTrackingSheet(actor)) return null;
  return actor;
}

export async function GET(request: Request) {
  try {
    if (!(await hrOrAdmin(request))) return NextResponse.json({ error: "Only HR and administrators can see HR's tracking spreadsheet." }, { status: 403 });
    return NextResponse.json(await hrTrackingStatus());
  } catch (error) {
    return errorResponse(error, "forms/hr-tracking");
  }
}

export async function POST(request: Request) {
  try {
    const actor = await hrOrAdmin(request);
    if (!actor) return NextResponse.json({ error: "Only HR and administrators can upload HR's tracking spreadsheet." }, { status: 403 });
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Choose the spreadsheet (.xlsx) to upload." }, { status: 400 });
    if (file.size > HR_TRACKING_MAX_BYTES) return NextResponse.json({ error: "That file is over 10 MB. Nothing was changed." }, { status: 413 });
    if (!/\.xlsx$/i.test(file.name)) return NextResponse.json({ error: "Upload the spreadsheet as an Excel workbook (.xlsx). Nothing was changed." }, { status: 415 });
    const result = await importHrTrackingWorkbook(await file.arrayBuffer(), { fileName: file.name, by: actor.displayName ?? actor.id });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof HrTrackingImportRefused) return NextResponse.json({ error: error.message }, { status: 422 });
    return errorResponse(error, "forms/hr-tracking");
  }
}
